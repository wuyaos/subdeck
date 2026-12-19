import type { AppBatchItem, DbRuntime, SourceRow } from '@subdeck/db';
import { parseSubscription, parseSubscriptionName, parseUserinfoHeader } from '@subdeck/engine';
import { EXCLUDE_REMARKS } from '@subdeck/shared';
import { decryptAesGcm, encryptAesGcm, generateUuid, sha256Hex } from '@subdeck/shared/crypto';
import type { SourceSyncResult, SubscriptionUserinfo } from '@subdeck/shared/models';
import { ApiError } from '../../middleware/error';
import type { AppDeps } from '../../types';
import { scheduleAlertEvaluation } from '../alerts/dispatch';
import { createAuditLogStatement } from '../audit';
import { resolveStore } from '../store';
import { fetchUpstreamSubscription } from './upstream';

export interface SyncSourceOptions {
  timeoutMs?: number;
  force?: boolean;
}

const inFlightSyncsByRuntime = new WeakMap<DbRuntime, Map<string, Promise<SourceSyncResult>>>();

export function syncSource(
  deps: AppDeps,
  sourceId: string,
  options: SyncSourceOptions = {},
): Promise<SourceSyncResult> {
  let bySource = inFlightSyncsByRuntime.get(deps.dbRuntime);
  if (!bySource) {
    bySource = new Map();
    inFlightSyncsByRuntime.set(deps.dbRuntime, bySource);
  }
  const existing = bySource.get(sourceId);
  if (existing) {
    return existing;
  }
  const promise = syncSourceImpl(deps, sourceId, options).finally(() => {
    bySource?.delete(sourceId);
  });
  bySource.set(sourceId, promise);
  return promise;
}

