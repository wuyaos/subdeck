import { sources } from '@subdeck/db';
import {
  computeNodeHealthKey,
  detectNodeRegion,
  extractUpstreamQualityTags,
} from '@subdeck/engine';
import type { NodeHealthDto, NodeHealthListResponse } from '@subdeck/shared/models';
import { eq } from 'drizzle-orm';
import type { AppDeps } from '../../types';
import { gatherNodesForCompile } from '../compile';
import { buildSourceScorecards, loadNodeHealthMap } from './store';
import { isProbeInfoNode } from './targets';

/** Build the `GET /api/probes/health` payload: all compiled nodes joined with their latest health. */
export async function listNodeHealth(deps: AppDeps): Promise<NodeHealthListResponse> {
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
  const nodes = gathered.nodes
    .filter((node) => !isProbeInfoNode(node))
    .map((node) => {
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
        region:
          health?.exitRegion ?? node.meta?.detectedRegion ?? detectNodeRegion(node.name) ?? null,
        health,
      };
    });

  const scorecards = buildSourceScorecards(
    nodes.map((n) => ({ sourceId: n.sourceId, sourceName: n.sourceName, health: n.health })),
  );

  return {
    available: status.available,
    corePath: status.corePath,
    scorecards,
    nodes,
  };
}
