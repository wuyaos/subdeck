import { sourceSnapshots, sources, type AppBatchItem } from '@subdeck/db';
import {
  parseSubscription,
  parseSubscriptionName,
  parseUpdateIntervalHeader,
  parseUserinfoHeader,
} from '@subdeck/engine';
import { encryptAesGcm, generateUuid, sha256Hex, decryptAesGcm } from '@subdeck/shared/crypto';
import type {
  ProbeSourceRequest,
  ProbeSourceResponse,
  SourceSyncResult,
  SubscriptionUserinfo,
} from '@subdeck/shared/models';
import { and, eq, inArray } from 'drizzle-orm';
import type { AppDeps } from '../types';
import { createAuditLogStatement } from './audit';
import { loadSystemSettings } from './settings';

export interface SyncSourceOptions {
  timeoutMs?: number;
}

interface UpstreamFetchParams {
  url: string;
  customUserAgent?: string | null;
  useUpstreamProxy: boolean;
  upstreamProxyOverride?: string | null;
  etag?: string | null;
  timeoutMs?: number;
}

async function fetchUpstreamSubscription(
  deps: AppDeps,
  params: UpstreamFetchParams,
): Promise<{ response: Response; extraWarnings: string[] }> {
  const sysSettings = await loadSystemSettings(deps.dbRuntime, deps.appSecret);
  const userAgent = params.customUserAgent || sysSettings.dto.defaultFetchUserAgent;
  const extraWarnings: string[] = [];

  let proxyUrl: string | null = null;
  if (params.useUpstreamProxy) {
    if (params.upstreamProxyOverride) {
      proxyUrl = params.upstreamProxyOverride;
    } else if (sysSettings.dto.upstreamProxyEnabled && sysSettings.upstreamProxyUrl) {
      proxyUrl = sysSettings.upstreamProxyUrl;
    }
  }

  let fetchImpl: typeof fetch = deps.fetchFn ?? fetch;
  if (proxyUrl) {
    if (deps.createProxyFetch) {
      fetchImpl = deps.createProxyFetch(proxyUrl);
    } else if (/^socks/i.test(proxyUrl)) {
      throw new Error(
        'SOCKS5 upstream proxy is not supported in this runtime; configure an HTTP relay or run on Node.js.',
      );
    } else {
      extraWarnings.push(
        'Upstream HTTP proxy configured but runtime has no ProxyAgent; falling back to direct fetch.',
      );
    }
  }

  const headers: Record<string, string> = {
    'User-Agent': userAgent,
    Accept: '*/*',
  };
  if (params.etag) {
    headers['If-None-Match'] = params.etag;
  }

  const response = await fetchImpl(params.url, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(params.timeoutMs ?? 15_000),
  });

  return { response, extraWarnings };
}

export async function probeSubscriptionSource(
  deps: AppDeps,
  req: ProbeSourceRequest,
  timeoutMs = 12_000,
): Promise<ProbeSourceResponse> {
  const { response, extraWarnings } = await fetchUpstreamSubscription(deps, {
    url: req.url,
    customUserAgent: req.customUserAgent,
    useUpstreamProxy: req.useUpstreamProxy,
    upstreamProxyOverride: req.upstreamProxyOverride,
    timeoutMs,
  });

  if (!response.ok) {
    throw new Error(`Upstream HTTP ${response.status} ${response.statusText}`.trim());
  }

  const rawText = await response.text();
  const resolved = parseSubscriptionName(response.headers, req.url);
  const updateIntervalHours = parseUpdateIntervalHeader(
    response.headers.get('profile-update-interval'),
  );
  const userinfo = parseUserinfoHeader(response.headers.get('subscription-userinfo'));
  const parsed = parseSubscription(rawText);

  let fallbackName = '新订阅';
  try {
    fallbackName = new URL(req.url).hostname || fallbackName;
  } catch {
    // ignore
  }

  return {
    name: resolved.name || fallbackName,
    nameSource: resolved.source ?? 'hostname',
    updateIntervalHours,
    userinfo,
    nodeCount: parsed.nodes.length,
    format: parsed.format,
    httpStatus: response.status,
    warnings: [...extraWarnings, ...parsed.warnings],
  };
}

export async function syncSource(
  deps: AppDeps,
  sourceId: string,
  options: SyncSourceOptions = {},
): Promise<SourceSyncResult> {
  const now = Date.now();
  const source = await deps.dbRuntime.db
    .select()
    .from(sources)
    .where(eq(sources.id, sourceId))
    .get();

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

  const currentSnapshot = await deps.dbRuntime.db
    .select()
    .from(sourceSnapshots)
    .where(and(eq(sourceSnapshots.sourceId, source.id), eq(sourceSnapshots.isCurrent, 1)))
    .get();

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
      etag: currentSnapshot && source.etag ? source.etag : null,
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
        deps.dbRuntime.db
          .update(sources)
          .set({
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
          })
          .where(eq(sources.id, source.id)),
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

    const warnings = [...extraWarnings, ...parsed.warnings];
    const unchanged = Boolean(currentSnapshot && currentSnapshot.contentHash === contentHash);

    const batch: AppBatchItem[] = [];

    if (!unchanged) {
      const payloadEnc = await encryptAesGcm(JSON.stringify(parsed.nodes), deps.appSecret);
      if (currentSnapshot) {
        batch.push(
          deps.dbRuntime.db
            .update(sourceSnapshots)
            .set({ isCurrent: 0 })
            .where(and(eq(sourceSnapshots.sourceId, source.id), eq(sourceSnapshots.isCurrent, 1))),
        );
      }
      batch.push(
        deps.dbRuntime.db.insert(sourceSnapshots).values({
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
      deps.dbRuntime.db
        .update(sources)
        .set({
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
        })
        .where(eq(sources.id, source.id)),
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
      deps.dbRuntime.db
        .update(sources)
        .set({
          lastSyncAt: now,
          lastStatus: nextStatus,
          lastError: message,
          lastHttpStatus: httpStatus,
          updatedAt: now,
        })
        .where(eq(sources.id, source.id)),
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
  return results;
}

export async function syncAllEnabledSources(deps: AppDeps): Promise<SourceSyncResult[]> {
  const rows = await deps.dbRuntime.db
    .select({ id: sources.id })
    .from(sources)
    .where(and(eq(sources.enabled, 1), eq(sources.kind, 'subscription')));

  return syncSourcesWithConcurrency(
    deps,
    rows.map((r) => r.id),
    3,
  );
}

export async function getSourcesByIds(deps: AppDeps, ids: readonly string[]) {
  if (ids.length === 0) return [];
  return deps.dbRuntime.db.select().from(sources).where(inArray(sources.id, [...ids]));
}
