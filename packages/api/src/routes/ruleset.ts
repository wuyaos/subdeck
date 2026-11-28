import { convertClashRulesetToSingbox } from '@subdeck/engine';
import { RULESET_CATALOG_BY_ID } from '@subdeck/shared/presets';
import { Hono } from 'hono';
import { ApiError } from '../middleware/error';
import { loadSystemSettings } from '../services/settings';
import type { AppDeps, AppHonoEnv, RulesetCache, RulesetCacheEntry } from '../types';

const DEFAULT_CACHE_TTL_SEC = 3600;

function createInMemoryRulesetCache(): RulesetCache {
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

export function createRulesetRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();
  const cache = deps.rulesetCache ?? createInMemoryRulesetCache();

  router.get('/:file', async (c) => {
    const file = c.req.param('file');
    if (!file.endsWith('.json')) {
      throw new ApiError(404, 'Ruleset not found', 'NOT_FOUND');
    }

    const id = file.slice(0, -5);
    const entry = RULESET_CATALOG_BY_ID.get(id);
    if (!entry || !entry.sources.mihomo) {
      throw new ApiError(404, `Ruleset "${id}" not found or has no Clash source`, 'NOT_FOUND');
    }

    const cached = await cache.get(id);
    if (cached) {
      return new Response(cached.body, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': `public, max-age=${DEFAULT_CACHE_TTL_SEC}`,
          'X-SubDeck-Ruleset-Cache': 'HIT',
          'X-SubDeck-Ruleset-Total': String(cached.totalRules),
          'X-SubDeck-Ruleset-Dropped': JSON.stringify(cached.droppedByType),
        },
      });
    }

    const mihomoSrc = entry.sources.mihomo;
    if (mihomoSrc.format === 'mrs') {
      throw new ApiError(
        400,
        `Ruleset "${id}" uses binary .mrs format and cannot be live-converted.`,
        'UNSUPPORTED_FORMAT',
      );
    }

    const sysSettings = await loadSystemSettings(deps.dbRuntime, deps.appSecret);
    let fetchImpl: typeof fetch = deps.fetchFn ?? fetch;
    if (sysSettings.dto.upstreamProxyEnabled && sysSettings.upstreamProxyUrl && deps.createProxyFetch) {
      fetchImpl = deps.createProxyFetch(sysSettings.upstreamProxyUrl);
    }

    const upstreamRes = await fetchImpl(mihomoSrc.url, {
      method: 'GET',
      headers: {
        'User-Agent': sysSettings.dto.defaultFetchUserAgent,
        Accept: 'text/plain, text/yaml, */*',
      },
      signal: AbortSignal.timeout(15_000),
    });

    if (!upstreamRes.ok) {
      throw new ApiError(
        502,
        `Upstream ruleset fetch failed with HTTP ${upstreamRes.status}`,
        'UPSTREAM_FETCH_ERROR',
      );
    }

    const rawText = await upstreamRes.text();
    const converted = convertClashRulesetToSingbox(rawText, mihomoSrc.format);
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

    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': `public, max-age=${DEFAULT_CACHE_TTL_SEC}`,
        'X-SubDeck-Ruleset-Cache': 'MISS',
        'X-SubDeck-Ruleset-Total': String(converted.totalRules),
        'X-SubDeck-Ruleset-Dropped': JSON.stringify(converted.droppedByType),
      },
    });
  });

  return router;
}
