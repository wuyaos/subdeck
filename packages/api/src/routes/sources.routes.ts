import {
  CreateSourceRequestSchema,
  ProbeExistingSourceRequestSchema,
  ProbeSourceRequestSchema,
  UpdateSourceRequestSchema,
} from '@subdeck/shared/models';
import { Hono } from 'hono';
import { ApiError, parseJsonBody } from '../middleware/error';
import {
  createSource,
  deleteSource,
  getSource,
  getSourceNodes,
  listSources,
  probeExistingSource,
  updateSource,
} from '../services/sources/source-crud.service';
import { syncAllEnabledSources, syncSourceById } from '../services/sources/sync.service';
import { probeSubscriptionSource } from '../services/sources/upstream';
import type { AppDeps, AppHonoEnv } from '../types';

export function createSourcesRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();

  router.get('/', async (c) => c.json(await listSources(deps)));

  router.post('/probe', async (c) => {
    const body = ProbeSourceRequestSchema.parse(await parseJsonBody(c));
    let upstreamProxyOverride = body.upstreamProxyOverride ?? null;
    if (!upstreamProxyOverride && body.useUpstreamProxy) {
      upstreamProxyOverride = null;
    }
    try {
      const result = await probeSubscriptionSource(deps, {
        ...body,
        upstreamProxyOverride,
      });
      return c.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '探测订阅失败';
      throw new ApiError(400, msg, 'PROBE_FAILED');
    }
  });

  router.post('/', async (c) => {
    const rawBody = await parseJsonBody(c);
    const body = CreateSourceRequestSchema.parse(rawBody);
    return c.json(await createSource(deps, rawBody, body), 201);
  });

  router.post('/sync-all', async (c) => {
    const results = await syncAllEnabledSources(deps);
    return c.json({ results });
  });

  router.get('/:id', async (c) => c.json(await getSource(deps, c.req.param('id'))));

  router.patch('/:id', async (c) => {
    const body = UpdateSourceRequestSchema.parse(await parseJsonBody(c));
    return c.json(await updateSource(deps, c.req.param('id'), body));
  });

  router.delete('/:id', async (c) => c.json(await deleteSource(deps, c.req.param('id'))));

  router.post('/:id/probe', async (c) => {
    const body = ProbeExistingSourceRequestSchema.parse(await parseJsonBody(c));
    try {
      return c.json(await probeExistingSource(deps, c.req.param('id'), body));
    } catch (err) {
      if (err instanceof ApiError) throw err;
      const msg = err instanceof Error ? err.message : '探测订阅失败';
      throw new ApiError(400, msg, 'PROBE_FAILED');
    }
  });

  router.post('/:id/sync', async (c) => c.json(await syncSourceById(deps, c.req.param('id'))));

  router.get('/:id/nodes', async (c) => c.json(await getSourceNodes(deps, c.req.param('id'))));

  return router;
}
