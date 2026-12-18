import {
  type AppBatchItem,
  deleteAllNodePools,
  insertNodePool,
  seedBuiltinTemplates,
} from '@subdeck/db';
import { decryptBackupEnvelope, encryptAesGcm, sha256Hex } from '@subdeck/shared/crypto';
import type { BackupInspectResponse, SubDeckBackupPayloadV1 } from '@subdeck/shared/models';
import { ApiError } from '../../middleware/error';
import type { AppDeps } from '../../types';
import { createAuditLogStatement } from '../audit';
import { resolveStore } from '../store';

export async function inspectBackupEnvelope(
  backup: unknown,
  passphrase?: string,
): Promise<BackupInspectResponse> {
  let payload: SubDeckBackupPayloadV1;
  let encrypted = false;
  if (
    backup &&
    typeof backup === 'object' &&
    'encrypted' in backup &&
    (backup as { encrypted?: unknown }).encrypted === true
  ) {
    encrypted = true;
  }

  try {
    payload = await decryptBackupEnvelope(backup, passphrase);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid or unreadable backup';
    throw new ApiError(400, message, 'BACKUP_DECRYPT_ERROR');
  }

  return {
    encrypted,
    formatVersion: payload.formatVersion,
    exportedAt: payload.exportedAt,
    counts: {
      sources: payload.sources.length,
      snapshots: payload.snapshots?.length ?? 0,
      manualNodes: payload.manualNodes.length,
      templates: payload.templates.length,
      profiles: payload.profiles.length,
      settings: payload.settings.length,
    },
  };
}

