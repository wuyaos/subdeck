import { UpdateMcpSettingsRequestSchema } from '@subdeck/shared';
import { Hono } from 'hono';
import { createAuthMiddleware } from '../middleware/auth';
import { ApiError, parseJsonBody } from '../middleware/error';
import { MCP_TOOL_CATALOG } from '../services/mcp/catalog';
import {
  getMcpSettingsDto,
  handleMcpJsonRpc,
  rotateMcpToken,
  updateMcpSettings,
} from '../services/mcp/server';
import { generateMcpSkillMarkdown } from '../services/mcp/skill';
import { listMcpSnapshotSummaries, rollbackMcpSnapshot } from '../services/mcp/snapshots';
import type { AppDeps, AppHonoEnv } from '../types';
import { getPublicBaseUrl } from '../utils/http';

export function createMcpRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();
  const requireAuth = createAuthMiddleware(deps);

  // Public JSON-RPC 2.0 Streamable HTTP MCP endpoint — protected ONLY by independent Bearer token!
  router.post('/', (c) => handleMcpJsonRpc(c, deps));
  // Per MCP Streamable HTTP spec: stateless server returns 405 on GET SSE stream and 204 on DELETE/OPTIONS
  router.get(
    '/',
    () => new Response(null, { status: 405, headers: { Allow: 'POST, DELETE, OPTIONS' } }),
  );
  router.delete('/', () => new Response(null, { status: 204 }));
  router.options(
    '/',
    () => new Response(null, { status: 204, headers: { Allow: 'POST, DELETE, OPTIONS' } }),
  );

  // Admin management endpoints — protected by admin session Cookie (`requireAuth`)
  router.get('/settings', requireAuth, async (c) => {
    const settings = await getMcpSettingsDto(deps);
    const endpointUrl = `${getPublicBaseUrl(c, deps)}/api/mcp`;
    return c.json({ settings, endpointUrl, tools: MCP_TOOL_CATALOG });
  });

  router.patch('/settings', requireAuth, async (c) => {
    const body = UpdateMcpSettingsRequestSchema.parse(await parseJsonBody(c));
    const settings = await updateMcpSettings(deps, body);
    return c.json({ settings });
  });

  router.post('/rotate-token', requireAuth, async (c) => {
    const result = await rotateMcpToken(deps);
    return c.json(result);
  });

  router.get('/snapshots', requireAuth, async (c) => {
    const limitRaw = Number(c.req.query('limit') ?? 20);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), 20) : 20;
    const items = await listMcpSnapshotSummaries(deps, limit);
    return c.json({ items });
  });

  router.post('/rollback', requireAuth, async (c) => {
    const body = (await parseJsonBody(c)) as { snapshotId?: unknown };
    if (typeof body.snapshotId !== 'string' || !body.snapshotId.trim()) {
      throw new ApiError(400, 'snapshotId is required', 'INVALID_PARAMS');
    }
    const result = await rollbackMcpSnapshot(deps, body.snapshotId.trim());
    return c.json(result);
  });

  router.get('/skill.md', requireAuth, async (c) => {
    const modulesRaw = c.req.query('modules');
    const modules = modulesRaw
      ? modulesRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;
    const customRules = c.req.query('custom') ?? undefined;
    const md = generateMcpSkillMarkdown({
      endpointUrl: `${getPublicBaseUrl(c, deps)}/api/mcp`,
      modules,
      customRules,
    });
    return new Response(md, {
      status: 200,
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': 'attachment; filename="SKILL.md"',
      },
    });
  });

  return router;
}
