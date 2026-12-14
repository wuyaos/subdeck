import type { SourceRow } from '@subdeck/db';
import { decryptAesGcm } from '@subdeck/shared/crypto';
import type {
  RawFormat,
  SnapshotMetaDto,
  SourceDetailDto,
  SourceKind,
  SourceStatus,
  SourceSummaryDto,
} from '@subdeck/shared/models';
import type { AppDeps } from '../../types';
import { parseJsonArray } from '../../utils/http';
import { resolveStore } from '../store';

export function toSourceSummary(row: SourceRow): SourceSummaryDto {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as SourceKind,
    hasUrl: Boolean(row.urlEnc),
    customUserAgent: row.customUserAgent,
    useUpstreamProxy: row.useUpstreamProxy === 1,
    hasUpstreamProxyOverride: Boolean(row.upstreamProxyOverrideEnc),
    enabled: row.enabled === 1,
    sortOrder: row.sortOrder,
    prefixTag: row.prefixTag,
    syncIntervalMin: row.syncIntervalMin,
    lastSyncAt: row.lastSyncAt,
    lastSuccessAt: row.lastSuccessAt,
    lastStatus: row.lastStatus as SourceStatus,
    lastError: row.lastError,
    lastHttpStatus: row.lastHttpStatus,
    userinfo: {
      upload: row.userinfoUpload,
      download: row.userinfoDownload,
      total: row.userinfoTotal,
      expire: row.userinfoExpire,
    },
    nodeCount: row.nodeCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function toSourceDetail(deps: AppDeps, row: SourceRow): Promise<SourceDetailDto> {
  const store = resolveStore(deps);
  const snapRows = await store.sources.listRecentSourceSnapshots(row.id, 10);

  const snapshots: SnapshotMetaDto[] = snapRows.map((snap) => ({
    id: snap.id,
    sourceId: snap.sourceId,
    isCurrent: snap.isCurrent === 1,
    rawFormat: snap.rawFormat as RawFormat,
    contentHash: snap.contentHash,
    nodeCount: snap.nodeCount,
    parseWarnings: parseJsonArray<string>(snap.parseWarningsJson),
    fetchedAt: snap.fetchedAt,
  }));

  return {
    ...toSourceSummary(row),
    url: row.urlEnc ? await decryptAesGcm(row.urlEnc, deps.appSecret) : null,
    upstreamProxyOverride: row.upstreamProxyOverrideEnc
      ? await decryptAesGcm(row.upstreamProxyOverrideEnc, deps.appSecret)
      : null,
    snapshots,
  };
}
