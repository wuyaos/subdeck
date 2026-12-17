import { computeTemplateIrHash } from '@subdeck/db';
import {
  type GlobalConfigV3,
  GlobalConfigV3Schema,
  type NodePoolDto,
  REDACTED_SECRET_PLACEHOLDER,
  StoredMcpConfigSchema,
} from '@subdeck/shared';
import {
  decryptAesGcm,
  encryptAesGcm,
  generateRandomToken,
  sha256Hex,
} from '@subdeck/shared/crypto';
import { TemplateIRv1Schema } from '@subdeck/shared/ir';
import type { ProfileTarget, QueryOverrides } from '@subdeck/shared/models';
import { ApiError } from '../../middleware/error';
import type { AppDeps } from '../../types';
import { parseJsonArray, parseJsonObject } from '../../utils/http';
import { writeAuditLog } from '../audit';
import { resolveStore } from '../store';

const SECRET_CONFIG_KEYS = new Set([
  'uuid',
  'password',
  'username',
  'privateKey',
  'presharedKey',
  'shortId',
  'publicKey',
  'token',
  'secret',
]);

function maskNodeConfig(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (SECRET_CONFIG_KEYS.has(k) && typeof v === 'string' && v.length > 0) {
      out[k] = REDACTED_SECRET_PLACEHOLDER;
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = maskNodeConfig(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function restoreRedactedConfigFields(
  incoming: Record<string, unknown>,
  existing: Record<string, unknown> | null,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(incoming)) {
    if (v === REDACTED_SECRET_PLACEHOLDER && existing && k in existing) {
      out[k] = existing[k];
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      const existingSub =
        existing &&
        typeof existing[k] === 'object' &&
        existing[k] !== null &&
        !Array.isArray(existing[k])
          ? (existing[k] as Record<string, unknown>)
          : null;
      out[k] = restoreRedactedConfigFields(v as Record<string, unknown>, existingSub);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function hasRedactedPlaceholder(obj: unknown): boolean {
  if (obj === REDACTED_SECRET_PLACEHOLDER) return true;
  if (Array.isArray(obj)) return obj.some(hasRedactedPlaceholder);
  if (obj && typeof obj === 'object') {
    return Object.values(obj as Record<string, unknown>).some(hasRedactedPlaceholder);
  }
  return false;
}

export async function exportGlobalConfigV3(
  deps: AppDeps,
  options: { maskSecrets?: boolean } = {},
): Promise<GlobalConfigV3> {
  const maskSecrets = options.maskSecrets !== false;
  const store = resolveStore(deps);

  const [
    cleaningConfig,
    poolRows,
    sourceRows,
    manualRows,
    templateRows,
    profileRows,
    mcpPersisted,
    settingRows,
  ] = await Promise.all([
    store.settings.getCleaningConfig(),
    store.pools.listNodePools(),
    store.sources.listAllSources(),
    store.sources.listAllManualNodes(),
    store.templates.listAllTemplates(),
    store.profiles.listAllProfiles(),
    store.settings.getMcpConfig(),
    store.settings.listAllSystemSettings(),
  ]);

  const nodePools: NodePoolDto[] = poolRows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    sourceIds: parseJsonArray<string>(row.sourceIdsJson),
    includeAllManualNodes: row.includeAllManualNodes === 1,
    manualNodeIds: parseJsonArray<string>(row.manualNodeIdsJson),
    onlyQuality: row.onlyQuality === 1,
    regions: parseJsonArray<string>(row.regionsJson),
    excludeRegions: parseJsonArray<string>(row.excludeRegionsJson),
    sortOrder: row.sortOrder,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));

  const sources = await Promise.all(
    sourceRows.map(async (row) => ({
      id: row.id,
      name: row.name,
      kind: row.kind,
      url: row.urlEnc
        ? maskSecrets
          ? REDACTED_SECRET_PLACEHOLDER
          : await decryptAesGcm(row.urlEnc, deps.appSecret)
        : null,
      customUserAgent: row.customUserAgent,
      useUpstreamProxy: row.useUpstreamProxy === 1,
      upstreamProxyOverride: row.upstreamProxyOverrideEnc
        ? maskSecrets
          ? REDACTED_SECRET_PLACEHOLDER
          : await decryptAesGcm(row.upstreamProxyOverrideEnc, deps.appSecret)
        : null,
      enabled: row.enabled === 1,
      sortOrder: row.sortOrder,
      prefixTag: row.prefixTag,
      syncIntervalMin: row.syncIntervalMin,
    })),
  );

  const manualNodes = await Promise.all(
    manualRows.map(async (row) => {
      const decrypted = JSON.parse(await decryptAesGcm(row.nodeConfigEnc, deps.appSecret)) as Record<
        string,
        unknown
      >;
      return {
        id: row.id,
        sourceId: row.sourceId,
        name: row.name,
        protocol: row.protocol,
        server: row.server,
        port: row.port,
        config: maskSecrets ? maskNodeConfig(decrypted) : decrypted,
        tags: parseJsonArray<string>(row.tagsJson),
        enabled: row.enabled === 1,
        sortOrder: row.sortOrder,
      };
    }),
  );

  const templates = templateRows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    isBuiltin: row.isBuiltin === 1,
    presetKey: row.presetKey,
    ir: TemplateIRv1Schema.parse(JSON.parse(row.irJson)),
    overrideIr: row.overrideIrJson ? TemplateIRv1Schema.parse(JSON.parse(row.overrideIrJson)) : null,
  }));

  const profiles = await Promise.all(
    profileRows.map(async (row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      templateId: row.templateId,
      poolId: row.poolId,
      sourceIds: parseJsonArray<string>(row.sourceIdsJson),
      includeAllManualNodes: row.includeAllManualNodes === 1,
      manualNodeIds: parseJsonArray<string>(row.manualNodeIdsJson),
      token: maskSecrets
        ? REDACTED_SECRET_PLACEHOLDER
        : await decryptAesGcm(row.tokenEnc, deps.appSecret),
      defaultTarget: row.defaultTarget as ProfileTarget,
      defaultPlatform: (row.defaultPlatform as 'auto' | 'all' | 'router' | 'desktop' | 'mobile') ?? 'auto',
      queryOverrides: parseJsonObject<QueryOverrides>(row.queryOverridesJson, {}),
      enabled: row.enabled === 1,
      autoSyncOnFetch: row.autoSyncOnFetch === 1,
    })),
  );

  const mcpTokenPlain =
    mcpPersisted.secretEnc && !maskSecrets
      ? await decryptAesGcm(mcpPersisted.secretEnc, deps.appSecret)
      : mcpPersisted.secretEnc
        ? REDACTED_SECRET_PLACEHOLDER
        : null;

  const systemSettingsMap: Record<string, unknown> = {};
  for (const row of settingRows) {
    if (row.key === 'cleaning_config' || row.key === 'mcp_config') continue;
    try {
      const parsed = JSON.parse(row.valueJson) as Record<string, unknown>;
      systemSettingsMap[row.key] = maskSecrets ? maskNodeConfig(parsed) : parsed;
    } catch {
      systemSettingsMap[row.key] = row.valueJson;
    }
  }

  return GlobalConfigV3Schema.parse({
    schema: 'subdeck.config.v3',
    exportedAt: new Date().toISOString(),
    masked: maskSecrets,
    cleaningConfig,
    nodePools,
    sources,
    manualNodes,
    templates,
    profiles,
    mcpConfig: {
      enabled: mcpPersisted.config.enabled,
      token: mcpTokenPlain,
      writeNodesAndPools: mcpPersisted.config.writeNodesAndPools,
      writeStrategies: mcpPersisted.config.writeStrategies,
      writeOutputsAndSys: mcpPersisted.config.writeOutputsAndSys,
      autoSnapshotOnWrite: mcpPersisted.config.autoSnapshotOnWrite,
    },
    systemSettings: systemSettingsMap,
  });
}

