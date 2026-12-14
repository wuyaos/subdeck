import { sources, templates } from '@subdeck/db';
import {
  computeNodeHealthKey,
  detectNodeRegion,
  extractUpstreamQualityTags,
  matchNodes,
} from '@subdeck/engine';
import { constantTimeEqualString, deriveProbeIngestToken } from '@subdeck/shared/crypto';
import { TemplateIRv1Schema, type GroupMemberRef, type ProxyGroupSpec } from '@subdeck/shared/ir';
import {
  ProbeIngestRequestSchema,
  ProbeRunRequestSchema,
  type NodeHealthDto,
  type NodeHealthListResponse,
  type ProxyNode,
} from '@subdeck/shared/models';
import { asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { readSessionUser } from '../middleware/auth';
import { ApiError, parseJsonBody } from '../middleware/error';
import { gatherNodesForCompile } from '../services/compile';
import { PROBE_PLUGIN_INFOS } from '../services/probes/plugins';
import {
  buildSourceScorecards,
  isProbeRunning,
  loadNodeHealthMap,
  releaseProbeLock,
  tryAcquireProbeLock,
  upsertNodeHealthBatch,
} from '../services/probes/store';
import type { AppDeps, AppHonoEnv, ProbeTargetItem } from '../types';

async function resolveExpectedIngestToken(
  deps: Pick<AppDeps, 'appSecret' | 'probeIngestToken'>,
): Promise<string> {
  const configured = deps.probeIngestToken?.trim();
  if (configured) return configured;
  return deriveProbeIngestToken(deps.appSecret);
}

function resolveMemberRefsToNodes(
  members: readonly GroupMemberRef[],
  groupsById: ReadonlyMap<string, ProxyGroupSpec>,
  allNodes: readonly ProxyNode[],
  visitedGroups: Set<string>,
): ProxyNode[] {
  const out: ProxyNode[] = [];
  const seenIds = new Set<string>();
  const pushUnique = (node: ProxyNode) => {
    if (!seenIds.has(node.id)) {
      seenIds.add(node.id);
      out.push(node);
    }
  };

  for (const m of members) {
    if (m.kind === 'node') {
      const hit = allNodes.find((n) => n.id === m.nodeId);
      if (hit) pushUnique(hit);
    } else if (m.kind === 'dynamic') {
      for (const hit of matchNodes(allNodes, m.matcher)) {
        pushUnique(hit);
      }
    } else if (m.kind === 'group') {
      if (visitedGroups.has(m.groupId)) continue;
      visitedGroups.add(m.groupId);
      const grp = groupsById.get(m.groupId);
      if (grp) {
        for (const hit of resolveMemberRefsToNodes(grp.members, groupsById, allNodes, visitedGroups)) {
          pushUnique(hit);
        }
      }
    }
  }
  return out;
}

/**
 * Inspect enabled `relayGroups` across saved templates (custom templates first, then builtin)
 * and bind the best available front-end `dialerNode` to any target node matched by `landingMembers`.
 */
export async function attachRelayDialersForProbing(
  deps: Pick<AppDeps, 'dbRuntime'>,
  allGatheredNodes: readonly ProxyNode[],
  targetList: readonly ProbeTargetItem[],
): Promise<ProbeTargetItem[]> {
  if (targetList.length === 0 || allGatheredNodes.length === 0) return [...targetList];

  const [templateRows, healthMap] = await Promise.all([
    deps.dbRuntime.db.select().from(templates).orderBy(asc(templates.isBuiltin), asc(templates.createdAt)),
    loadNodeHealthMap(deps.dbRuntime),
  ]);

  const dialerByTargetKey = new Map<string, ProxyNode>();

  for (const row of templateRows) {
    let parsedIr;
    try {
      parsedIr = TemplateIRv1Schema.safeParse(JSON.parse(row.irJson));
    } catch {
      continue;
    }
    if (!parsedIr.success) continue;
    const enabledRelays = (parsedIr.data.relayGroups ?? []).filter((r) => r.enabled !== false);
    if (enabledRelays.length === 0) continue;

    const groupsById = new Map(parsedIr.data.groups.map((g) => [g.id, g]));

    for (const relay of enabledRelays) {
      const landingNodes = resolveMemberRefsToNodes(
        relay.landingMembers,
        groupsById,
        allGatheredNodes,
        new Set(),
      );
      if (landingNodes.length === 0) continue;

      const relayCandidates = resolveMemberRefsToNodes(
        relay.relayMembers,
        groupsById,
        allGatheredNodes,
        new Set(),
      );
      if (relayCandidates.length === 0) continue;

      const rankedCandidates = [...relayCandidates].sort((a, b) => {
        const ha = healthMap.get(computeNodeHealthKey(a));
        const hb = healthMap.get(computeNodeHealthKey(b));
        const aAlive = ha?.alive ? 1 : 0;
        const bAlive = hb?.alive ? 1 : 0;
        if (aAlive !== bAlive) return bAlive - aAlive;
        const aLat = ha?.alive && ha.latencyMs !== null ? ha.latencyMs : Number.POSITIVE_INFINITY;
        const bLat = hb?.alive && hb.latencyMs !== null ? hb.latencyMs : Number.POSITIVE_INFINITY;
        return aLat - bLat;
      });

      for (const landing of landingNodes) {
        const landingKey = computeNodeHealthKey(landing);
        if (dialerByTargetKey.has(landingKey)) continue;
        const bestDialer = rankedCandidates.find(
          (cand) => computeNodeHealthKey(cand) !== landingKey,
        );
        if (bestDialer) {
          dialerByTargetKey.set(landingKey, bestDialer);
        }
      }
    }
  }

  if (dialerByTargetKey.size === 0) return [...targetList];
  return targetList.map((item) => {
    const dialerNode = dialerByTargetKey.get(item.dedupKey);
    return dialerNode ? { ...item, dialerNode } : item;
  });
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

    if (!tryAcquireProbeLock(deps.probeAdapter)) {
      throw new ApiError(409, '当前已有节点体检任务正在执行', 'PROBE_ALREADY_RUNNING');
    }

    let targetList: ProbeTargetItem[] = [];
    let pluginIds: string[] = [];
    try {
      const enabledSources = await deps.dbRuntime.db
        .select({ id: sources.id })
        .from(sources)
        .where(eq(sources.enabled, 1));
      const targetSourceIds =
        body.sourceIds && body.sourceIds.length > 0
          ? body.sourceIds
          : enabledSources.map((s) => s.id);

      const [gathered, allEnabledGathered] = await Promise.all([
        gatherNodesForCompile(deps, {
          sourceIds: targetSourceIds,
          includeAllManualNodes: body.includeManualNodes,
          manualNodeIds: [],
        }),
        gatherNodesForCompile(deps, {
          sourceIds: enabledSources.map((s) => s.id),
          includeAllManualNodes: true,
          manualNodeIds: [],
        }),
      ]);

      let candidates = gathered.nodes;
      if (body.nodeIds && body.nodeIds.length > 0) {
        const allow = new Set(body.nodeIds);
        candidates = candidates.filter((n) => allow.has(n.id));
      }

      const dedupedTargets = new Map<string, ProbeTargetItem>();
      for (const node of candidates) {
        const dedupKey = computeNodeHealthKey(node);
        if (!dedupedTargets.has(dedupKey)) {
          dedupedTargets.set(dedupKey, { node, dedupKey });
        }
      }
      targetList = await attachRelayDialersForProbing(
        deps,
        allEnabledGathered.nodes,
        [...dedupedTargets.values()],
      );
      pluginIds =
        body.pluginIds && body.pluginIds.length > 0
          ? body.pluginIds
          : PROBE_PLUGIN_INFOS.filter((p) => p.defaultEnabled).map((p) => p.id);
    } catch (err) {
      releaseProbeLock(deps.probeAdapter);
      throw err;
    }

    return streamSSE(c, async (stream) => {
      const abortCtrl = new AbortController();
      stream.onAbort(() => {
        abortCtrl.abort();
      });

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
          signal: abortCtrl.signal,
          onProgress: (ev) => {
            if (!abortCtrl.signal.aborted) {
              void stream.writeSSE({
                event: ev.type,
                data: JSON.stringify(ev),
              });
            }
          },
        });

        if (abortCtrl.signal.aborted) {
          return;
        }

        const aliveCount = results.filter((r) => r.alive).length;
        const { skippedDirtyWrite } = await upsertNodeHealthBatch(deps.dbRuntime, results);

        await stream.writeSSE({
          event: 'done',
          data: JSON.stringify({
            total: results.length,
            alive: aliveCount,
            skippedDirtyWrite,
          }),
        });
      } catch (err) {
        if (!abortCtrl.signal.aborted) {
          await stream.writeSSE({
            event: 'error',
            data: JSON.stringify({
              message: err instanceof Error ? err.message : String(err),
            }),
          });
        }
      } finally {
        releaseProbeLock(deps.probeAdapter);
      }
    });
  });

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
    return c.json({ ok: true, ingested: written, skippedDirtyWrite });
  });

  return router;
}

