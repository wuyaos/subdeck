import { listNodePools } from '@subdeck/db';
import type { PlatformRole } from '@subdeck/shared';
import { decryptAesGcm, encryptBackupEnvelope } from '@subdeck/shared/crypto';
import { TemplateIRv1Schema } from '@subdeck/shared/ir';
import type {
  BackupExportRequest,
  BackupManualNodeRecord,
  BackupNodePoolRecord,
  BackupProfileRecord,
  BackupSettingRecord,
  BackupSnapshotRecord,
  BackupSourceRecord,
  BackupTemplateRecord,
  ProfileTarget,
  ProxyNode,
  QueryOverrides,
  RawFormat,
  SourceKind,
  SourceStatus,
  SubDeckBackupEnvelope,
  SubDeckBackupPayloadV1,
} from '@subdeck/shared/models';
import type { AppDeps } from '../../types';
import { parseJsonArray, parseJsonObject } from '../../utils/http';
import { resolveStore } from '../store';

export async function exportFullBackup(
  deps: AppDeps,
  options: BackupExportRequest,
): Promise<SubDeckBackupEnvelope> {
  const store = resolveStore(deps);

  const [sourceRows, manualRows, poolRows, templateRows, profileRows, settingRows] =
    await Promise.all([
      store.sources.listAllSources(),
      store.sources.listAllManualNodes(),
      listNodePools(deps.dbRuntime),
      store.templates.listAllTemplates(),
      store.profiles.listAllProfiles(),
      store.settings.listAllSystemSettings(),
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
    const snapRows = await store.sources.listAllSourceSnapshots();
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

  const backupNodePools: BackupNodePoolRecord[] = poolRows.map((row) => ({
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

  const backupProfiles: BackupProfileRecord[] = await Promise.all(
    profileRows.map(async (row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      templateId: row.templateId,
      poolId: row.poolId ?? null,
      sourceIds: parseJsonArray<string>(row.sourceIdsJson),
      includeAllManualNodes: row.includeAllManualNodes === 1,
      manualNodeIds: parseJsonArray<string>(row.manualNodeIdsJson),
      token: await decryptAesGcm(row.tokenEnc, deps.appSecret),
      defaultTarget: row.defaultTarget as ProfileTarget,
      defaultPlatform: row.defaultPlatform as PlatformRole,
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
    nodePools: backupNodePools,
    templates: backupTemplates,
    profiles: backupProfiles,
    settings: backupSettings,
  };

  return encryptBackupEnvelope(payload, options.passphrase);
}
