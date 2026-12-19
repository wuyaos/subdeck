import type { AppBatchItem, SourceRow } from '@subdeck/db';
import { parseSubscriptionName } from '@subdeck/engine';
import { decryptAesGcm, encryptAesGcm, generateUuid, sha256Hex } from '@subdeck/shared/crypto';
import type {
  CreateSourceRequest,
  ProbeExistingSourceRequest,
  ProbeSourceResponse,
  ProxyNode,
  UpdateSourceRequest,
} from '@subdeck/shared/models';
import { ApiError } from '../../middleware/error';
import type { AppDeps } from '../../types';
import { parseJsonArray, redactProxyNode } from '../../utils/http';
import { createAuditLogStatement } from '../audit';
import { resolveStore } from '../store';
import { toSourceDetail, toSourceSummary } from './source-dto';
import { syncSource } from './sync.service';
import { probeSubscriptionSource } from './upstream';

export async function listSources(
  deps: AppDeps,
): Promise<{ items: ReturnType<typeof toSourceSummary>[] }> {
  const store = resolveStore(deps);
  const rows = await store.sources.listSources();
  return { items: rows.map(toSourceSummary) };
}

export async function createSource(
  deps: AppDeps,
  rawBody: unknown,
  body: CreateSourceRequest,
): Promise<ReturnType<typeof toSourceDetail>> {
  const store = resolveStore(deps);
  const hasExplicitSyncInterval = Boolean(
    rawBody &&
      typeof rawBody === 'object' &&
      'syncIntervalMin' in rawBody &&
      rawBody.syncIntervalMin !== undefined,
  );

  if (body.kind === 'subscription' && !body.url) {
    throw new ApiError(400, 'Subscription source requires a URL.', 'URL_REQUIRED');
  }

  let resolvedName = body.name.trim();
  let syncIntervalMin = body.syncIntervalMin;

  if (!resolvedName && body.kind === 'manual_collection') {
    throw new ApiError(400, 'Manual collection requires a name.', 'NAME_REQUIRED');
  }

  if (!resolvedName && body.kind === 'subscription' && body.url) {
    try {
      const probed = await probeSubscriptionSource(
        deps,
        {
          url: body.url,
          customUserAgent: body.customUserAgent ?? null,
          useUpstreamProxy: body.useUpstreamProxy,
          upstreamProxyOverride: body.upstreamProxyOverride ?? null,
        },
        10_000,
      );
      resolvedName = probed.name;
      if (!hasExplicitSyncInterval && probed.updateIntervalHours) {
        syncIntervalMin = Math.min(43200, Math.max(5, probed.updateIntervalHours * 60));
      }
    } catch {
      resolvedName = parseSubscriptionName({}, body.url).name || '新订阅';
    }
  }

  const now = Date.now();
  const id = generateUuid();
  const urlEnc = body.url ? await encryptAesGcm(body.url, deps.appSecret) : null;
  const urlHash = body.url ? await sha256Hex(body.url) : null;
  const upstreamProxyOverrideEnc = body.upstreamProxyOverride
    ? await encryptAesGcm(body.upstreamProxyOverride, deps.appSecret)
    : null;

  await deps.dbRuntime.runBatch([
    store.sources.insertSource({
      id,
      name: resolvedName,
      kind: body.kind,
      urlEnc,
      urlHash,
      customUserAgent: body.customUserAgent ?? null,
      useUpstreamProxy: body.useUpstreamProxy ? 1 : 0,
      upstreamProxyOverrideEnc,
      enabled: body.enabled ? 1 : 0,
      sortOrder: body.sortOrder,
      prefixTag: body.prefixTag ?? null,
      syncIntervalMin,
      lastStatus: 'never',
      nodeCount: 0,
      createdAt: now,
      updatedAt: now,
    }),
    createAuditLogStatement(deps.dbRuntime, {
      category: 'source',
      action: 'create',
      targetId: id,
      level: 'info',
      detail: { name: resolvedName, kind: body.kind },
      createdAt: now,
    }),
  ]);

  if (body.kind === 'subscription' && body.enabled) {
    await syncSource(deps, id, { timeoutMs: 12_000 });
  }

  const created = await store.sources.getSourceById(id);
  if (!created) {
    throw new ApiError(500, 'Failed to read created source.');
  }
  return toSourceDetail(deps, created);
}

export async function probeExistingSource(
  deps: AppDeps,
  id: string,
  draft: ProbeExistingSourceRequest,
): Promise<ProbeSourceResponse> {
  const store = resolveStore(deps);
  const existing = await store.sources.getSourceById(id);
  if (!existing) {
    throw new ApiError(404, 'Source not found', 'NOT_FOUND');
  }
  const url =
    draft.url?.trim() ||
    (existing.urlEnc ? await decryptAesGcm(existing.urlEnc, deps.appSecret) : '');
  if (!url) {
    throw new ApiError(400, 'Subscription source has no URL configured.', 'URL_REQUIRED');
  }
  const upstreamProxyOverride =
    draft.upstreamProxyOverride !== undefined
      ? draft.upstreamProxyOverride
      : existing.upstreamProxyOverrideEnc
        ? await decryptAesGcm(existing.upstreamProxyOverrideEnc, deps.appSecret)
        : null;

  return probeSubscriptionSource(deps, {
    url,
    customUserAgent:
      draft.customUserAgent !== undefined ? draft.customUserAgent : existing.customUserAgent,
    useUpstreamProxy:
      draft.useUpstreamProxy !== undefined
        ? draft.useUpstreamProxy
        : existing.useUpstreamProxy === 1,
    upstreamProxyOverride,
  });
}

