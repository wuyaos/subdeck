import { type SystemHealthDto, UpdateSystemSettingsRequestSchema } from '@subdeck/shared/models';
import { Hono } from 'hono';
import { createAuthMiddleware } from '../middleware/auth';
import { parseJsonBody } from '../middleware/error';
import { writeAuditLog } from '../services/audit';
import { loadSystemSettings, updateSystemSettings } from '../services/settings';
import { clearAuditLogs, listAuditLogItems, probeMirrorTargets } from '../services/system.service';
import type { AppDeps, AppHonoEnv } from '../types';

export function createSystemRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();
  const requireAuth = createAuthMiddleware(deps);

  router.get('/health', (c) => {
    const health: SystemHealthDto = {
      ok: true,
      runtime: deps.runtime,
      version: deps.version ?? '0.1.0',
    };
    return c.json(health);
  });

  router.get('/settings', requireAuth, async (c) => {
    const loaded = await loadSystemSettings(deps.dbRuntime, deps.appSecret);
    return c.json(loaded.dto);
  });

  router.patch('/settings', requireAuth, async (c) => {
    const body = UpdateSystemSettingsRequestSchema.parse(await parseJsonBody(c));
    const updated = await updateSystemSettings(deps.dbRuntime, deps.appSecret, body);
    await writeAuditLog(deps.dbRuntime, {
      category: 'system',
      action: 'update_settings',
      level: 'info',
      detail: {
        defaultFetchUserAgent: updated.dto.defaultFetchUserAgent,
        upstreamProxyEnabled: updated.dto.upstreamProxyEnabled,
        brandingTitle: updated.dto.brandingTitle,
        ruleMirror: updated.dto.ruleMirror,
      },
    });
    return c.json(updated.dto);
  });

  router.get('/test-mirrors', requireAuth, async (c) => {
    const loaded = await loadSystemSettings(deps.dbRuntime, deps.appSecret);
    const results = await probeMirrorTargets(loaded.dto.ruleMirrorProxyPrefix, {
      fetchFn: deps.fetchFn,
      allowPrivate: deps.allowPrivateUpstream,
    });
    return c.json({ results });
  });

  router.get('/audit-logs', requireAuth, async (c) => {
    const limitRaw = Number(c.req.query('limit') ?? 50);
    const offsetRaw = Number(c.req.query('offset') ?? 0);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), 200) : 50;
    const offset = Number.isFinite(offsetRaw) ? Math.max(Math.trunc(offsetRaw), 0) : 0;
    const category = c.req.query('category') ?? undefined;

    const page = await listAuditLogItems(deps, limit, offset, category);
    return c.json(page);
  });

  router.delete('/audit-logs', requireAuth, async (c) => {
    await clearAuditLogs(deps);
    return c.json({ ok: true });
  });

  return router;
}
