import { computeNodeHealthKey } from '@subdeck/engine';
import type { NodeHealthDto, NodeHealthListResponse, ProxyNode } from '@subdeck/shared';

export type NodeHealthRow = NodeHealthListResponse['nodes'][number];

export interface NodeHealthIndex {
  byId: Map<string, NodeHealthRow>;
  byKey: Map<string, NodeHealthRow>;
}

export interface SandboxNodeBadge {
  alive: boolean | null;
  latencyMs: number | null;
  region: string | null;
}

/** 把体检列表建成 id + dedupKey 双索引。 */
export function buildHealthIndex(rows: readonly NodeHealthRow[]): NodeHealthIndex {
  const byId = new Map<string, NodeHealthRow>();
  const byKey = new Map<string, NodeHealthRow>();
  for (const row of rows) {
    byId.set(row.id, row);
    if (row.dedupKey && !byKey.has(row.dedupKey)) byKey.set(row.dedupKey, row);
  }
  return { byId, byKey };
}

export function resolveNodeHealthRow(
  node: ProxyNode,
  index: NodeHealthIndex,
): NodeHealthRow | undefined {
  return index.byId.get(node.id) ?? index.byKey.get(computeNodeHealthKey(node));
}

export function buildPipelineHealthMap(
  nodes: readonly ProxyNode[],
  index: NodeHealthIndex,
): Map<string, NodeHealthDto> {
  const map = new Map<string, NodeHealthDto>();
  for (const node of nodes) {
    const row = resolveNodeHealthRow(node, index);
    if (row?.health) map.set(computeNodeHealthKey(node), row.health);
  }
  return map;
}

export function describeNodeBadge(row: NodeHealthRow | undefined): SandboxNodeBadge {
  if (!row) return { alive: null, latencyMs: null, region: null };
  return {
    alive: row.health ? row.health.alive : null,
    latencyMs: row.health?.latencyMs ?? null,
    region: row.region ?? row.health?.exitRegion ?? null,
  };
}
