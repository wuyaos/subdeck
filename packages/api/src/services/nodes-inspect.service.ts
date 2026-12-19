import {
  applyVirtualNodePoolFilter,
  computeNodeHealthKey,
  detectMultiplier,
  detectNodeRegion,
  runInPlaceCleaning,
} from '@subdeck/engine';
import type { Diagnostic, InPlaceCleaningConfig, NodeHealthDto, ProxyNode } from '@subdeck/shared';
import { ApiError } from '../middleware/error';
import type { AppDeps } from '../types';
import { parseJsonArray } from '../utils/http';
import { gatherNodesForCompile } from './compile';
import { loadNodeHealthMap } from './probes/store';
import { resolveStore } from './store';

export interface InspectNodesQuery {
  poolId?: string;
  sourceId?: string;
  status?: 'available' | 'blocked' | 'all';
  region?: string;
  onlyQuality?: boolean;
  onlyAi?: boolean;
  keyword?: string;
  limit?: number;
}

export interface InspectedNodeItem {
  id: string;
  dedupKey: string;
  name: string;
  originalName: string;
  status: 'available' | 'blocked';
  blockReason?: string;
  sourceId: string;
  sourceName: string;
  isManual: boolean;
  protocol: string;
  server: string;
  port: number;
  region?: string;
  multiplier?: number;
  health?: NodeHealthDto;
}

export interface InspectNodesResult {
  items: InspectedNodeItem[];
  counts: {
    input: number;
    available: number;
    blocked: number;
    filteredOut: number;
    deduped: number;
    matched: number;
    alive?: number;
    untested?: number;
    blockReasons?: Record<string, number>;
  };
  cleaningConfig: InPlaceCleaningConfig;
  poolMissingHealthCount: number;
  diagnostics: Diagnostic[];
}

const AI_PLUGIN_IDS = ['openai', 'claude', 'gemini', 'copilot'];

function hasAiUnlock(health: NodeHealthDto | undefined): boolean {
  if (!health) return false;
  return AI_PLUGIN_IDS.some((id) => health.checks[id]?.ok === true);
}

