import { CreateNodePoolRequestSchema, UpdateNodePoolRequestSchema } from '@subdeck/shared';
import { Hono } from 'hono';
import { parseJsonBody } from '../middleware/error';
import { inspectCleanedNodes } from '../services/nodes-inspect.service';
import {
  createNodePool,
  deleteNodePool,
  getNodePool,
  listNodePools,
  updateNodePool,
} from '../services/pools.service';
import type { AppDeps, AppHonoEnv } from '../types';

export function createPoolsRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();

  router.get('/', async (c) => c.json(await listNodePools(deps)));

  router.get('/inspect', async (c) => {
    const statusRaw = c.req.query('status');
    const status =
      statusRaw === 'blocked' || statusRaw === 'all' ? statusRaw : ('available' as const);
    const limitRaw = Number(c.req.query('limit') ?? 0);
    const result = await inspectCleanedNodes(deps, {
      poolId: c.req.query('poolId') || undefined,
      sourceId: c.req.query('sourceId') || undefined,
      status,
      region: c.req.query('region') || undefined,
      onlyQuality: c.req.query('onlyQuality') === 'true' || c.req.query('onlyQuality') === '1',
      onlyAi: c.req.query('onlyAi') === 'true' || c.req.query('onlyAi') === '1',
      keyword: c.req.query('keyword') || undefined,
      limit: Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : undefined,
    });
    return c.json(result);
  });

  router.post('/', async (c) => {
    const body = CreateNodePoolRequestSchema.parse(await parseJsonBody(c));
    return c.json(await createNodePool(deps, body), 201);
  });

  router.get('/:id', async (c) => c.json(await getNodePool(deps, c.req.param('id'))));

  router.patch('/:id', async (c) => {
    const body = UpdateNodePoolRequestSchema.parse(await parseJsonBody(c));
    return c.json(await updateNodePool(deps, c.req.param('id'), body));
  });

  router.delete('/:id', async (c) => c.json(await deleteNodePool(deps, c.req.param('id'))));

  return router;
}
