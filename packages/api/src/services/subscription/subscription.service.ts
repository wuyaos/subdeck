import { resolveEffectiveTemplateIrJson } from '@subdeck/db';
import {
  compileTemplate,
  detectTargetFromUserAgent,
  normalizeTargetAlias,
  resolveEffectivePlatform,
} from '@subdeck/engine';
import type { InPlaceCleaningConfig, PlatformRole } from '@subdeck/shared';
import { sha256Hex } from '@subdeck/shared/crypto';
import { TemplateIRv1Schema } from '@subdeck/shared/ir';
import {
  MultiPortPackIdSchema,
  type QueryOverrides,
  type TargetFormat,
} from '@subdeck/shared/models';
import type { Context } from 'hono';
import { ApiError } from '../../middleware/error';
import type { AppDeps, AppHonoEnv } from '../../types';
import {
  getPublicBaseUrl,
  parseJsonArray,
  parseJsonObject,
  scheduleBackground,
} from '../../utils/http';
import { writeAuditLog } from '../audit';
import {
  aggregateSubscriptionUserinfo,
  computeUpdateIntervalHours,
  gatherNodesForCompile,
} from '../compile';
import { loadNodeHealthMap } from '../probes/store';
import { loadSystemSettings } from '../settings';
import { syncSourcesWithConcurrency } from '../sources/sync.service';
import { resolveStore } from '../store';
import {
  matchesIfNoneMatch,
  parseBoolQuery,
  parseIntQuery,
  parseMirrorQuery,
  parsePlatformQuery,
  toBase64Utf8Web,
} from './params';
import { resolveProfilePlatform } from './profile-platform';

const PULL_LOG_THROTTLE_MS = 10 * 60 * 1000;
const PULL_LOG_CACHE_MAX = 4096;
/** Tracks last written `pull` audit log timestamp per `profileId\0ua` so frequent polling never starves logs. */
const lastPullLogAtByKey = new Map<string, number>();

function recordPullLogTimestamp(key: string, ts: number): void {
  if (lastPullLogAtByKey.size >= PULL_LOG_CACHE_MAX) {
    const oldest = lastPullLogAtByKey.keys().next().value;
    if (oldest !== undefined) lastPullLogAtByKey.delete(oldest);
  }
  lastPullLogAtByKey.set(key, ts);
}

/** Reset in-memory pull log throttle cache (for deterministic tests). */
export function resetPullLogThrottleCache(): void {
  lastPullLogAtByKey.clear();
}