async function syncSourceImpl(
  deps: AppDeps,
  sourceId: string,
  options: SyncSourceOptions = {},
): Promise<SourceSyncResult> {
  const now = Date.now();
  const store = resolveStore(deps);
  const source: SourceRow | undefined = await store.sources.getSourceById(sourceId);

  if (!source) {
    throw new Error(`Source not found: ${sourceId}`);
  }

  if (source.kind === 'manual_collection') {
    return {
      sourceId: source.id,
      status: 'ok',
      changed: false,
      nodeCount: source.nodeCount,
      httpStatus: null,
      error: null,
      warnings: [],
      resolvedName: null,
      syncedAt: now,
    };
  }

  const currentSnapshot = await store.sources.getCurrentSourceSnapshot(source.id);

  let httpStatus: number | null = null;
  let extraWarnings: string[] = [];

  try {
    if (!source.urlEnc) {
      throw new Error('Subscription source has no URL configured.');
    }

    const url = await decryptAesGcm(source.urlEnc, deps.appSecret);
    const upstreamProxyOverride = source.upstreamProxyOverrideEnc
      ? await decryptAesGcm(source.upstreamProxyOverrideEnc, deps.appSecret)
      : null;

    const fetched = await fetchUpstreamSubscription(deps, {
      url,
      customUserAgent: source.customUserAgent,
      useUpstreamProxy: source.useUpstreamProxy === 1,
      upstreamProxyOverride,
      etag: !options.force && currentSnapshot && source.etag ? source.etag : null,
      timeoutMs: options.timeoutMs ?? 15_000,
    });
    const response = fetched.response;
    extraWarnings = fetched.extraWarnings;
    httpStatus = response.status;

    const rawUserinfo = response.headers.get('subscription-userinfo');
    const parsedUserinfo: SubscriptionUserinfo | null = rawUserinfo
      ? parseUserinfoHeader(rawUserinfo)
      : null;
    const nextEtag = response.headers.get('etag') ?? source.etag;
    const resolved = parseSubscriptionName(response.headers, url);
    let effectiveName = source.name;
    try {
      const host = new URL(url).hostname;
      if (
        source.name === host &&
        resolved.name &&
        (resolved.source === 'profile-title' || resolved.source === 'content-disposition')
      ) {
        effectiveName = resolved.name;
      }
    } catch {
      // ignore
    }

    if (response.status === 304 && currentSnapshot) {
      await deps.dbRuntime.runBatch([
        store.sources.updateSource(source.id, {
          name: effectiveName,
          lastSyncAt: now,
          lastSuccessAt: now,
          lastStatus: 'ok',
          lastError: null,
          lastHttpStatus: 304,
          etag: nextEtag,
          ...(parsedUserinfo
            ? {
                userinfoUpload: parsedUserinfo.upload,
                userinfoDownload: parsedUserinfo.download,
                userinfoTotal: parsedUserinfo.total,
                userinfoExpire: parsedUserinfo.expire,
              }
            : {}),
          updatedAt: now,
        }),
      ]);

      return {
        sourceId: source.id,
        status: 'ok',
        changed: false,
        nodeCount: currentSnapshot.nodeCount,
        httpStatus: 304,
        error: null,
        warnings: extraWarnings,
        resolvedName: resolved.name,
        syncedAt: now,
      };
    }

    if (!response.ok) {
      throw new Error(`Upstream HTTP ${response.status} ${response.statusText}`.trim());
    }

    const rawText = await response.text();
    const contentHash = await sha256Hex(rawText);
    const parsed = parseSubscription(rawText, {
      sourceId: source.id,
      sourceName: effectiveName,
      prefixTag: source.prefixTag ?? undefined,
    });

    // Guard against silent overwrite when upstream returns HTTP 200 with an HTML challenge,
    // empty body, error JSON, or maintenance-only info placeholders.
    if (parsed.nodes.length === 0) {
      throw new Error(
        `Upstream returned 0 valid nodes (format: ${parsed.format})${currentSnapshot ? `; preserved previous snapshot (${currentSnapshot.nodeCount} nodes)` : ''}`,
      );
    }
    if (currentSnapshot && currentSnapshot.nodeCount >= 3) {
      const infoRemarkRe = new RegExp(EXCLUDE_REMARKS.pattern, EXCLUDE_REMARKS.flags);
      const nonInfoCount = parsed.nodes.filter((n) => !infoRemarkRe.test(n.name)).length;
      if (nonInfoCount === 0) {
        throw new Error(
          `Upstream returned only ${parsed.nodes.length} info/placeholder node(s) with 0 usable proxies; preserved previous snapshot (${currentSnapshot.nodeCount} nodes)`,
        );
      }
    }

    const warnings = [...extraWarnings, ...parsed.warnings];
    const unchanged = Boolean(currentSnapshot && currentSnapshot.contentHash === contentHash);

    const batch: AppBatchItem[] = [];

    if (!unchanged) {
      const payloadEnc = await encryptAesGcm(JSON.stringify(parsed.nodes), deps.appSecret);
      if (currentSnapshot) {
        batch.push(store.sources.clearCurrentSourceSnapshot(source.id));
      }
      batch.push(
        store.sources.insertSourceSnapshot({
          id: generateUuid(),
          sourceId: source.id,
          isCurrent: 1,
          rawFormat: parsed.format,
          payloadEnc,
          contentHash,
          nodeCount: parsed.nodes.length,
          parseWarningsJson: JSON.stringify(warnings),
          fetchedAt: now,
        }),
      );
    }

    batch.push(
      store.sources.updateSource(source.id, {
        name: effectiveName,
        lastSyncAt: now,
        lastSuccessAt: now,
        lastStatus: 'ok',
        lastError: null,
        lastHttpStatus: httpStatus,
        etag: nextEtag,
        userinfoUpload: parsedUserinfo ? parsedUserinfo.upload : source.userinfoUpload,
        userinfoDownload: parsedUserinfo ? parsedUserinfo.download : source.userinfoDownload,
        userinfoTotal: parsedUserinfo ? parsedUserinfo.total : source.userinfoTotal,
        userinfoExpire: parsedUserinfo ? parsedUserinfo.expire : source.userinfoExpire,
        nodeCount: parsed.nodes.length,
        updatedAt: now,
      }),
      createAuditLogStatement(deps.dbRuntime, {
        category: 'source',
        action: 'sync',
        targetId: source.id,
        level: 'info',
        detail: {
          changed: !unchanged,
          nodeCount: parsed.nodes.length,
          httpStatus,
          format: parsed.format,
        },
        createdAt: now,
      }),
    );

    await deps.dbRuntime.runBatch(batch);

    return {
      sourceId: source.id,
      status: 'ok',
      changed: !unchanged,
      nodeCount: parsed.nodes.length,
      httpStatus,
      error: null,
      warnings,
      resolvedName: resolved.name,
      syncedAt: now,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown sync error';
    const nextStatus = currentSnapshot ? 'fallback' : 'error';

    await deps.dbRuntime.runBatch([
      store.sources.updateSource(source.id, {
        lastSyncAt: now,
        lastStatus: nextStatus,
        lastError: message,
        lastHttpStatus: httpStatus,
        updatedAt: now,
      }),
      createAuditLogStatement(deps.dbRuntime, {
        category: 'source',
        action: 'sync_failed',
        targetId: source.id,
        level: nextStatus === 'fallback' ? 'warn' : 'error',
        detail: {
          error: message,
          httpStatus,
          fallbackUsed: Boolean(currentSnapshot),
        },
        createdAt: now,
      }),
    ]);

    return {
      sourceId: source.id,
      status: nextStatus,
      changed: false,
      nodeCount: currentSnapshot?.nodeCount ?? 0,
      httpStatus,
      error: message,
      warnings: extraWarnings,
      resolvedName: null,
      syncedAt: now,
    };
  }
}

/** POST /api/sources/:id/sync — 404 before syncing when the source does not exist. */
export async function syncSourceById(deps: AppDeps, id: string): Promise<SourceSyncResult> {
  const store = resolveStore(deps);
  const existing = await store.sources.getSourceById(id);
  if (!existing) {
    throw new ApiError(404, 'Source not found', 'NOT_FOUND');
  }
  const result = await syncSource(deps, id, { force: true });
  // 同步完成后评估到期/流量告警；后台执行，不影响响应。
  scheduleAlertEvaluation(deps, 'subscription_sync');
  return result;
}

export async function syncSourcesWithConcurrency(
  deps: AppDeps,
  sourceIds: readonly string[],
  concurrency = 3,
  options: SyncSourceOptions = {},
): Promise<SourceSyncResult[]> {
  if (sourceIds.length === 0) return [];
  const results: SourceSyncResult[] = new Array(sourceIds.length);
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < sourceIds.length) {
      const idx = cursor++;
      const id = sourceIds[idx];
      if (!id) continue;
      results[idx] = await syncSource(deps, id, options);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, sourceIds.length) }, () => worker());
  await Promise.all(workers);
  // 批量同步完成后评估告警（syncAllEnabledSources 亦经此路径）；后台执行。
  scheduleAlertEvaluation(deps, 'subscription_sync');
  return results;
}

export async function syncAllEnabledSources(deps: AppDeps): Promise<SourceSyncResult[]> {
  const store = resolveStore(deps);
  const rows = await store.sources.listEnabledSubscriptionSourceIds();

  return syncSourcesWithConcurrency(
    deps,
    rows.map((r) => r.id),
    3,
  );
}