export async function inspectCleanedNodes(
  deps: AppDeps,
  query: InspectNodesQuery = {},
): Promise<InspectNodesResult> {
  const store = resolveStore(deps);
  const [cleaningConfig, allEnabledSourceIds, nodeHealthMap, pool] = await Promise.all([
    store.settings.getCleaningConfig(),
    store.sources.listEnabledSourceIds(),
    loadNodeHealthMap(deps.dbRuntime),
    query.poolId ? store.pools.getNodePoolById(query.poolId) : Promise.resolve(undefined),
  ]);

  if (query.poolId && !pool) {
    throw new ApiError(404, '节点池不存在', 'NOT_FOUND');
  }

  const poolSourceIds = pool ? parseJsonArray<string>(pool.sourceIdsJson) : [];
  const targetSourceIds =
    pool && poolSourceIds.length > 0 ? poolSourceIds : allEnabledSourceIds.map((row) => row.id);

  const gathered = await gatherNodesForCompile(deps, {
    sourceIds: targetSourceIds,
    includeAllManualNodes: pool ? pool.includeAllManualNodes === 1 : true,
    manualNodeIds: pool ? parseJsonArray<string>(pool.manualNodeIdsJson) : [],
  });

  const cleaned = runInPlaceCleaning(gathered.nodes, cleaningConfig, nodeHealthMap);
  const renameMap = new Map(cleaned.renamePreview.map((r) => [r.nodeId, r]));

  let availableNodes: ProxyNode[] = cleaned.available;
  let poolMissingHealthCount = 0;
  const diagnostics: Diagnostic[] = [...gathered.diagnostics, ...cleaned.diagnostics];

  if (pool) {
    const poolResult = applyVirtualNodePoolFilter(
      cleaned.available,
      {
        sourceIds: poolSourceIds,
        includeAllManualNodes: pool.includeAllManualNodes === 1,
        manualNodeIds: parseJsonArray<string>(pool.manualNodeIdsJson),
        onlyQuality: pool.onlyQuality === 1,
        regions: parseJsonArray<string>(pool.regionsJson),
        excludeRegions: parseJsonArray<string>(pool.excludeRegionsJson),
      },
      nodeHealthMap,
    );
    availableNodes = poolResult.nodes;
    poolMissingHealthCount = poolResult.missingHealthCount;
    diagnostics.push(...poolResult.diagnostics);
  }

  let alive = 0,
    untested = 0;
  for (const node of availableNodes) {
    const health = nodeHealthMap.get(computeNodeHealthKey(node));
    if (!health) untested++;
    else if (health.alive) alive++;
  }
  const blockReasons: Record<string, number> = {};
  for (const { reason } of cleaned.blocked) {
    const key = reason.split(':')[0] ?? reason;
    blockReasons[key] = (blockReasons[key] ?? 0) + 1;
  }
  const toItem = (
    node: ProxyNode,
    status: 'available' | 'blocked',
    blockReason?: string,
  ): InspectedNodeItem => {
    const dedupKey = computeNodeHealthKey(node);
    const health = nodeHealthMap.get(dedupKey);
    const renamed = renameMap.get(node.id);
    const originalName = renamed?.originalName ?? node.name;
    const region =
      renamed?.region ??
      node.meta?.detectedRegion ??
      detectNodeRegion(originalName) ??
      health?.exitRegion ??
      undefined;
    const multiplier = node.meta?.detectedMultiplier ?? detectMultiplier(originalName);
    return {
      id: node.id,
      dedupKey,
      name: node.name,
      originalName,
      status,
      ...(blockReason ? { blockReason } : {}),
      sourceId: node.meta?.sourceId ?? (node.meta?.isManual ? 'manual' : ''),
      sourceName: node.meta?.sourceName ?? (node.meta?.isManual ? 'Manual' : ''),
      isManual: Boolean(node.meta?.isManual),
      protocol: node.protocol,
      server: node.server,
      port: node.port,
      ...(region ? { region } : {}),
      ...(multiplier !== undefined ? { multiplier } : {}),
      ...(health ? { health } : {}),
    };
  };

  const wantStatus = query.status ?? 'available';
  let combined: InspectedNodeItem[] = [];
  if (wantStatus === 'available' || wantStatus === 'all') {
    combined.push(...availableNodes.map((n) => toItem(n, 'available')));
  }
  if (wantStatus === 'blocked' || wantStatus === 'all') {
    combined.push(...cleaned.blocked.map((b) => toItem(b.node, 'blocked', b.reason)));
  }

  if (query.sourceId) {
    combined = combined.filter((i) => i.sourceId === query.sourceId);
  }
  if (query.region) {
    const wantRegion = query.region.trim().toUpperCase();
    combined = combined.filter((i) => (i.region ?? '').toUpperCase() === wantRegion);
  }
  if (query.onlyQuality) {
    combined = combined.filter((i) => i.isManual || i.health?.ispType === 'residential');
  }
  if (query.onlyAi) {
    combined = combined.filter((i) => hasAiUnlock(i.health));
  }
  if (query.keyword?.trim()) {
    const kw = query.keyword.trim().toLowerCase();
    combined = combined.filter(
      (i) =>
        i.name.toLowerCase().includes(kw) ||
        i.originalName.toLowerCase().includes(kw) ||
        i.server.toLowerCase().includes(kw) ||
        i.sourceName.toLowerCase().includes(kw),
    );
  }

  const matched = combined.length;
  const limit = query.limit && query.limit > 0 ? Math.min(query.limit, 1000) : undefined;
  const items = limit ? combined.slice(0, limit) : combined;

  return {
    items,
    counts: {
      input: cleaned.inputNodeCount,
      available: availableNodes.length,
      blocked: cleaned.blocked.length,
      filteredOut: cleaned.filteredOutCount,
      deduped: cleaned.dedupedCount,
      matched,
      alive,
      untested,
      blockReasons,
    },
    cleaningConfig,
    poolMissingHealthCount,
    diagnostics,
  };
}
