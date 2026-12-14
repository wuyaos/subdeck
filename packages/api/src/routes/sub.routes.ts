import { Hono } from 'hono';
import { handleSubRequest } from '../services/subscription/subscription.service';
import type { AppDeps, AppHonoEnv } from '../types';

export function createSubRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();

  router.on(['GET', 'HEAD'], ['/:token'], (c) => handleSubRequest(c, deps));

  return router;
}
