import { sources } from '@subdeck/db';
import {
  computeNodeHealthKey,
  detectNodeRegion,
  extractUpstreamQualityTags,
} from '@subdeck/engine';
import {
  ProbeIngestRequestSchema,
  ProbeRunRequestSchema,
  type NodeHealthDto,
  type NodeHealthListResponse,
} from '@subdeck/shared/models';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { ApiError, parseJsonBody } from '../middleware/error';
import { gatherNodesForCompile } from '../services/compile';
import { PROBE_PLUGIN_INFOS } from '../services/probes/plugins';
import {
  buildSourceScorecards,
  loadNodeHealthMap,
  upsertNodeHealthBatch,
} from '../services/probes/store';
import type { AppDeps, AppHonoEnv } from '../types';

export function createProbesRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();

  router.get('/plugins', (c) => {
    const status = deps.probeAdapter?.getStatus() ?? { available: false, corePath: null };
    return c.json({
      available: status.available,
      corePath: status.corePath,
      plugins: PROBE_PLUGIN_INFOS,
    });
  });

  router.get('/health', async (c) => {
    const enabledSources = await deps.dbRuntime.db
      .select({ id: sources.id })
      .from(sources)
      .where(eq(sources.enabled, 1));

    const [gathered, healthMap] = await Promise.all([
      gatherNodesForCompile(deps, {
        sourceIds: enabledSources.map((s) => s.id),
        includeAllManualNodes: true,
        manualNodeIds: [],
      }),
      loadNodeHealthMap(deps.dbRuntime),
    ]);

    const status = deps.probeAdapter?.getStatus() ?? { available: false, corePath: null };
    const nodes = gathered.nodes.map((node) => {
      const dedupKey = computeNodeHealthKey(node);
      const dbHealth = healthMap.get(dedupKey) ?? null;

      // Fallback: reverse-extract upstream subs-check-pro tags if not yet locally probed
      let health: NodeHealthDto | null = dbHealth;
      if (!health) {
        const upstream = extractUpstreamQualityTags(node.name);
        if (
          upstream.ispType ||
          upstream.isNativeIp !== undefined ||
          upstream.fraudScore !== undefined ||
          Object.keys(upstream.checks).length > 0
        ) {
          health = {
            dedupKey,
            alive: true,
            latencyMs: null,
            uptimeScore: 100,
            exitIp: null,
            exitRegion: detectNodeRegion(node.name) ?? null,
            cfStatus: null,
            cfRegion: null,
            cnRedirect: false,
            ispType: upstream.ispType ?? null,
            isNativeIp: upstream.isNativeIp ?? null,
            fraudScore: upstream.fraudScore ?? null,
            speedKbps: null,
            checks: upstream.checks,
            checkedAt: 0,
          };
        }
      }

      return {
        id: node.id,
        dedupKey,
        name: node.name,
        protocol: node.protocol,
        server: node.server,
        port: node.port,
        sourceId: node.meta?.sourceId ?? 'manual',
        sourceName: node.meta?.sourceName ?? 'Manual',
        isManual: Boolean(node.meta?.isManual),
        region: health?.exitRegion ?? node.meta?.detectedRegion ?? detectNodeRegion(node.name) ?? null,
        health,
      };
    });

    const scorecards = buildSourceScorecards(
      nodes.map((n) => ({ sourceId: n.sourceId, sourceName: n.sourceName, health: n.health })),
    );

    const payload: NodeHealthListResponse = {
      available: status.available,
      corePath: status.corePath,
      scorecards,
      nodes,
    };
    return c.json(payload);
  });

  router.post('/run', async (c) => {
    const body = ProbeRunRequestSchema.parse(await parseJsonBody(c));
    if (!deps.probeAdapter || !deps.probeAdapter.getStatus().available) {
      throw new ApiError(
        503,
        'Mihomo probe core is unavailable in this runtime. Use Node.js deployment or POST /api/probes/ingest.',
        'PROBE_CORE_UNAVAILABLE',
      );
    }

    const enabledSources = await deps.dbRuntime.db
      .select({ id: sources.id })
      .from(sources)
      .where(eq(sources.enabled, 1));
    const targetSourceIds =
      body.sourceIds && body.sourceIds.length > 0
        ? body.sourceIds
        : enabledSources.map((s) => s.id);

    const gathered = await gatherNodesForCompile(deps, {
      sourceIds: targetSourceIds,
      includeAllManualNodes: body.includeManualNodes,
      manualNodeIds: [],
    });

    let candidates = gathered.nodes;
    if (body.nodeIds && body.nodeIds.length > 0) {
      const allow = new Set(body.nodeIds);
      candidates = candidates.filter((n) => allow.has(n.id));
    }

    const dedupedTargets = new Map<string, { node: (typeof candidates)[number]; dedupKey: string }>();
    for (const node of candidates) {
      const dedupKey = computeNodeHealthKey(node);
      if (!dedupedTargets.has(dedupKey)) {
        dedupedTargets.set(dedupKey, { node, dedupKey });
      }
    }
    const targetList = [...dedupedTargets.values()];
    const pluginIds =
      body.pluginIds && body.pluginIds.length > 0
        ? body.pluginIds
        : PROBE_PLUGIN_INFOS.filter((p) => p.defaultEnabled).map((p) => p.id);

    return streamSSE(c, async (stream) => {
      try {
        await stream.writeSSE({
          event: 'start',
          data: JSON.stringify({ total: targetList.length, pluginIds }),
        });

        const results = await deps.probeAdapter!.runProbe({
          nodes: targetList,
          pluginIds,
          concurrency: body.concurrency,
          timeoutMs: body.timeoutMs,
          speedTest: body.speedTest,
          speedTestDownloadMb: body.speedTestDownloadMb,
          dbRuntime: deps.dbRuntime,
          onProgress: (ev) => {
            void stream.writeSSE({
              event: ev.type,
              data: JSON.stringify(ev),
            });
          },
        });

        // Dirty-write guard: skip overwriting if liveness < 10% on >= 10 nodes (likely local network outage)
        const aliveCount = results.filter((r) => r.alive).length;
        const skippedDirtyWrite = results.length >= 10 && aliveCount / results.length < 0.1;
        if (!skippedDirtyWrite && results.length > 0) {
          await upsertNodeHealthBatch(deps.dbRuntime, results);
        }

        await stream.writeSSE({
          event: 'done',
          data: JSON.stringify({
            total: results.length,
            alive: aliveCount,
            skippedDirtyWrite,
          }),
        });
      } catch (err) {
        await stream.writeSSE({
          event: 'error',
          data: JSON.stringify({
            message: err instanceof Error ? err.message : String(err),
          }),
        });
      }
    });
  });

  router.post('/ingest', async (c) => {
    const authHeader = c.req.header('authorization') ?? '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const isAdminSession = Boolean(c.get('user'));
    if (!isAdminSession && (!bearer || bearer !== deps.appSecret)) {
      throw new ApiError(401, 'Unauthorized probe ingest request', 'UNAUTHORIZED');
    }

    const body = ProbeIngestRequestSchema.parse(await parseJsonBody(c));
    await upsertNodeHealthBatch(deps.dbRuntime, body.items);
    return c.json({ ok: true, ingested: body.items.length });
  });

  return router;
}

