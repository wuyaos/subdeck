import {
  EXCLUDE_REMARKS,
  FLAG_FRONTING_RENAME,
  QURE_COLOR_ICON_BASE,
  QURE_ICON_RULES,
  REGION_EMOJI_TABLE,
  RULESET_CATALOG,
  SPECIAL_EMOJI_RULES,
} from '@subdeck/shared/presets';
import { Hono } from 'hono';
import type { AppHonoEnv } from '../types';

export function createCatalogRoutes(): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();

  router.get('/rulesets', (c) => {
    return c.json({ items: RULESET_CATALOG });
  });

  router.get('/icons', (c) => {
    return c.json({
      baseUrl: QURE_COLOR_ICON_BASE,
      rules: QURE_ICON_RULES,
    });
  });

  router.get('/emoji-rules', (c) => {
    return c.json({
      regions: REGION_EMOJI_TABLE,
      specialRules: SPECIAL_EMOJI_RULES,
      excludeRemarks: EXCLUDE_REMARKS,
      flagFrontingRename: FLAG_FRONTING_RENAME,
    });
  });

  return router;
}
