import {
  manualNodes,
  profiles,
  seedBuiltinTemplates,
  sourceSnapshots,
  sources,
  systemSettings,
  templates,
  type AppBatchItem,
} from '@subdeck/db';
import {
  decryptAesGcm,
  decryptBackupEnvelope,
  encryptAesGcm,
  encryptBackupEnvelope,
  sha256Hex,
} from '@subdeck/shared/crypto';
import { TemplateIRv1Schema } from '@subdeck/shared/ir';
import {
  type BackupExportRequest,
  type BackupInspectResponse,
  type BackupManualNodeRecord,
  type BackupProfileRecord,
  type BackupSettingRecord,
  type BackupSnapshotRecord,
  type BackupSourceRecord,
  type BackupTemplateRecord,
  type ProfileTarget,
  type ProxyNode,
  type QueryOverrides,
  type RawFormat,
  type SourceKind,
  type SourceStatus,
  type SubDeckBackupEnvelope,
  type SubDeckBackupPayloadV1,
} from '@subdeck/shared/models';
import { eq } from 'drizzle-orm';
import { ApiError } from '../middleware/error';
import type { AppDeps } from '../types';
import { parseJsonArray, parseJsonObject } from '../utils/http';
import { createAuditLogStatement } from './audit';

export async function exportFullBackup(
  deps: AppDeps,
  options: BackupExportRequest,
): Promise<SubDeckBackupEnvelope> {
  const { db } = deps.dbRuntime;

  const [sourceRows, manualRows, templateRows, profileRows, settingRows] = await Promise.all([
    db.select().from(sources),
    db.select().from(manualNodes),
    db.select().from(templates),
    db.select().from(profiles),
    db.select().from(systemSettings),
  ]);

  const backupSources: BackupSourceRecord[] = await Promise.all(
    sourceRows.map(async (row) => ({
      id: row.id,
      name: row.name,
      kind: row.kind as SourceKind,
      url: row.urlEnc ? await decryptAesGcm(row.urlEnc, deps.appSecret) : null,
      customUserAgent: row.customUserAgent,
      useUpstreamProxy: row.useUpstreamProxy === 1,
      upstreamProxyOverride: row.upstreamProxyOverrideEnc
        ? await decryptAesGcm(row.upstreamProxyOverrideEnc, deps.appSecret)
        : null,
      enabled: row.enabled === 1,
      sortOrder: row.sortOrder,
      prefixTag: row.prefixTag,
      syncIntervalMin: row.syncIntervalMin,
      lastSyncAt: row.lastSyncAt,
      lastSuccessAt: row.lastSuccessAt,
      lastStatus: row.lastStatus as SourceStatus,
      lastError: row.lastError,
      lastHttpStatus: row.lastHttpStatus,
      etag: row.etag,
      userinfo: {
        upload: row.userinfoUpload,
        download: row.userinfoDownload,
        total: row.userinfoTotal,
        expire: row.userinfoExpire,
      },
      nodeCount: row.nodeCount,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
  );

  let backupSnapshots: BackupSnapshotRecord[] | undefined;
  if (options.includeSnapshots) {
    const snapRows = await db.select().from(sourceSnapshots);
    backupSnapshots = await Promise.all(
      snapRows.map(async (row) => ({
        id: row.id,
        sourceId: row.sourceId,
        isCurrent: row.isCurrent === 1,
        rawFormat: row.rawFormat as RawFormat,
        nodes: JSON.parse(await decryptAesGcm(row.payloadEnc, deps.appSecret)) as ProxyNode[],
        contentHash: row.contentHash,
        nodeCount: row.nodeCount,
        parseWarnings: parseJsonArray<string>(row.parseWarningsJson),
        fetchedAt: row.fetchedAt,
      })),
    );
  }

  const backupManualNodes: BackupManualNodeRecord[] = await Promise.all(
    manualRows.map(async (row) => ({
      id: row.id,
      sourceId: row.sourceId,
      tags: parseJsonArray<string>(row.tagsJson),
      enabled: row.enabled === 1,
      sortOrder: row.sortOrder,
      config: JSON.parse(await decryptAesGcm(row.nodeConfigEnc, deps.appSecret)) as ProxyNode,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
  );

  const backupTemplates: BackupTemplateRecord[] = templateRows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    isBuiltin: row.isBuiltin === 1,
    presetKey: row.presetKey,
    revision: row.revision,
    ir: TemplateIRv1Schema.parse(JSON.parse(row.irJson)),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));

  const backupProfiles: BackupProfileRecord[] = await Promise.all(
    profileRows.map(async (row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      templateId: row.templateId,
      sourceIds: parseJsonArray<string>(row.sourceIdsJson),
      includeAllManualNodes: row.includeAllManualNodes === 1,
      manualNodeIds: parseJsonArray<string>(row.manualNodeIdsJson),
      token: await decryptAesGcm(row.tokenEnc, deps.appSecret),
      defaultTarget: row.defaultTarget as ProfileTarget,
      queryOverrides: parseJsonObject<QueryOverrides>(row.queryOverridesJson, {}),
      enabled: row.enabled === 1,
      autoSyncOnFetch: row.autoSyncOnFetch === 1,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
  );

  const backupSettings: BackupSettingRecord[] = await Promise.all(
    settingRows.map(async (row) => ({
      key: row.key,
      value: JSON.parse(row.valueJson) as unknown,
      secret: row.secretEnc ? await decryptAesGcm(row.secretEnc, deps.appSecret) : null,
      updatedAt: row.updatedAt,
    })),
  );

  const payload: SubDeckBackupPayloadV1 = {
    formatVersion: 1,
    exportedAt: Date.now(),
    sources: backupSources,
    ...(backupSnapshots ? { snapshots: backupSnapshots } : {}),
    manualNodes: backupManualNodes,
    templates: backupTemplates,
    profiles: backupProfiles,
    settings: backupSettings,
  };

  return encryptBackupEnvelope(payload, options.passphrase);
}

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

  const { db } = deps.dbRuntime;
  const statements: AppBatchItem[] = [
    db.delete(profiles),
    db.delete(sourceSnapshots),
    db.delete(manualNodes),
    db.delete(sources),
    db.delete(templates).where(eq(templates.isBuiltin, 0)),
    db.delete(systemSettings),
  ];

  for (const setting of payload.settings) {
    statements.push(
      db.insert(systemSettings).values({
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
      db.insert(templates).values({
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
      db.insert(sources).values({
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
      db.insert(sourceSnapshots).values({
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
      db.insert(manualNodes).values({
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

  for (const prof of payload.profiles) {
    statements.push(
      db.insert(profiles).values({
        id: prof.id,
        name: prof.name,
        description: prof.description,
        templateId: prof.templateId,
        sourceIdsJson: JSON.stringify(prof.sourceIds),
        includeAllManualNodes: prof.includeAllManualNodes ? 1 : 0,
        manualNodeIdsJson: JSON.stringify(prof.manualNodeIds),
        tokenHash: await sha256Hex(prof.token),
        tokenEnc: await encryptAesGcm(prof.token, deps.appSecret),
        tokenPrefix: prof.token.slice(0, 8),
        defaultTarget: prof.defaultTarget,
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
  return counts;
}
