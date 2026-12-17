import { PROBE_PLUGIN_CATALOG } from '@subdeck/shared';
import { constantTimeEqualString, deriveProbeIngestToken } from '@subdeck/shared/crypto';
import { ProbeIngestRequestSchema } from '@subdeck/shared/models';
import { Hono } from 'hono';
import { readSessionUser } from '../middleware/auth';
import { ApiError, parseJsonBody } from '../middleware/error';
import { writeAuditLog } from '../services/audit';
import { listNodeHealth } from '../services/probes/health-view';
import { handleProbeRun } from '../services/probes/run';
import { abortActiveRun, isProbeRunning, upsertNodeHealthBatch } from '../services/probes/store';
import type { AppDeps, AppHonoEnv } from '../types';

async function resolveExpectedIngestToken(
  deps: Pick<AppDeps, 'appSecret' | 'probeIngestToken'>,
): Promise<string> {
  const configured = deps.probeIngestToken?.trim();
  if (configured) return configured;
  return deriveProbeIngestToken(deps.appSecret);
}

export function createProbesRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();

  router.get('/plugins', async (c) => {
    const status = deps.probeAdapter?.getStatus() ?? { available: false, corePath: null };
    const ingestToken = await resolveExpectedIngestToken(deps);
    return c.json({
      available: status.available,
      corePath: status.corePath,
      running: isProbeRunning(deps.probeAdapter),
      ingestToken,
      plugins: PROBE_PLUGIN_CATALOG,
    });
  });

  router.get('/health', async (c) => c.json(await listNodeHealth(deps)));

  router.post('/run', (c) => handleProbeRun(c, deps));

  /**
   * 显式中止当前活动体检（契约 C1）。显式中止时适配器以部分结果 resolve，
   * 编排器照常落库并发 `done` 帧（`aborted: true`）；无活动任务时 `aborted: false`。
   */
  router.post('/abort', (c) => c.json({ ok: true, aborted: abortActiveRun(deps.probeAdapter) }));

  router.post('/ingest', async (c) => {
    const sessionUser = c.get('user') ?? (await readSessionUser(c, deps));
    const authHeader = c.req.header('authorization') ?? '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    if (!sessionUser) {
      const expectedToken = await resolveExpectedIngestToken(deps);
      if (!bearer || !constantTimeEqualString(bearer, expectedToken)) {
        throw new ApiError(401, 'Unauthorized probe ingest request', 'UNAUTHORIZED');
      }
    }

    const body = ProbeIngestRequestSchema.parse(await parseJsonBody(c));
    const { written, skippedDirtyWrite } = await upsertNodeHealthBatch(deps.dbRuntime, body.items);
    await writeAuditLog(deps.dbRuntime, {
      category: 'probe',
      action: 'probe.ingest',
      level: skippedDirtyWrite ? 'warn' : 'info',
      detail: { ingested: written, skippedDirtyWrite },
    });
    return c.json({ ok: true, ingested: written, skippedDirtyWrite });
  });

  return router;
}