export async function runScheduledHealthProbe(
  deps: Pick<AppDeps, 'dbRuntime' | 'appSecret' | 'createProxyFetch' | 'probeAdapter'>,
): Promise<{ total: number; alive: number; skippedDirtyWrite: boolean; skippedBusy?: boolean }> {
  if (!deps.probeAdapter || !deps.probeAdapter.getStatus().available) {
    return { total: 0, alive: 0, skippedDirtyWrite: false };
  }

  if (!tryAcquireProbeLock(deps.probeAdapter)) {
    return { total: 0, alive: 0, skippedDirtyWrite: false, skippedBusy: true };
  }

  try {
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

    const dedupedTargets = new Map<string, ProbeTargetItem>();
    for (const node of gathered.nodes) {
      const dedupKey = computeNodeHealthKey(node);
      if (!dedupedTargets.has(dedupKey)) {
        dedupedTargets.set(dedupKey, { node, dedupKey });
      }
    }
    const targetList = await attachRelayDialersForProbing(
      deps,
      gathered.nodes,
      [...dedupedTargets.values()],
    );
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
    const { skippedDirtyWrite } = await upsertNodeHealthBatch(deps.dbRuntime, results);

    return { total: results.length, alive: aliveCount, skippedDirtyWrite };
  } finally {
    releaseProbeLock(deps.probeAdapter);
  }
}
