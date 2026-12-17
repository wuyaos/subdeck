import { RULESET_CATALOG_BY_ID } from '@subdeck/shared/presets';
import { Hono } from 'hono';
import { ApiError } from '../middleware/error';
import {
  createInMemoryRulesetCache,
  DEFAULT_CACHE_TTL_SEC,
  fetchAndConvertRuleset,
  fetchRulesetAsPlainList,
} from '../services/ruleset.service';
import type { AppDeps, AppHonoEnv } from '../types';

export function createRulesetRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();
  const cache = deps.rulesetCache ?? createInMemoryRulesetCache();

  router.get('/:file', async (c) => {
    const file = c.req.param('file');
    const isList = file.endsWith('.list');
    const isJson = file.endsWith('.json');
    if (!isJson && !isList) {
      throw new ApiError(404, 'Ruleset not found', 'NOT_FOUND');
    }

    const id = file.slice(0, -5);
    const entry = RULESET_CATALOG_BY_ID.get(id);
    if (!entry || !entry.sources.mihomo) {
      throw new ApiError(404, `Ruleset "${id}" not found or has no Clash source`, 'NOT_FOUND');
    }

    const mihomoSrc = entry.sources.mihomo;
    if (mihomoSrc.format === 'mrs') {
      throw new ApiError(
        400,
        `Ruleset "${id}" uses binary .mrs format and cannot be live-converted.`,
        'UNSUPPORTED_FORMAT',
      );
    }

    const { url, format } = mihomoSrc;
    if (isList) {
      const listText = await fetchRulesetAsPlainList(deps, url, format);
      return new Response(listText, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': `public, max-age=${DEFAULT_CACHE_TTL_SEC}`,
        },
      });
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

    const converted = await fetchAndConvertRuleset(deps, id, url, format, cache);

    return new Response(converted.body, {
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
