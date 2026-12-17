import {
  type McpSnapshotPayload,
  McpSnapshotPayloadSchema,
  type McpSnapshotSummary,
} from '@subdeck/shared';
import { ApiError } from '../../middleware/error';
import type { AppDeps } from '../../types';
import { writeAuditLog } from '../audit';
import { resolveStore } from '../store';

/**
 * Capture a lightweight configuration-only snapshot before an MCP WRITE mutation.
 * Security & size redline:
 * - EXCLUDES `users`, `source_snapshots`, `node_health`, `ip_cache`
 * - EXCLUDES all secrets/tokens (`profiles.tokenHash`/`tokenEnc`/`tokenPrefix`,
 *   `mcp_config` token fields & `secretEnc`, `sources.urlEnc`/`urlHash`/`upstreamProxyOverrideEnc`,
 *   and `manual_nodes` credentials).
 */
export async function captureMcpConfigSnapshot(
  deps: AppDeps,
  toolName: string,
  summary: string,
): Promise<McpSnapshotSummary> {
  const store = resolveStore(deps);
  const [cleaningConfig, pools, templates, profiles, sources, settings] = await Promise.all([
    store.settings.getCleaningConfig(),
    store.pools.listNodePools(),
    store.templates.listAllTemplates(),
    store.profiles.listAllProfiles(),
    store.sources.listAllSources(),
    store.settings.listAllSystemSettings(),
  ]);

  const payload: McpSnapshotPayload = {
    version: 1,
    cleaningConfig,
    nodePools: pools.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      sourceIdsJson: p.sourceIdsJson,
      includeAllManualNodes: p.includeAllManualNodes,
      manualNodeIdsJson: p.manualNodeIdsJson,
      onlyQuality: p.onlyQuality,
      regionsJson: p.regionsJson,
      excludeRegionsJson: p.excludeRegionsJson,
      sortOrder: p.sortOrder,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    })),
    templates: templates.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      isBuiltin: t.isBuiltin,
      presetKey: t.presetKey,
      schemaVersion: t.schemaVersion,
      irJson: t.irJson,
      overrideIrJson: t.overrideIrJson,
      overrideBaseHash: t.overrideBaseHash,
      revision: t.revision,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    })),
    profiles: profiles.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      templateId: p.templateId,
      poolId: p.poolId,
      sourceIdsJson: p.sourceIdsJson,
      includeAllManualNodes: p.includeAllManualNodes,
      manualNodeIdsJson: p.manualNodeIdsJson,
      defaultTarget: p.defaultTarget,
      defaultPlatform: p.defaultPlatform,
      queryOverridesJson: p.queryOverridesJson,
      enabled: p.enabled,
      autoSyncOnFetch: p.autoSyncOnFetch,
    })),
    sources: sources.map((s) => ({
      id: s.id,
      name: s.name,
      enabled: s.enabled,
      sortOrder: s.sortOrder,
      prefixTag: s.prefixTag,
      syncIntervalMin: s.syncIntervalMin,
      useUpstreamProxy: s.useUpstreamProxy,
      customUserAgent: s.customUserAgent,
    })),
    systemSettings: settings
      .filter((s) => s.key !== 'mcp_config' && s.key !== 'cleaning_config' && s.secretEnc === null)
      .map((s) => ({
        key: s.key,
        valueJson: s.valueJson,
        updatedAt: s.updatedAt,
      })),
  };

  const row = await store.mcp.createMcpSnapshotAndPrune({
    toolName,
    summary,
    payloadJson: JSON.stringify(payload),
  });

  return {
    id: row.id,
    toolName: row.toolName,
    summary: row.summary,
    createdAt: row.createdAt,
  };
}

export async function listMcpSnapshotSummaries(
  deps: AppDeps,
  limit = 20,
): Promise<McpSnapshotSummary[]> {
  const rows = await resolveStore(deps).mcp.listMcpSnapshots(limit);
  return rows.map((row) => ({
    id: row.id,
    toolName: row.toolName,
    summary: row.summary,
    createdAt: row.createdAt,
  }));
}

/**
 * Roll back configuration state from a saved `mcp_snapshots` record.
 * Strictly NEVER modifies `users`, `source_snapshots`, `node_health`, `ip_cache`,
 * or any token / encrypted credential fields (keeping current rotated tokens intact).
 */
