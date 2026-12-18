import { convertClashRulesetToSingbox } from '@subdeck/engine';
import type { CatalogRuleSetEntry } from '@subdeck/shared/presets';
import { ApiError } from '../middleware/error';
import type { AppDeps, RulesetCache, RulesetCacheEntry } from '../types';
import { assertSafeProxyUrl, safeFetch } from '../utils/outbound-url';
import { loadSystemSettings } from './settings';

export const DEFAULT_CACHE_TTL_SEC = 3600;

export type CatalogMihomoSource = NonNullable<CatalogRuleSetEntry['sources']['mihomo']>;

export function createInMemoryRulesetCache(): RulesetCache {
  const store = new Map<string, RulesetCacheEntry>();
  return {
    get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiresAt <= Date.now()) {
        store.delete(key);
        return null;
      }
      return entry;
    },
    set(key, entry) {
      if (store.size > 200) {
        const now = Date.now();
        for (const [k, v] of store) {
          if (v.expiresAt <= now) store.delete(k);
        }
      }
      store.set(key, entry);
    },
  };
}

export interface ConvertedRuleset {
  body: string;
  totalRules: number;
  droppedByType: Record<string, number>;
}

/**
 * Cache-miss path of GET /ruleset/:file.json — fetches the upstream Clash ruleset,
 * live-converts it to sing-box JSON and fills the cache.
 */
/**
 * Extract plain-text Clash/Shadowrocket rules from a Clash YAML (`payload:`) or text ruleset.
 */
export async function fetchRulesetAsPlainList(
  deps: AppDeps,
  mihomoUrl: string,
  mihomoFormat: 'yaml' | 'text',
): Promise<string> {
  const sysSettings = await loadSystemSettings(deps.dbRuntime, deps.appSecret);
  let fetchImpl: typeof fetch = deps.fetchFn ?? fetch;
  if (
    sysSettings.dto.upstreamProxyEnabled &&
    sysSettings.upstreamProxyUrl &&
    deps.createProxyFetch
  ) {
    // SSRF 防护：代理地址也不能指向云元数据 / 链路本地端点。
    assertSafeProxyUrl(sysSettings.upstreamProxyUrl);
    fetchImpl = deps.createProxyFetch(sysSettings.upstreamProxyUrl);
  }

  const upstreamRes = await safeFetch(
    fetchImpl,
    mihomoUrl,
    {
      method: 'GET',
      headers: {
        'User-Agent': sysSettings.dto.defaultFetchUserAgent,
        Accept: 'text/plain, text/yaml, */*',
      },
      signal: AbortSignal.timeout(15_000),
    },
    { allowPrivate: deps.allowPrivateUpstream },
  );

  if (!upstreamRes.ok) {
    throw new ApiError(
      502,
      `Upstream ruleset fetch failed with HTTP ${upstreamRes.status}`,
      'UPSTREAM_FETCH_ERROR',
    );
  }

  const rawText = await upstreamRes.text();
  if (mihomoFormat === 'text') return rawText;

  // Convert Clash YAML `payload:` list into Shadowrocket/Clash text lines
  const out: string[] = [];
  for (const rawLine of rawText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed === 'payload:') continue;
    const item = trimmed
      .replace(/^-\s*/, '')
      .replace(/^['"]|['"]$/g, '')
      .trim();
    if (item) out.push(item);
  }
  return out.join('\n');
}

export async function fetchAndConvertRuleset(
  deps: AppDeps,
  id: string,
  mihomoUrl: string,
  mihomoFormat: 'yaml' | 'text',
  cache: RulesetCache,
): Promise<ConvertedRuleset> {
  const sysSettings = await loadSystemSettings(deps.dbRuntime, deps.appSecret);
  let fetchImpl: typeof fetch = deps.fetchFn ?? fetch;
  if (
    sysSettings.dto.upstreamProxyEnabled &&
    sysSettings.upstreamProxyUrl &&
    deps.createProxyFetch
  ) {
    // SSRF 防护：代理地址也不能指向云元数据 / 链路本地端点。
    assertSafeProxyUrl(sysSettings.upstreamProxyUrl);
    fetchImpl = deps.createProxyFetch(sysSettings.upstreamProxyUrl);
  }

  const upstreamRes = await safeFetch(
    fetchImpl,
    mihomoUrl,
    {
      method: 'GET',
      headers: {
        'User-Agent': sysSettings.dto.defaultFetchUserAgent,
        Accept: 'text/plain, text/yaml, */*',
      },
      signal: AbortSignal.timeout(15_000),
    },
    { allowPrivate: deps.allowPrivateUpstream },
  );

  if (!upstreamRes.ok) {
    throw new ApiError(
      502,
      `Upstream ruleset fetch failed with HTTP ${upstreamRes.status}`,
      'UPSTREAM_FETCH_ERROR',
    );
  }

  const rawText = await upstreamRes.text();
  const converted = convertClashRulesetToSingbox(rawText, mihomoFormat);
  const body = JSON.stringify(converted.json);

  await cache.set(
    id,
    {
      body,
      totalRules: converted.totalRules,
      droppedByType: converted.droppedByType,
      warnings: converted.warnings,
      expiresAt: Date.now() + DEFAULT_CACHE_TTL_SEC * 1000,
    },
    DEFAULT_CACHE_TTL_SEC,
  );

  return {
    body,
    totalRules: converted.totalRules,
    droppedByType: converted.droppedByType,
  };
}