export async function restoreFullBackup(
  deps: AppDeps,
  backup: unknown,
  passphrase?: string,
): Promise<BackupInspectResponse['counts']> {
  let payload: SubDeckBackupPayloadV1;
  try {
    payload = await decryptBackupEnvelope(backup, passphrase);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid or unreadable backup';
    throw new ApiError(400, message, 'BACKUP_DECRYPT_ERROR');
  }

  // Ensure built-in templates are present before inserting restored profiles that may reference them
  await seedBuiltinTemplates(deps.dbRuntime);

  const store = resolveStore(deps);
  const statements: AppBatchItem[] = [
    store.profiles.deleteAllProfiles(),
    deleteAllNodePools(deps.dbRuntime),
    store.sources.deleteAllSourceSnapshots(),
    store.sources.deleteAllManualNodes(),
    store.sources.deleteAllSources(),
    store.templates.deleteNonBuiltinTemplates(),
    store.settings.deleteAllSystemSettings(),
  ];

  for (const setting of payload.settings) {
    statements.push(
      store.settings.insertSystemSetting({
        key: setting.key,
        valueJson: JSON.stringify(setting.value ?? {}),
        secretEnc: setting.secret ? await encryptAesGcm(setting.secret, deps.appSecret) : null,
        updatedAt: setting.updatedAt,
      }),
    );
  }

  for (const tpl of payload.templates) {
    if (tpl.isBuiltin) continue;
    statements.push(
      store.templates.insertTemplate({
        id: tpl.id,
        name: tpl.name,
        description: tpl.description,
        isBuiltin: 0,
        presetKey: null,
        schemaVersion: 1,
        irJson: JSON.stringify(tpl.ir),
        revision: tpl.revision,
        createdAt: tpl.createdAt,
        updatedAt: tpl.updatedAt,
      }),
    );
  }

  for (const src of payload.sources) {
    statements.push(
      store.sources.insertSource({
        id: src.id,
        name: src.name,
        kind: src.kind,
        urlEnc: src.url ? await encryptAesGcm(src.url, deps.appSecret) : null,
        urlHash: src.url ? await sha256Hex(src.url) : null,
        customUserAgent: src.customUserAgent ?? null,
        useUpstreamProxy: src.useUpstreamProxy ? 1 : 0,
        upstreamProxyOverrideEnc: src.upstreamProxyOverride
          ? await encryptAesGcm(src.upstreamProxyOverride, deps.appSecret)
          : null,
        enabled: src.enabled ? 1 : 0,
        sortOrder: src.sortOrder,
        prefixTag: src.prefixTag ?? null,
        syncIntervalMin: src.syncIntervalMin,
        lastSyncAt: src.lastSyncAt ?? null,
        lastSuccessAt: src.lastSuccessAt ?? null,
        lastStatus: src.lastStatus,
        lastError: src.lastError ?? null,
        lastHttpStatus: src.lastHttpStatus ?? null,
        etag: src.etag ?? null,
        userinfoUpload: src.userinfo?.upload ?? null,
        userinfoDownload: src.userinfo?.download ?? null,
        userinfoTotal: src.userinfo?.total ?? null,
        userinfoExpire: src.userinfo?.expire ?? null,
        nodeCount: src.nodeCount,
        createdAt: src.createdAt,
        updatedAt: src.updatedAt,
      }),
    );
  }

  for (const snap of payload.snapshots ?? []) {
    statements.push(
      store.sources.insertSourceSnapshot({
        id: snap.id,
        sourceId: snap.sourceId,
        isCurrent: snap.isCurrent ? 1 : 0,
        rawFormat: snap.rawFormat,
        payloadEnc: await encryptAesGcm(JSON.stringify(snap.nodes), deps.appSecret),
        contentHash: snap.contentHash,
        nodeCount: snap.nodeCount,
        parseWarningsJson: JSON.stringify(snap.parseWarnings),
        fetchedAt: snap.fetchedAt,
      }),
    );
  }

  for (const node of payload.manualNodes) {
    statements.push(
      store.sources.insertManualNode({
        id: node.id,
        sourceId: node.sourceId ?? null,
        name: node.config.name,
        protocol: node.config.protocol,
        server: node.config.server,
        port: node.config.port,
        nodeConfigEnc: await encryptAesGcm(JSON.stringify(node.config), deps.appSecret),
        tagsJson: JSON.stringify(node.tags),
        enabled: node.enabled ? 1 : 0,
        sortOrder: node.sortOrder,
        createdAt: node.createdAt,
        updatedAt: node.updatedAt,
      }),
    );
  }

  for (const pool of payload.nodePools ?? []) {
    statements.push(
      insertNodePool(deps.dbRuntime, {
        id: pool.id,
        name: pool.name,
        description: pool.description,
        sourceIdsJson: JSON.stringify(pool.sourceIds),
        includeAllManualNodes: pool.includeAllManualNodes ? 1 : 0,
        manualNodeIdsJson: JSON.stringify(pool.manualNodeIds),
        onlyQuality: pool.onlyQuality ? 1 : 0,
        regionsJson: JSON.stringify(pool.regions),
        excludeRegionsJson: JSON.stringify(pool.excludeRegions),
        sortOrder: pool.sortOrder,
        createdAt: pool.createdAt,
        updatedAt: pool.updatedAt,
      }),
    );
  }

  for (const prof of payload.profiles) {
    statements.push(
      store.profiles.insertProfile({
        id: prof.id,
        name: prof.name,
        description: prof.description,
        templateId: prof.templateId,
        poolId: prof.poolId ?? null,
        sourceIdsJson: JSON.stringify(prof.sourceIds),
        includeAllManualNodes: prof.includeAllManualNodes ? 1 : 0,
        manualNodeIdsJson: JSON.stringify(prof.manualNodeIds),
        tokenHash: await sha256Hex(prof.token),
        tokenEnc: await encryptAesGcm(prof.token, deps.appSecret),
        tokenPrefix: prof.token.slice(0, 8),
        defaultTarget: prof.defaultTarget,
        defaultPlatform: prof.defaultPlatform,
        queryOverridesJson: JSON.stringify(prof.queryOverrides),
        enabled: prof.enabled ? 1 : 0,
        autoSyncOnFetch: prof.autoSyncOnFetch ? 1 : 0,
        accessCount: 0,
        lastAccessAt: null,
        lastAccessUa: null,
        createdAt: prof.createdAt,
        updatedAt: prof.updatedAt,
      }),
    );
  }

  const counts = {
    sources: payload.sources.length,
    snapshots: payload.snapshots?.length ?? 0,
    manualNodes: payload.manualNodes.length,
    nodePools: payload.nodePools?.length ?? 0,
    templates: payload.templates.length,
    profiles: payload.profiles.length,
    settings: payload.settings.length,
  };

  statements.push(
    createAuditLogStatement(deps.dbRuntime, {
      category: 'backup',
      action: 'restore',
      level: 'info',
      detail: counts,
    }),
  );

  await deps.dbRuntime.runBatch(statements);
  if (deps.probeScheduler) {
    const restoredProbeCfg = await store.settings.getProbeConfig();
    deps.probeScheduler.apply(restoredProbeCfg);
  }
  return counts;
}