export async function importGlobalConfigV3(
  deps: AppDeps,
  input: { config: unknown; mode: 'merge' | 'replace' },
): Promise<{
  ok: true;
  mode: 'merge' | 'replace';
  warnings: string[];
  counts: {
    nodePools: number;
    sources: number;
    manualNodes: number;
    templates: number;
    profiles: number;
  };
}> {
  const parsed = GlobalConfigV3Schema.safeParse(input.config);
  if (!parsed.success) {
    throw new ApiError(400, 'Invalid subdeck.config.v3 payload', 'INVALID_CONFIG_V3', {
      issues: parsed.error.issues,
    });
  }

  const data = parsed.data;
  const store = resolveStore(deps);
  const now = Date.now();
  const warnings: string[] = [];

  if (input.mode === 'replace' && (data.masked || hasRedactedPlaceholder(data))) {
    warnings.push(
      '警告：源字段含脱敏占位符，对应源或凭据在 replace 模式下导入后需重新填入订阅链接/密钥。',
    );
  }

  const [existingSources, existingManuals, existingProfiles, existingTemplates, existingMcp] =
    await Promise.all([
      store.sources.listAllSources(),
      store.sources.listAllManualNodes(),
      store.profiles.listAllProfiles(),
      store.templates.listAllTemplates(),
      store.settings.getMcpConfig(),
    ]);

  const sourceById = new Map(existingSources.map((s) => [s.id, s]));
  const manualById = new Map(existingManuals.map((m) => [m.id, m]));
  const profileById = new Map(existingProfiles.map((p) => [p.id, p]));
  const templateById = new Map(existingTemplates.map((t) => [t.id, t]));

  if (input.mode === 'replace') {
    await deps.dbRuntime.runBatch([
      store.profiles.deleteAllProfiles(),
      store.pools.deleteAllNodePools(),
      store.templates.deleteNonBuiltinTemplates(),
      store.sources.deleteAllManualNodes(),
      store.sources.deleteAllSourceSnapshots(),
      store.sources.deleteAllSources(),
    ]);
  }

  await store.settings.saveCleaningConfig(data.cleaningConfig, now);

  for (const pool of data.nodePools) {
    const existing = await store.pools.getNodePoolById(pool.id);
    const values = {
      name: pool.name,
      description: pool.description,
      sourceIdsJson: JSON.stringify(pool.sourceIds),
      includeAllManualNodes: pool.includeAllManualNodes ? 1 : 0,
      manualNodeIdsJson: JSON.stringify(pool.manualNodeIds),
      onlyQuality: pool.onlyQuality ? 1 : 0,
      regionsJson: JSON.stringify(pool.regions),
      excludeRegionsJson: JSON.stringify(pool.excludeRegions),
      sortOrder: pool.sortOrder,
      updatedAt: now,
    };
    if (existing) {
      await store.pools.updateNodePool(pool.id, values);
    } else {
      await store.pools.insertNodePool({ id: pool.id, ...values, createdAt: now });
    }
  }

  for (const src of data.sources) {
    const prev = input.mode === 'merge' ? sourceById.get(src.id) : undefined;
    let urlEnc: string | null = prev?.urlEnc ?? null;
    let urlHash: string | null = prev?.urlHash ?? null;
    if (src.url && src.url !== REDACTED_SECRET_PLACEHOLDER) {
      urlEnc = await encryptAesGcm(src.url, deps.appSecret);
      urlHash = await sha256Hex(src.url);
    } else if (src.url === null) {
      urlEnc = null;
      urlHash = null;
    }

    let proxyEnc: string | null = prev?.upstreamProxyOverrideEnc ?? null;
    if (src.upstreamProxyOverride && src.upstreamProxyOverride !== REDACTED_SECRET_PLACEHOLDER) {
      proxyEnc = await encryptAesGcm(src.upstreamProxyOverride, deps.appSecret);
    } else if (src.upstreamProxyOverride === null) {
      proxyEnc = null;
    }

    if (prev) {
      await store.sources.updateSource(src.id, {
        name: src.name,
        urlEnc,
        urlHash,
        customUserAgent: src.customUserAgent,
        useUpstreamProxy: src.useUpstreamProxy ? 1 : 0,
        upstreamProxyOverrideEnc: proxyEnc,
        enabled: src.enabled ? 1 : 0,
        sortOrder: src.sortOrder,
        prefixTag: src.prefixTag,
        syncIntervalMin: src.syncIntervalMin,
        updatedAt: now,
      });
    } else {
      await store.sources.insertSource({
        id: src.id,
        name: src.name,
        kind: src.kind,
        urlEnc,
        urlHash,
        customUserAgent: src.customUserAgent,
        useUpstreamProxy: src.useUpstreamProxy ? 1 : 0,
        upstreamProxyOverrideEnc: proxyEnc,
        enabled: src.enabled ? 1 : 0,
        sortOrder: src.sortOrder,
        prefixTag: src.prefixTag,
        syncIntervalMin: src.syncIntervalMin,
        lastStatus: 'never',
        nodeCount: 0,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  for (const mn of data.manualNodes) {
    const prev = input.mode === 'merge' ? manualById.get(mn.id) : undefined;
    let prevConfig: Record<string, unknown> | null = null;
    if (prev) {
      try {
        prevConfig = JSON.parse(await decryptAesGcm(prev.nodeConfigEnc, deps.appSecret)) as Record<
          string,
          unknown
        >;
      } catch {
        prevConfig = null;
      }
    }
    const mergedCfg = restoreRedactedConfigFields(mn.config, prevConfig);
    const nodeConfigEnc = await encryptAesGcm(JSON.stringify(mergedCfg), deps.appSecret);
    if (prev) {
      await store.sources.updateManualNode(mn.id, {
        sourceId: mn.sourceId,
        name: mn.name,
        protocol: mn.protocol,
        server: mn.server,
        port: mn.port,
        nodeConfigEnc,
        tagsJson: JSON.stringify(mn.tags),
        enabled: mn.enabled ? 1 : 0,
        sortOrder: mn.sortOrder,
        updatedAt: now,
      });
    } else {
      await store.sources.insertManualNode({
        id: mn.id,
        sourceId: mn.sourceId,
        name: mn.name,
        protocol: mn.protocol,
        server: mn.server,
        port: mn.port,
        nodeConfigEnc,
        tagsJson: JSON.stringify(mn.tags),
        enabled: mn.enabled ? 1 : 0,
        sortOrder: mn.sortOrder,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  for (const tpl of data.templates) {
    const prev = templateById.get(tpl.id);
    if (tpl.isBuiltin) {
      if (prev && tpl.overrideIr) {
        const baseHash = await computeTemplateIrHash(prev.irJson);
        await store.templates.saveBuiltinTemplateOverride(prev.id, {
          overrideIrJson: JSON.stringify(tpl.overrideIr),
          overrideBaseHash: baseHash,
          revision: prev.revision,
          now,
        });
      }
      continue;
    }
    if (prev && input.mode === 'merge') {
      await store.templates.updateTemplate(tpl.id, {
        name: tpl.name,
        description: tpl.description,
        irJson: JSON.stringify(tpl.ir),
        revision: prev.revision + 1,
        updatedAt: now,
      });
    } else {
      await store.templates.insertTemplate({
        id: tpl.id,
        name: tpl.name,
        description: tpl.description,
        isBuiltin: 0,
        presetKey: null,
        schemaVersion: 1,
        irJson: JSON.stringify(tpl.ir),
        revision: 1,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  for (const prof of data.profiles) {
    const prev = input.mode === 'merge' ? profileById.get(prof.id) : undefined;
    let tokenHash: string;
    let tokenEnc: string;
    let tokenPrefix: string;

    if (prof.token && prof.token !== REDACTED_SECRET_PLACEHOLDER) {
      tokenHash = await sha256Hex(prof.token);
      tokenEnc = await encryptAesGcm(prof.token, deps.appSecret);
      tokenPrefix = prof.token.slice(0, 10);
    } else if (prev) {
      tokenHash = prev.tokenHash;
      tokenEnc = prev.tokenEnc;
      tokenPrefix = prev.tokenPrefix;
    } else {
      const fresh = `sd_${generateRandomToken(24)}`;
      tokenHash = await sha256Hex(fresh);
      tokenEnc = await encryptAesGcm(fresh, deps.appSecret);
      tokenPrefix = fresh.slice(0, 10);
    }

    if (prev) {
      await store.profiles.updateProfile(prof.id, {
        name: prof.name,
        description: prof.description,
        templateId: prof.templateId,
        poolId: prof.poolId,
        sourceIdsJson: JSON.stringify(prof.sourceIds),
        includeAllManualNodes: prof.includeAllManualNodes ? 1 : 0,
        manualNodeIdsJson: JSON.stringify(prof.manualNodeIds),
        tokenHash,
        tokenEnc,
        tokenPrefix,
        defaultTarget: prof.defaultTarget,
        defaultPlatform: prof.defaultPlatform,
        queryOverridesJson: JSON.stringify(prof.queryOverrides),
        enabled: prof.enabled ? 1 : 0,
        autoSyncOnFetch: prof.autoSyncOnFetch ? 1 : 0,
        updatedAt: now,
      });
    } else {
      await store.profiles.insertProfile({
        id: prof.id,
        name: prof.name,
        description: prof.description,
        templateId: prof.templateId,
        poolId: prof.poolId,
        sourceIdsJson: JSON.stringify(prof.sourceIds),
        includeAllManualNodes: prof.includeAllManualNodes ? 1 : 0,
        manualNodeIdsJson: JSON.stringify(prof.manualNodeIds),
        tokenHash,
        tokenEnc,
        tokenPrefix,
        defaultTarget: prof.defaultTarget,
        defaultPlatform: prof.defaultPlatform,
        queryOverridesJson: JSON.stringify(prof.queryOverrides),
        enabled: prof.enabled ? 1 : 0,
        autoSyncOnFetch: prof.autoSyncOnFetch ? 1 : 0,
        accessCount: 0,
        lastAccessAt: null,
        lastAccessUa: null,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  if (data.mcpConfig) {
    const incomingToken = data.mcpConfig.token;
    if (incomingToken && incomingToken !== REDACTED_SECRET_PLACEHOLDER) {
      const tokenHash = await sha256Hex(incomingToken);
      const secretEnc = await encryptAesGcm(incomingToken, deps.appSecret);
      await store.settings.saveMcpConfig(
        StoredMcpConfigSchema.parse({
          enabled: data.mcpConfig.enabled,
          tokenHash,
          tokenPrefix: incomingToken.slice(0, 10),
          writeNodesAndPools: data.mcpConfig.writeNodesAndPools,
          writeStrategies: data.mcpConfig.writeStrategies,
          writeOutputsAndSys: data.mcpConfig.writeOutputsAndSys,
          autoSnapshotOnWrite: data.mcpConfig.autoSnapshotOnWrite,
        }),
        { secretEnc, now },
      );
    } else {
      await store.settings.saveMcpConfig(
        StoredMcpConfigSchema.parse({
          ...existingMcp.config,
          enabled: data.mcpConfig.enabled,
          writeNodesAndPools: data.mcpConfig.writeNodesAndPools,
          writeStrategies: data.mcpConfig.writeStrategies,
          writeOutputsAndSys: data.mcpConfig.writeOutputsAndSys,
          autoSnapshotOnWrite: data.mcpConfig.autoSnapshotOnWrite,
        }),
        { now },
      );
    }
  }

  await writeAuditLog(deps.dbRuntime, {
    category: 'backup',
    action: 'config_v3_import',
    level: 'info',
    detail: {
      mode: input.mode,
      nodePools: data.nodePools.length,
      sources: data.sources.length,
      templates: data.templates.length,
      profiles: data.profiles.length,
    },
    createdAt: now,
  });

  return {
    ok: true,
    mode: input.mode,
    warnings,
    counts: {
      nodePools: data.nodePools.length,
      sources: data.sources.length,
      manualNodes: data.manualNodes.length,
      templates: data.templates.length,
      profiles: data.profiles.length,
    },
  };
}
