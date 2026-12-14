import {
  compileTemplate,
  detectTargetFromUserAgent,
  normalizeTargetAlias,
  resolveEffectivePlatform,
} from '@subdeck/engine';
import type { PlatformRole } from '@subdeck/shared';
import { sha256Hex } from '@subdeck/shared/crypto';
import { TemplateIRv1Schema } from '@subdeck/shared/ir';
import type { QueryOverrides, TargetFormat } from '@subdeck/shared/models';
import type { Context } from 'hono';
import { ApiError } from '../../middleware/error';
import type { AppDeps, AppHonoEnv } from '../../types';
import {
  getPublicBaseUrl,
  parseJsonArray,
  parseJsonObject,
  scheduleBackground,
} from '../../utils/http';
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

/** GET/HEAD /sub/:token — full subscription delivery pipeline. */
export async function handleSubRequest(c: Context<AppHonoEnv>, deps: AppDeps): Promise<Response> {
  const store = resolveStore(deps);
  const token = c.req.param('token');
  if (!token) {
    return c.text('Not Found', 404);
  }

  const tokenHash = await sha256Hex(token);
  const profile = await store.profiles.getProfileByTokenHash(tokenHash);

  if (!profile || profile.enabled !== 1) {
    return c.text('Not Found', 404);
  }

  const template = await store.templates.getTemplateById(profile.templateId);

  if (!template) {
    throw new ApiError(500, 'Profile template not found', 'TEMPLATE_MISSING');
  }

  const ir = TemplateIRv1Schema.parse(JSON.parse(template.irJson));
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
  const thresholdParam = parseIntQuery(c.req.query('threshold'));
  const groupEmojiParam = parseBoolQuery(c.req.query('groupemoji'));
  const fullParam = parseBoolQuery(c.req.query('full'));
  const mirrorParam = parseMirrorQuery(c.req.query('mirror'));
  const platformParam = parsePlatformQuery(c.req.query('platform'));
  const requestedPlatform = resolveProfilePlatform({
    queryParam: platformParam,
    profileDefault: profile.defaultPlatform as PlatformRole | undefined,
    overridePlatform: baseOverrides.platform,
  });
  const effectivePlatform = resolveEffectivePlatform(requestedPlatform, ua);

  const mergedOverrides: QueryOverrides = {
    ...baseOverrides,
    ...(ipv6Param !== undefined ? { ipv6: ipv6Param } : {}),
    ...(thresholdParam !== undefined ? { threshold: thresholdParam } : {}),
    ...(groupEmojiParam !== undefined ? { groupEmoji: groupEmojiParam } : {}),
    ...(fullParam !== undefined ? { full: fullParam } : {}),
    ...(mirrorParam !== undefined ? { ruleMirror: mirrorParam } : {}),
    ...(effectivePlatform !== 'all' ? { platform: effectivePlatform } : {}),
  };

  const isDownload = parseBoolQuery(c.req.query('download')) === true;
  const sourceIds = parseJsonArray<string>(profile.sourceIdsJson);
  const manualNodeIds = parseJsonArray<string>(profile.manualNodeIdsJson);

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
      includeAllManualNodes: profile.includeAllManualNodes === 1,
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

  const publicBaseUrl = getPublicBaseUrl(c, deps);
  const etagSource = JSON.stringify({
    tplId: template.id,
    rev: template.revision,
    tplUpdated: template.updatedAt,
    snaps: gathered.snapshotHashes,
    manualMax: gathered.manualMaxUpdatedAt,
    healthMax: healthMaxCheckedAt,
    healthSize: nodeHealthMap.size,
    target,
    overrides: mergedOverrides,
    publicBaseUrl,
    ruleMirror: effectiveRuleMirror,
    ruleMirrorProxyPrefix: effectiveRuleMirror === 'ghproxy' ? ruleMirrorProxyPrefix : null,
  });
  const etagHex = (await sha256Hex(etagSource)).slice(0, 32);
  const etagHeader = `"${etagHex}"`;

  const recordTelemetry = () =>
    store.profiles.updateProfile(profile.id, {
      accessCount: profile.accessCount + 1,
      lastAccessAt: now,
      lastAccessUa: ua ? ua.slice(0, 200) : null,
    });

  if (matchesIfNoneMatch(c.req.header('if-none-match'), etagHex)) {
    scheduleBackground(c, deps, recordTelemetry());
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

  scheduleBackground(c, deps, recordTelemetry());

  return new Response(c.req.method === 'HEAD' ? null : compiled.content, {
    status: 200,
    headers,
  });
}