/** GET/HEAD /sub/:token — full subscription delivery pipeline. */
export async function handleSubRequest(c: Context<AppHonoEnv>, deps: AppDeps): Promise<Response> {
  const store = resolveStore(deps);
  const token = c.req.param('token');
  if (!token) {
    return c.text('Not Found', 404);
  }

  const tokenHash = await sha256Hex(token);
  const profile = await store.profiles.getProfileByTokenHash(tokenHash);

  if (profile?.enabled !== 1) {
    return c.text('Not Found', 404);
  }

  const template = await store.templates.getTemplateById(profile.templateId);

  if (!template) {
    throw new ApiError(500, 'Profile template not found', 'TEMPLATE_MISSING');
  }

  const ir = TemplateIRv1Schema.parse(JSON.parse(resolveEffectiveTemplateIrJson(template)));
  const ua = c.req.header('user-agent') ?? '';

  const rawTargetParam = c.req.query('target');
  let target: TargetFormat;
  if (rawTargetParam && rawTargetParam.trim().toLowerCase() !== 'auto') {
    const normalized = normalizeTargetAlias(rawTargetParam);
    if (!normalized) {
      throw new ApiError(400, `Unsupported target format: ${rawTargetParam}`, 'INVALID_TARGET');
    }
    target = normalized;
  } else if (profile.defaultTarget !== 'auto') {
    target = profile.defaultTarget as TargetFormat;
  } else {
    target = detectTargetFromUserAgent(ua);
  }

  const baseOverrides = parseJsonObject<QueryOverrides>(profile.queryOverridesJson, {});
  const ipv6Param = parseBoolQuery(c.req.query('ipv6'));
  const blockQuicParam = parseBoolQuery(c.req.query('block_quic'));
  const thresholdParam = parseIntQuery(c.req.query('threshold'));
  const groupEmojiParam = parseBoolQuery(c.req.query('groupemoji'));
  const fullParam = parseBoolQuery(c.req.query('full'));
  const mirrorParam = parseMirrorQuery(c.req.query('mirror'));
  const platformParam = parsePlatformQuery(c.req.query('platform'));
  const rawMultiPortPack = c.req.query('multi_port_pack')?.trim().toLowerCase();
  const parsedMultiPortPack = rawMultiPortPack
    ? MultiPortPackIdSchema.safeParse(rawMultiPortPack)
    : undefined;
  const multiPortPackParam = parsedMultiPortPack?.success ? parsedMultiPortPack.data : undefined;
  const requestedPlatform = resolveProfilePlatform({
    queryParam: platformParam,
    profileDefault: profile.defaultPlatform as PlatformRole | undefined,
    overridePlatform: baseOverrides.platform,
  });
  const effectivePlatform = resolveEffectivePlatform(requestedPlatform, ua);

  const mergedOverrides: QueryOverrides = {
    ...baseOverrides,
    ...(ipv6Param !== undefined ? { ipv6: ipv6Param } : {}),
    ...(blockQuicParam !== undefined ? { blockQuic: blockQuicParam } : {}),
    ...(thresholdParam !== undefined ? { threshold: thresholdParam } : {}),
    ...(groupEmojiParam !== undefined ? { groupEmoji: groupEmojiParam } : {}),
    ...(fullParam !== undefined ? { full: fullParam } : {}),
    ...(mirrorParam !== undefined ? { ruleMirror: mirrorParam } : {}),
    platform: effectivePlatform,
    ...(multiPortPackParam !== undefined ? { multiPortPack: multiPortPackParam } : {}),
  };

  const isDownload = parseBoolQuery(c.req.query('download')) === true;
  const pool = profile.poolId ? await store.pools.getNodePoolById(profile.poolId) : undefined;
  if (profile.poolId && !pool)
    throw new ApiError(409, '绑定的节点池已不存在，请重新绑定', 'POOL_NOT_FOUND');
  const cleaningMeta = await store.settings.getCleaningConfigWithMeta();
  const cleaningConfig: InPlaceCleaningConfig = cleaningMeta.config;
  const cleaningConfigUpdatedAt: number | null = cleaningMeta.updatedAt;
  const cleaningSource: 'global' = 'global';

  let sourceIds: string[];
  let includeAllManualNodes: boolean;
  let manualNodeIds: string[];

  if (pool) {
    const poolSourceIds = parseJsonArray<string>(pool.sourceIdsJson);
    sourceIds =
      poolSourceIds.length > 0
        ? poolSourceIds
        : (await store.sources.listEnabledSourceIds()).map((row) => row.id);
    includeAllManualNodes = pool.includeAllManualNodes === 1;
    manualNodeIds = parseJsonArray<string>(pool.manualNodeIdsJson);
  } else {
    const ownSourceIds = parseJsonArray<string>(profile.sourceIdsJson);
    // V3 unified global cleaning: when poolId is null ("all enabled sources"), gather all enabled
    // sources (or pinned ownSourceIds) and apply global cleaning_config consistently with /nodes.
    sourceIds =
      ownSourceIds.length > 0
        ? ownSourceIds
        : (await store.sources.listEnabledSourceIds()).map((row) => row.id);
    includeAllManualNodes = profile.includeAllManualNodes === 1;
    manualNodeIds = parseJsonArray<string>(profile.manualNodeIdsJson);
  }

  const now = Date.now();
  if (profile.autoSyncOnFetch === 1 && sourceIds.length > 0) {
    const boundSources = await store.sources.getEnabledSourcesByIds(sourceIds);

    const staleIds = boundSources
      .filter(
        (s) =>
          s.kind === 'subscription' &&
          (!s.lastSyncAt || now - s.lastSyncAt >= s.syncIntervalMin * 60_000),
      )
      .map((s) => s.id);

    if (staleIds.length > 0) {
      await syncSourcesWithConcurrency(deps, staleIds, 3, { timeoutMs: 8000 });
    }
  }

  const [gathered, systemSettings, nodeHealthMap] = await Promise.all([
    gatherNodesForCompile(deps, {
      sourceIds,
      includeAllManualNodes,
      manualNodeIds,
    }),
    loadSystemSettings(deps.dbRuntime, deps.appSecret),
    loadNodeHealthMap(deps.dbRuntime),
  ]);

  const effectiveRuleMirror = mergedOverrides.ruleMirror ?? systemSettings.dto.ruleMirror;
  const ruleMirrorProxyPrefix = systemSettings.dto.ruleMirrorProxyPrefix;
  let healthMaxCheckedAt = 0;
  for (const h of nodeHealthMap.values()) {
    if (h.checkedAt > healthMaxCheckedAt) healthMaxCheckedAt = h.checkedAt;
  }

  const poolFilter = pool
    ? {
        sourceIds: parseJsonArray<string>(pool.sourceIdsJson),
        includeAllManualNodes: pool.includeAllManualNodes === 1,
        manualNodeIds: parseJsonArray<string>(pool.manualNodeIdsJson),
        onlyQuality: pool.onlyQuality === 1,
        regions: parseJsonArray<string>(pool.regionsJson),
        excludeRegions: parseJsonArray<string>(pool.excludeRegionsJson),
      }
    : undefined;

  const publicBaseUrl = getPublicBaseUrl(c, deps);
  const etagSource = JSON.stringify({
    tplId: template.id,
    rev: template.revision,
    tplUpdated: template.updatedAt,
    profileName: profile.name,
    snaps: gathered.snapshotHashes,
    sourceLabels: gathered.sourceLabels,
    manualVersions: gathered.manualVersions,
    healthMax: healthMaxCheckedAt,
    healthSize: nodeHealthMap.size,
    target,
    overrides: mergedOverrides,
    publicBaseUrl,
    ruleMirror: effectiveRuleMirror,
    ruleMirrorProxyPrefix: effectiveRuleMirror === 'ghproxy' ? ruleMirrorProxyPrefix : null,
    cleaningSource,
    cleaningConfigUpdatedAt,
    poolId: pool?.id ?? null,
    poolUpdatedAt: pool?.updatedAt ?? null,
    poolFilter: poolFilter ?? null,
  });
  const etagHex = (await sha256Hex(etagSource)).slice(0, 32);
  const etagHeader = `"${etagHex}"`;

  const normalizedUa = ua ? ua.slice(0, 200) : null;
  const throttleKey = `${profile.id}\0${normalizedUa ?? ''}`;

  const recordTelemetry = async (status: 200 | 304) => {
    await store.profiles.updateProfile(profile.id, {
      accessCount: profile.accessCount + 1,
      lastAccessAt: now,
      lastAccessUa: normalizedUa,
    });

    // Non-starving 10-minute throttle per (profileId, UA): track the timestamp of the last
    // WRITTEN pull audit log (not lastAccessAt), with cold-isolate DB fallback for CF Workers.
    let lastLoggedAt = lastPullLogAtByKey.get(throttleKey);
    if (
      lastLoggedAt === undefined &&
      profile.lastAccessAt &&
      profile.lastAccessUa === normalizedUa &&
      now - profile.lastAccessAt < PULL_LOG_THROTTLE_MS
    ) {
      const latestPull = await store.audit.getLatestAuditLogByCategoryAndTarget('pull', profile.id);
      if (latestPull) {
        const detail = parseJsonObject<{ ua?: string | null }>(latestPull.detailJson, {});
        if ((detail.ua ?? null) === normalizedUa) {
          lastLoggedAt = latestPull.createdAt;
          recordPullLogTimestamp(throttleKey, latestPull.createdAt);
        }
      }
    }

    const shouldLogPull = lastLoggedAt === undefined || now - lastLoggedAt >= PULL_LOG_THROTTLE_MS;
    if (shouldLogPull) {
      recordPullLogTimestamp(throttleKey, now);
      await writeAuditLog(deps.dbRuntime, {
        category: 'pull',
        action: 'sub.pull',
        targetId: profile.id,
        level: 'info',
        detail: {
          profileName: profile.name,
          target,
          platform: effectivePlatform,
          ua: normalizedUa,
          status,
          cleaningSource,
        },
        createdAt: now,
      });
    }
  };

  if (matchesIfNoneMatch(c.req.header('if-none-match'), etagHex)) {
    scheduleBackground(c, deps, recordTelemetry(304));
    return new Response(null, {
      status: 304,
      headers: {
        ETag: etagHeader,
        'Cache-Control': 'private, no-cache',
      },
    });
  }

  const compiled = compileTemplate({
    ir,
    nodes: gathered.nodes,
    target,
    mode: 'distribute',
    queryOverrides: mergedOverrides,
    publicBaseUrl,
    ruleMirror: effectiveRuleMirror,
    ruleMirrorProxyPrefix,
    nodeHealthMap,
    ...(cleaningConfig ? { cleaningConfig } : {}),
    ...(poolFilter ? { poolFilter } : {}),
  });

  const allDiagnostics = [...gathered.diagnostics, ...compiled.diagnostics];
  const warningCount = allDiagnostics.filter((d) => d.severity !== 'info').length;
  const updateIntervalHours = computeUpdateIntervalHours(gathered.sourceRows);
  const userinfoHeader = aggregateSubscriptionUserinfo(gathered.sourceRows);

  const headers = new Headers();
  headers.set('Content-Type', compiled.contentType);
  headers.set(
    'Content-Disposition',
    `${isDownload ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(profile.name)}.${compiled.fileExtension}`,
  );
  headers.set('Profile-Title', `base64:${toBase64Utf8Web(profile.name)}`);
  headers.set('ETag', etagHeader);
  headers.set('Cache-Control', 'private, no-cache');
  headers.set('Profile-Update-Interval', String(updateIntervalHours));
  if (userinfoHeader) {
    headers.set('Subscription-Userinfo', userinfoHeader);
  }
  headers.set('X-SubDeck-Target', compiled.target);
  headers.set('X-SubDeck-Nodes', String(compiled.stats.survivingNodeCount));
  headers.set('X-SubDeck-Warnings', String(warningCount));

  scheduleBackground(c, deps, recordTelemetry(200));

  return new Response(c.req.method === 'HEAD' ? null : compiled.content, {
    status: 200,
    headers,
  });
}