export async function runScheduledHealthProbe(
  deps: Pick<AppDeps, 'dbRuntime' | 'appSecret' | 'createProxyFetch' | 'probeAdapter'>,
): Promise<{ total: number; alive: number; skippedDirtyWrite: boolean }> {
  if (!deps.probeAdapter || !deps.probeAdapter.getStatus().available) {
    return { total: 0, alive: 0, skippedDirtyWrite: false };
  }

  const enabledSources = await deps.dbRuntime.db
    .select({ id: sources.id })
    .from(sources)
    .where(eq(sources.enabled, 1));
  const targetSourceIds = enabledSources.map((s) => s.id);
  if (targetSourceIds.length === 0) {
    return { total: 0, alive: 0, skippedDirtyWrite: false };
  }

  const gathered = await gatherNodesForCompile(deps as AppDeps, {
    sourceIds: targetSourceIds,
    includeAllManualNodes: true,
    manualNodeIds: [],
  });

  const dedupedTargets = new Map<string, { node: (typeof gathered.nodes)[number]; dedupKey: string }>();
  for (const node of gathered.nodes) {
    const dedupKey = computeNodeHealthKey(node);
    if (!dedupedTargets.has(dedupKey)) {
      dedupedTargets.set(dedupKey, { node, dedupKey });
    }
  }
  const targetList = [...dedupedTargets.values()];
  if (targetList.length === 0) {
    return { total: 0, alive: 0, skippedDirtyWrite: false };
  }

  const pluginIds = PROBE_PLUGIN_INFOS.filter((p) => p.defaultEnabled).map((p) => p.id);
  const results = await deps.probeAdapter.runProbe({
    nodes: targetList,
    pluginIds,
    concurrency: 8,
    timeoutMs: 8000,
    speedTest: false,
    speedTestDownloadMb: 5,
    dbRuntime: deps.dbRuntime,
  });

  const aliveCount = results.filter((r) => r.alive).length;
  const skippedDirtyWrite = results.length >= 10 && aliveCount / results.length < 0.1;
  if (!skippedDirtyWrite && results.length > 0) {
    await upsertNodeHealthBatch(deps.dbRuntime, results);
  }

  return { total: results.length, alive: aliveCount, skippedDirtyWrite };
}