export async function getSource(
  deps: AppDeps,
  id: string,
): Promise<ReturnType<typeof toSourceDetail>> {
  const store = resolveStore(deps);
  const row = await store.sources.getSourceById(id);
  if (!row) {
    throw new ApiError(404, 'Source not found', 'NOT_FOUND');
  }
  return toSourceDetail(deps, row);
}

export async function updateSource(
  deps: AppDeps,
  id: string,
  body: UpdateSourceRequest,
): Promise<ReturnType<typeof toSourceDetail>> {
  const store = resolveStore(deps);
  const existing = await store.sources.getSourceById(id);
  if (!existing) {
    throw new ApiError(404, 'Source not found', 'NOT_FOUND');
  }

  const now = Date.now();

  let urlEnc = existing.urlEnc;
  let urlHash = existing.urlHash;
  if (body.url !== undefined) {
    urlEnc = body.url ? await encryptAesGcm(body.url, deps.appSecret) : null;
    urlHash = body.url ? await sha256Hex(body.url) : null;
  }

  let upstreamProxyOverrideEnc = existing.upstreamProxyOverrideEnc;
  if (body.upstreamProxyOverride !== undefined) {
    upstreamProxyOverrideEnc = body.upstreamProxyOverride
      ? await encryptAesGcm(body.upstreamProxyOverride, deps.appSecret)
      : null;
  }

  const shouldClearEtag = body.url !== undefined || body.customUserAgent !== undefined;

  await store.sources.updateSource(id, {
    name: body.name ?? existing.name,
    kind: body.kind ?? existing.kind,
    urlEnc,
    urlHash,
    ...(shouldClearEtag ? { etag: null } : {}),
    customUserAgent:
      body.customUserAgent !== undefined ? body.customUserAgent : existing.customUserAgent,
    useUpstreamProxy:
      body.useUpstreamProxy !== undefined
        ? body.useUpstreamProxy
          ? 1
          : 0
        : existing.useUpstreamProxy,
    upstreamProxyOverrideEnc,
    enabled: body.enabled !== undefined ? (body.enabled ? 1 : 0) : existing.enabled,
    sortOrder: body.sortOrder ?? existing.sortOrder,
    prefixTag: body.prefixTag !== undefined ? body.prefixTag : existing.prefixTag,
    syncIntervalMin: body.syncIntervalMin ?? existing.syncIntervalMin,
    updatedAt: now,
  });

  await createAuditLogStatement(deps.dbRuntime, {
    category: 'source',
    action: 'update',
    targetId: id,
    level: 'info',
    createdAt: now,
  });

  const updated = await store.sources.getSourceById(id);
  if (!updated) {
    throw new ApiError(404, 'Source not found', 'NOT_FOUND');
  }
  return toSourceDetail(deps, updated);
}

export async function deleteSource(deps: AppDeps, id: string): Promise<{ ok: true }> {
  const store = resolveStore(deps);
  const existing = await store.sources.getSourceById(id);
  if (!existing) {
    throw new ApiError(404, 'Source not found', 'NOT_FOUND');
  }

  const now = Date.now();
  const allProfiles = await store.profiles.listAllProfiles();
  const soleSourceProfiles = allProfiles.filter((profile) => {
    if (profile.poolId) return false;
    const sourceIds = parseJsonArray<string>(profile.sourceIdsJson);
    return sourceIds.length === 1 && sourceIds[0] === id;
  });
  if (soleSourceProfiles.length > 0) {
    throw new ApiError(
      409,
      `请先在多端输出中调整以下终端的订阅源绑定：${soleSourceProfiles.map((p) => p.name).join('、')}`,
      'SOURCE_IN_USE',
    );
  }
  const statements: AppBatchItem[] = [];

  for (const profile of allProfiles) {
    const sourceIds = parseJsonArray<string>(profile.sourceIdsJson);
    if (sourceIds.includes(id)) {
      const filtered = sourceIds.filter((sid) => sid !== id);
      statements.push(
        store.profiles.updateProfile(profile.id, {
          sourceIdsJson: JSON.stringify(filtered),
          updatedAt: now,
        }),
      );
    }
  }

  statements.push(
    store.sources.deleteSource(id),
    createAuditLogStatement(deps.dbRuntime, {
      category: 'source',
      action: 'delete',
      targetId: id,
      level: 'info',
      detail: { name: existing.name },
      createdAt: now,
    }),
  );

  await deps.dbRuntime.runBatch(statements);
  return { ok: true };
}

export interface SourceNodesPayload {
  items: ProxyNode[];
  warnings: string[];
  fetchedAt: number | null;
}

export async function getSourceNodes(deps: AppDeps, id: string): Promise<SourceNodesPayload> {
  const store = resolveStore(deps);
  const existing: SourceRow | undefined = await store.sources.getSourceById(id);
  if (!existing) {
    throw new ApiError(404, 'Source not found', 'NOT_FOUND');
  }

  const snap = await store.sources.getLatestSourceSnapshot(id);
  if (!snap) {
    return { items: [], warnings: [], fetchedAt: null };
  }

  const decrypted = await decryptAesGcm(snap.payloadEnc, deps.appSecret);
  const nodes = JSON.parse(decrypted) as ProxyNode[];
  return {
    items: nodes.map(redactProxyNode),
    warnings: parseJsonArray<string>(snap.parseWarningsJson),
    fetchedAt: snap.fetchedAt,
  };
}
