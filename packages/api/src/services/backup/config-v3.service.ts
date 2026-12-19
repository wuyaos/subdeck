import { type AppBatchItem, computeTemplateIrHash } from '@subdeck/db';
import { validateTemplateIR } from '@subdeck/engine';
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
import { resolveStore } from '../store';

const SECRET_EXACT_KEYS = new Set([
  'uuid',
  'password',
  'username',
  'privatekey',
  'presharedkey',
  'shortid',
  'publickey',
  'token',
  'secret',
]);

/** Matches webhook URLs, tokens, passwords, private/API keys, and proxy credential URLs. */
const SECRET_PATTERN_RE =
  /(?:webhook|secret|token|password|privatekey|presharedkey|apikey|proxyurl|proxyoverride)/i;

function isSecretKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (lower === 'tokenprefix' || lower === 'hastoken') return false;
  return SECRET_EXACT_KEYS.has(lower) || SECRET_PATTERN_RE.test(key);
}

function maskSensitiveRecord(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (isSecretKey(k) && typeof v === 'string' && v.length > 0) {
      out[k] = REDACTED_SECRET_PLACEHOLDER;
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = maskSensitiveRecord(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function restoreRedactedRecord(
  incoming: Record<string, unknown>,
  existing: Record<string, unknown> | null,
  options: { stripUnresolvedRedacted?: boolean } = {},
): { record: Record<string, unknown>; unresolvedCount: number } {
  const out: Record<string, unknown> = {};
  let unresolvedCount = 0;

  for (const [k, v] of Object.entries(incoming)) {
    if (v === REDACTED_SECRET_PLACEHOLDER) {
      if (existing && k in existing) {
        out[k] = existing[k];
      } else {
        unresolvedCount += 1;
        if (!options.stripUnresolvedRedacted) {
          out[k] = '';
        }
      }
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      const existingSub =
        existing &&
        typeof existing[k] === 'object' &&
        existing[k] !== null &&
        !Array.isArray(existing[k])
          ? (existing[k] as Record<string, unknown>)
          : null;
      const nested = restoreRedactedRecord(v as Record<string, unknown>, existingSub, options);
      out[k] = nested.record;
      unresolvedCount += nested.unresolvedCount;
    } else {
      out[k] = v;
    }
  }

  return { record: out, unresolvedCount };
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
    chainRole: (row.chainRole as 'normal' | 'relay' | 'landing') || 'normal',
    autoChainMatch: row.autoChainMatch === 1,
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
      const decrypted = JSON.parse(
        await decryptAesGcm(row.nodeConfigEnc, deps.appSecret),
      ) as Record<string, unknown>;
      return {
        id: row.id,
        sourceId: row.sourceId,
        name: row.name,
        protocol: row.protocol,
        server: row.server,
        port: row.port,
        config: maskSecrets ? maskSensitiveRecord(decrypted) : decrypted,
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
    overrideIr: row.overrideIrJson
      ? TemplateIRv1Schema.parse(JSON.parse(row.overrideIrJson))
      : null,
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
      defaultPlatform:
        (row.defaultPlatform as 'auto' | 'all' | 'router' | 'desktop' | 'mobile') ?? 'auto',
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
    if (
      row.key === 'cleaning_config' ||
      row.key === 'mcp_config' ||
      row.key === 'alert_cooldown_state'
    ) {
      continue;
    }
    try {
      const parsed = JSON.parse(row.valueJson) as Record<string, unknown>;
      systemSettingsMap[row.key] =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed) && maskSecrets
          ? maskSensitiveRecord(parsed)
          : parsed;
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

  // Validate all template IRs BEFORE mutating any database rows
  for (const tpl of data.templates) {
    const baseCheck = validateTemplateIR(tpl.ir);
    if (!baseCheck.valid) {
      throw new ApiError(400, `Template "${tpl.name}" failed IR validation`, 'TEMPLATE_INVALID', {
        templateId: tpl.id,
        diagnostics: baseCheck.diagnostics,
      });
    }
    if (tpl.overrideIr) {
      const ovCheck = validateTemplateIR(tpl.overrideIr);
      if (!ovCheck.valid) {
        throw new ApiError(
          400,
          `Template override "${tpl.name}" failed IR validation`,
          'TEMPLATE_INVALID',
          { templateId: tpl.id, diagnostics: ovCheck.diagnostics },
        );
      }
    }
  }

  const [
    existingPools,
    existingSources,
    existingManuals,
    existingProfiles,
    existingTemplates,
    existingMcp,
    existingSettings,
  ] = await Promise.all([
    store.pools.listNodePools(),
    store.sources.listAllSources(),
    store.sources.listAllManualNodes(),
    store.profiles.listAllProfiles(),
    store.templates.listAllTemplates(),
    store.settings.getMcpConfig(),
    store.settings.listAllSystemSettings(),
  ]);

  const poolById = new Map(existingPools.map((p) => [p.id, p]));
  const sourceById = new Map(existingSources.map((s) => [s.id, s]));
  const manualById = new Map(existingManuals.map((m) => [m.id, m]));
  const profileById = new Map(existingProfiles.map((p) => [p.id, p]));
  const templateById = new Map(existingTemplates.map((t) => [t.id, t]));
  const settingByKey = new Map(existingSettings.map((s) => [s.key, s]));

  // Verify profile -> template FK integrity upfront before touching the DB
  const availableTemplateIds = new Set<string>();
  for (const t of existingTemplates) {
    if (t.isBuiltin === 1 || input.mode === 'merge') availableTemplateIds.add(t.id);
  }
  for (const t of data.templates) {
    if (!t.isBuiltin || templateById.has(t.id)) availableTemplateIds.add(t.id);
  }
  const availablePoolIds = new Set<string>();
  if (input.mode === 'merge') {
    for (const p of existingPools) availablePoolIds.add(p.id);
  }
  for (const p of data.nodePools) {
    availablePoolIds.add(p.id);
  }
  for (const prof of data.profiles) {
    if (!availableTemplateIds.has(prof.templateId)) {
      throw new ApiError(
        400,
        `Profile "${prof.name}" references missing template "${prof.templateId}".`,
        'TEMPLATE_NOT_FOUND',
      );
    }
    if (prof.poolId && !availablePoolIds.has(prof.poolId)) {
      throw new ApiError(
        400,
        `Profile "${prof.name}" references missing node pool "${prof.poolId}".`,
        'POOL_NOT_FOUND',
      );
    }
  }

  if (input.mode === 'replace' && (data.masked || hasRedactedPlaceholder(data))) {
    warnings.push(
      '警告：导入包包含脱敏占位符，对应源订阅链接、自建节点凭据或告警 Webhook 需在导入后重新填写。',
    );
  }

  // Build all DB mutations upfront and execute inside ONE atomic runBatch()
  const statements: AppBatchItem[] = [];

  if (input.mode === 'replace') {
    statements.push(
      store.profiles.deleteAllProfiles(),
      store.pools.deleteAllNodePools(),
      store.templates.deleteNonBuiltinTemplates(),
      store.sources.deleteAllManualNodes(),
      store.sources.deleteAllSourceSnapshots(),
      store.sources.deleteAllSources(),
    );
  }

  statements.push(store.settings.saveCleaningConfig(data.cleaningConfig, now));

  for (const pool of data.nodePools) {
    const existing = input.mode === 'merge' ? poolById.get(pool.id) : undefined;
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
      statements.push(store.pools.updateNodePool(pool.id, values));
    } else {
      statements.push(store.pools.insertNodePool({ id: pool.id, ...values, createdAt: now }));
    }
  }

  const redactedSources: string[] = [];
  for (const src of data.sources) {
    const prev = input.mode === 'merge' ? sourceById.get(src.id) : undefined;
    let urlEnc: string | null = prev?.urlEnc ?? null;
    let urlHash: string | null = prev?.urlHash ?? null;
    if (src.url && src.url !== REDACTED_SECRET_PLACEHOLDER) {
      urlEnc = await encryptAesGcm(src.url, deps.appSecret);
      urlHash = await sha256Hex(src.url);
    } else if (src.url === REDACTED_SECRET_PLACEHOLDER && !prev) {
      urlEnc = null;
      urlHash = null;
      redactedSources.push(src.name);
    } else if (src.url === null) {
      urlEnc = null;
      urlHash = null;
    }

    let proxyEnc: string | null = prev?.upstreamProxyOverrideEnc ?? null;
    if (src.upstreamProxyOverride && src.upstreamProxyOverride !== REDACTED_SECRET_PLACEHOLDER) {
      proxyEnc = await encryptAesGcm(src.upstreamProxyOverride, deps.appSecret);
    } else if (
      src.upstreamProxyOverride === null ||
      (src.upstreamProxyOverride === REDACTED_SECRET_PLACEHOLDER && !prev)
    ) {
      proxyEnc = null;
    }

    if (prev) {
      statements.push(
        store.sources.updateSource(src.id, {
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
        }),
      );
    } else {
      statements.push(
        store.sources.insertSource({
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
        }),
      );
    }
  }
  if (redactedSources.length > 0) {
    warnings.push(`订阅源缺少明文链接（已置空待补填）：${redactedSources.join('、')}`);
  }

  const redactedManuals: string[] = [];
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
    const restored = restoreRedactedRecord(mn.config, prevConfig);
    if (restored.unresolvedCount > 0) {
      redactedManuals.push(mn.name);
    }
    const nodeConfigEnc = await encryptAesGcm(JSON.stringify(restored.record), deps.appSecret);
    if (prev) {
      statements.push(
        store.sources.updateManualNode(mn.id, {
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
        }),
      );
    } else {
      statements.push(
        store.sources.insertManualNode({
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
        }),
      );
    }
  }
  if (redactedManuals.length > 0) {
    warnings.push(`自建节点含脱敏凭据（已置空待补填）：${redactedManuals.join('、')}`);
  }

  // Templates: handle built-in overrides (including clearing stale overrides in replace mode)
  const importedBuiltinById = new Map(
    data.templates.filter((t) => t.isBuiltin).map((t) => [t.id, t]),
  );
  for (const existing of existingTemplates) {
    if (existing.isBuiltin !== 1) continue;
    const incoming = importedBuiltinById.get(existing.id);
    if (incoming?.overrideIr) {
      const baseHash = await computeTemplateIrHash(existing.irJson);
      statements.push(
        store.templates.saveBuiltinTemplateOverride(existing.id, {
          overrideIrJson: JSON.stringify(incoming.overrideIr),
          overrideBaseHash: baseHash,
          revision: existing.revision,
          now,
        }),
      );
    } else if (input.mode === 'replace' && existing.overrideIrJson !== null) {
      statements.push(
        store.templates.resetBuiltinTemplateOverride(existing.id, {
          revision: existing.revision,
          now,
        }),
      );
    }
  }

  for (const tpl of data.templates) {
    if (tpl.isBuiltin) continue;
    const prev = templateById.get(tpl.id);
    if (prev && input.mode === 'merge') {
      statements.push(
        store.templates.updateTemplate(tpl.id, {
          name: tpl.name,
          description: tpl.description,
          irJson: JSON.stringify(tpl.ir),
          revision: prev.revision + 1,
          updatedAt: now,
        }),
      );
    } else {
      statements.push(
        store.templates.insertTemplate({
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
        }),
      );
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
      statements.push(
        store.profiles.updateProfile(prof.id, {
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
        }),
      );
    } else {
      statements.push(
        store.profiles.insertProfile({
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
        }),
      );
    }
  }

  if (data.mcpConfig) {
    const incomingToken = data.mcpConfig.token;
    if (incomingToken && incomingToken !== REDACTED_SECRET_PLACEHOLDER) {
      const tokenHash = await sha256Hex(incomingToken);
      const secretEnc = await encryptAesGcm(incomingToken, deps.appSecret);
      statements.push(
        store.settings.saveMcpConfig(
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
        ),
      );
    } else {
      statements.push(
        store.settings.saveMcpConfig(
          StoredMcpConfigSchema.parse({
            ...existingMcp.config,
            enabled: data.mcpConfig.enabled,
            writeNodesAndPools: data.mcpConfig.writeNodesAndPools,
            writeStrategies: data.mcpConfig.writeStrategies,
            writeOutputsAndSys: data.mcpConfig.writeOutputsAndSys,
            autoSnapshotOnWrite: data.mcpConfig.autoSnapshotOnWrite,
          }),
          { now },
        ),
      );
    }
  }

  // Import non-reserved systemSettings while preserving existing masked secrets on merge
  for (const [key, rawVal] of Object.entries(data.systemSettings ?? {})) {
    if (key === 'cleaning_config' || key === 'mcp_config' || key === 'alert_cooldown_state') {
      continue;
    }
    const existingRow = settingByKey.get(key);
    let nextJson: string;
    if (rawVal && typeof rawVal === 'object' && !Array.isArray(rawVal)) {
      let existingObj: Record<string, unknown> | null = null;
      if (existingRow && input.mode === 'merge') {
        try {
          const parsedExisting = JSON.parse(existingRow.valueJson) as unknown;
          if (
            parsedExisting &&
            typeof parsedExisting === 'object' &&
            !Array.isArray(parsedExisting)
          ) {
            existingObj = parsedExisting as Record<string, unknown>;
          }
        } catch {
          existingObj = null;
        }
      }
      const restored = restoreRedactedRecord(rawVal as Record<string, unknown>, existingObj, {
        stripUnresolvedRedacted: true,
      });
      nextJson = JSON.stringify(restored.record);
    } else {
      nextJson = JSON.stringify(rawVal);
    }

    if (existingRow) {
      statements.push(
        store.settings.updateSystemSetting(key, {
          valueJson: nextJson,
          updatedAt: now,
        }),
      );
    } else {
      statements.push(
        store.settings.insertSystemSetting({
          key,
          valueJson: nextJson,
          secretEnc: null,
          updatedAt: now,
        }),
      );
    }
  }

  statements.push(
    store.audit.createAuditLogStatement({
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
    }),
  );

  await deps.dbRuntime.runBatch(statements);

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
