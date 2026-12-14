import { CreateProfileRequestSchema, UpdateProfileRequestSchema } from '@subdeck/shared/models';
import { Hono } from 'hono';
import { parseJsonBody } from '../middleware/error';
import {
  createProfile,
  deleteProfile,
  getProfileDetail,
  listProfiles,
  rotateProfileToken,
  updateProfile,
} from '../services/profiles.service';
import type { AppDeps, AppHonoEnv } from '../types';
import { getPublicBaseUrl } from '../utils/http';

export function createProfilesRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();

  router.get('/', async (c) => c.json(await listProfiles(deps)));

  router.post('/', async (c) => {
    const body = CreateProfileRequestSchema.parse(await parseJsonBody(c));
    return c.json(await createProfile(deps, body, getPublicBaseUrl(c, deps)), 201);
  });

  router.get('/:id', async (c) =>
    c.json(await getProfileDetail(deps, c.req.param('id'), getPublicBaseUrl(c, deps))),
  );

  router.patch('/:id', async (c) => {
    const body = UpdateProfileRequestSchema.parse(await parseJsonBody(c));
    return c.json(await updateProfile(deps, c.req.param('id'), body, getPublicBaseUrl(c, deps)));
  });

  router.post('/:id/rotate-token', async (c) =>
    c.json(await rotateProfileToken(deps, c.req.param('id'), getPublicBaseUrl(c, deps))),
  );

  router.delete('/:id', async (c) => c.json(await deleteProfile(deps, c.req.param('id'))));

  return router;
}