export async function rollbackMcpSnapshot(
  deps: AppDeps,
  snapshotId: string,
): Promise<{ ok: true; snapshotId: string; restoredAt: number }> {
  const store = resolveStore(deps);
  const snapRow = await store.mcp.getMcpSnapshotById(snapshotId);
  if (!snapRow) {
    throw new ApiError(404, 'MCP snapshot not found', 'NOT_FOUND');
  }

  const parsed = McpSnapshotPayloadSchema.safeParse(JSON.parse(snapRow.payloadJson));
  if (!parsed.success) {
    throw new ApiError(400, 'Corrupt MCP snapshot payload', 'INVALID_SNAPSHOT');
  }
  const payload = parsed.data;
  const now = Date.now();

  const [currentTemplates, currentProfiles, currentSources, currentSettings] = await Promise.all([
    store.templates.listAllTemplates(),
    store.profiles.listAllProfiles(),
    store.sources.listAllSources(),
    store.settings.listAllSystemSettings(),
  ]);

  const currentTplById = new Map(currentTemplates.map((t) => [t.id, t]));
  const currentProfById = new Map(currentProfiles.map((p) => [p.id, p]));
  const currentSrcById = new Map(currentSources.map((s) => [s.id, s]));
  const currentSettingByKey = new Map(currentSettings.map((s) => [s.key, s]));

  // 1. Restore global cleaning_config
  await store.settings.saveCleaningConfig(payload.cleaningConfig, now);

  // 2. Restore node_pools
  await store.pools.deleteAllNodePools();
  for (const pool of payload.nodePools) {
    await store.pools.insertNodePool({ ...pool, updatedAt: now });
  }

  // 3. Restore templates (built-in overrides + custom templates; bump revision for ETag invalidation)
  const snapTplIds = new Set(payload.templates.map((t) => t.id));
  for (const existing of currentTemplates) {
    if (existing.isBuiltin === 0 && !snapTplIds.has(existing.id)) {
      const refs = await store.profiles.listProfileIdsByTemplate(existing.id);
      if (refs.length === 0) {
        await store.templates.deleteTemplate(existing.id);
      }
    }
  }
  for (const tpl of payload.templates) {
    const cur = currentTplById.get(tpl.id);
    if (cur) {
      await store.templates.updateTemplate(tpl.id, {
        name: tpl.name,
        description: tpl.description,
        ...(tpl.isBuiltin === 0 ? { irJson: tpl.irJson } : {}),
        overrideIrJson: tpl.overrideIrJson,
        overrideBaseHash: tpl.overrideBaseHash,
        revision: Math.max(cur.revision, tpl.revision) + 1,
        updatedAt: now,
      });
    } else if (tpl.isBuiltin === 0) {
      await store.templates.insertTemplate({ ...tpl, updatedAt: now });
    }
  }

  // 4. Restore profile non-secret fields ONLY (current tokenHash / tokenEnc / tokenPrefix stay untouched!)
  for (const prof of payload.profiles) {
    if (!currentProfById.has(prof.id)) continue;
    await store.profiles.updateProfile(prof.id, {
      name: prof.name,
      description: prof.description,
      templateId: prof.templateId,
      poolId: prof.poolId,
      sourceIdsJson: prof.sourceIdsJson,
      includeAllManualNodes: prof.includeAllManualNodes,
      manualNodeIdsJson: prof.manualNodeIdsJson,
      defaultTarget: prof.defaultTarget,
      defaultPlatform: prof.defaultPlatform,
      queryOverridesJson: prof.queryOverridesJson,
      enabled: prof.enabled,
      autoSyncOnFetch: prof.autoSyncOnFetch,
      updatedAt: now,
    });
  }

  // 5. Restore source non-secret metadata ONLY (current encrypted URLs / proxy creds stay untouched!)
  for (const src of payload.sources) {
    if (!currentSrcById.has(src.id)) continue;
    await store.sources.updateSource(src.id, {
      name: src.name,
      enabled: src.enabled,
      sortOrder: src.sortOrder,
      prefixTag: src.prefixTag,
      syncIntervalMin: src.syncIntervalMin,
      useUpstreamProxy: src.useUpstreamProxy,
      customUserAgent: src.customUserAgent,
      updatedAt: now,
    });
  }

  // 6. Restore non-secret system_settings (never touching mcp_config or any row with secret_enc)
  for (const setting of payload.systemSettings) {
    if (setting.key === 'mcp_config' || setting.key === 'cleaning_config') continue;
    const existing = currentSettingByKey.get(setting.key);
    if (existing && existing.secretEnc !== null) continue;
    if (existing) {
      await store.settings.updateSystemSetting(setting.key, {
        valueJson: setting.valueJson,
        updatedAt: now,
      });
    } else {
      await store.settings.insertSystemSetting({
        key: setting.key,
        valueJson: setting.valueJson,
        secretEnc: null,
        updatedAt: now,
      });
    }
  }

  await writeAuditLog(deps.dbRuntime, {
    category: 'mcp',
    action: 'snapshot.rollback',
    targetId: snapshotId,
    level: 'warn',
    detail: { snapshotTool: snapRow.toolName, snapshotSummary: snapRow.summary },
    createdAt: now,
  });

  return { ok: true, snapshotId, restoredAt: now };
}
