import type {
  RuleSetBinding,
  TopologyEdge,
  TopologyGraph,
  TopologyNode,
} from '@subdeck/shared';
import type { ResolvedGroup, ResolvedProxyNode } from './types';

export function buildTopologyGraph(params: {
  nodes: readonly ResolvedProxyNode[];
  groups: readonly ResolvedGroup[];
  ruleSets: readonly RuleSetBinding[];
  cycleNodeIds: ReadonlySet<string>;
  cycleEdgeIds: ReadonlySet<string>;
}): TopologyGraph {
  const { nodes, groups, ruleSets, cycleNodeIds, cycleEdgeIds } = params;
  const topoNodes: TopologyNode[] = [];
  const topoEdges: TopologyEdge[] = [];
  const seenNodeIds = new Set<string>();

  // 1. Source nodes
  for (const node of nodes) {
    if (node.isChainedClone) continue;
    const sourceId = node.meta?.sourceId ?? 'default';
    const sourceKey = `source:${sourceId}`;
    if (!seenNodeIds.has(sourceKey)) {
      seenNodeIds.add(sourceKey);
      topoNodes.push({
        id: sourceKey,
        kind: 'source',
        label: node.meta?.sourceName ?? sourceId,
        hitCount: 0,
      });
    }
  }
  // Increment source hitCounts
  const sourceNodeMap = new Map(topoNodes.map((n) => [n.id, n]));
  for (const node of nodes) {
    if (node.isChainedClone) continue;
    const sourceKey = `source:${node.meta?.sourceId ?? 'default'}`;
    const sNode = sourceNodeMap.get(sourceKey);
    if (sNode) {
      sNode.hitCount = (sNode.hitCount ?? 0) + 1;
    }
  }

  // 2. Group nodes
  const groupIds = new Set(groups.map((g) => g.spec.id));
  const usedBuiltins = new Set<string>();

  for (const group of groups) {
    topoNodes.push({
      id: group.spec.id,
      kind: 'group',
      label: group.displayName,
      groupType: group.spec.type,
      hitCount: group.totalHitCount,
      ...(cycleNodeIds.has(group.spec.id) ? { inCycle: true } : {}),
    });

    for (const member of group.members) {
      if (member.kind === 'group' && groupIds.has(member.groupId)) {
        const edgeId = `member:${group.spec.id}->${member.groupId}`;
        topoEdges.push({
          id: edgeId,
          source: group.spec.id,
          target: member.groupId,
          kind: 'member',
          ...(cycleEdgeIds.has(edgeId) ? { inCycle: true } : {}),
        });
      } else if (member.kind === 'builtin') {
        usedBuiltins.add(member.target);
        topoEdges.push({
          id: `member:${group.spec.id}->builtin:${member.target}`,
          source: group.spec.id,
          target: `builtin:${member.target}`,
          kind: 'member',
        });
      }
    }

    if (group.spec.dialer?.kind === 'group' && groupIds.has(group.spec.dialer.groupId)) {
      const edgeId = `dialer:${group.spec.id}->${group.spec.dialer.groupId}`;
      topoEdges.push({
        id: edgeId,
        source: group.spec.id,
        target: group.spec.dialer.groupId,
        kind: 'dialer',
        ...(cycleEdgeIds.has(edgeId) ? { inCycle: true } : {}),
      });
    }
  }

  // 3. RuleSet nodes & edges
  for (const rs of ruleSets) {
    if (!rs.enabled) continue;
    const rsNodeId = `ruleset:${rs.id}`;
    topoNodes.push({
      id: rsNodeId,
      kind: 'ruleset',
      label: rs.name,
    });
    const targetId =
      rs.target.kind === 'group' ? rs.target.groupId : `builtin:${rs.target.target}`;
    if (rs.target.kind === 'builtin') {
      usedBuiltins.add(rs.target.target);
    }
    topoEdges.push({
      id: `rule:${rs.id}->${targetId}`,
      source: rsNodeId,
      target: targetId,
      kind: 'rule',
    });
  }

  // 4. Builtin nodes referenced
  for (const builtin of usedBuiltins) {
    topoNodes.push({
      id: `builtin:${builtin}`,
      kind: 'builtin',
      label: builtin,
    });
  }

  return { nodes: topoNodes, edges: topoEdges };
}
