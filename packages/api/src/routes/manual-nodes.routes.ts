import {
  CreateManualNodeRequestSchema,
  ImportManualNodesRequestSchema,
  UpdateManualNodeRequestSchema,
} from '@subdeck/shared/models';
import { Hono } from 'hono';
import { parseJsonBody } from '../middleware/error';
import {
  createManualNode,
  deleteManualNode,
  getManualNode,
  importManualNodesFromUri,
  listManualNodes,
  updateManualNode,
} from '../services/manual-nodes.service';
import type { AppDeps, AppHonoEnv } from '../types';

export function createManualNodesRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();

  router.get('/', async (c) => c.json(await listManualNodes(deps)));

  router.post('/import-uri', async (c) => {
    const body = ImportManualNodesRequestSchema.parse(await parseJsonBody(c));
    const result = await importManualNodesFromUri(deps, body);
    return c.json(result, 201);
  });

  router.post('/', async (c) => {
    const rawBody = await parseJsonBody(c);
    const body = CreateManualNodeRequestSchema.parse(rawBody);
    return c.json(await createManualNode(deps, body), 201);
  });

  router.get('/:id', async (c) => c.json(await getManualNode(deps, c.req.param('id'))));

  router.patch('/:id', async (c) => {
    const body = UpdateManualNodeRequestSchema.parse(await parseJsonBody(c));
    return c.json(await updateManualNode(deps, c.req.param('id'), body));
  });

  router.delete('/:id', async (c) => c.json(await deleteManualNode(deps, c.req.param('id'))));

  return router;
}
