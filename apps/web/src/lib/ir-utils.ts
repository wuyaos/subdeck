import type {
  ProxyGroupSpec,
  TemplateIRv1,
  TopologyEdge,
  TopologyGraph,
  TopologyNode,
} from '@subdeck/shared';
import { expandIrGroupsWithRelays } from './ir-defaults';

export type { RegionChoice } from './ir-defaults';
export { COMMON_REGIONS, expandIrGroupsWithRelays, removeAndReassignGroup } from './ir-defaults';

export interface CycleDetectionResult {
  hasCycle: boolean;
  cycleGroupIds: Set<string>;
  cycleEdgeKeys: Set<string>;
  cycleDescriptions: string[];
}

/**
 * 3-color DFS across combined `member` + `dialer` edges in TemplateIRv1.groups.
 * Used for real-time cycle warnings in the Strategy Group editor & Topology graph.
 */
export function detectGroupCycles(groups: readonly ProxyGroupSpec[]): CycleDetectionResult {
  const groupMap = new Map(groups.map((g) => [g.id, g]));
  const adj = new Map<string, Array<{ to: string; kind: 'member' | 'dialer' }>>();

  for (const g of groups) {
    const edges: Array<{ to: string; kind: 'member' | 'dialer' }> = [];
    for (const m of g.members) {
      if (m.kind === 'group' && groupMap.has(m.groupId)) {
        edges.push({ to: m.groupId, kind: 'member' });
      }
    }
    if (g.dialer?.kind === 'group' && groupMap.has(g.dialer.groupId)) {
      edges.push({ to: g.dialer.groupId, kind: 'dialer' });
    }
    adj.set(g.id, edges);
  }

  // 0 = unvisited, 1 = visiting, 2 = visited
  const color = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const cycleGroupIds = new Set<string>();
  const cycleEdgeKeys = new Set<string>();
  const cycleDescriptions: string[] = [];

  function dfs(u: string) {
    color.set(u, 1);
    stack.push(u);

    for (const edge of adj.get(u) ?? []) {
      const v = edge.to;
      const c = color.get(v) ?? 0;
      if (c === 1) {
        const startIdx = stack.indexOf(v);
        const path = [...stack.slice(startIdx), v];
        for (let i = 0; i < path.length - 1; i++) {
          const a = path[i]!;
          const b = path[i + 1]!;
          cycleGroupIds.add(a);
          cycleGroupIds.add(b);
          if (i < path.length - 2) {
            cycleEdgeKeys.add(`${a}->${b}`);
          }
        }
        cycleEdgeKeys.add(`${u}->${v}:${edge.kind}`);
        cycleEdgeKeys.add(`${u}->${v}`);
        const namedPath = path.map((id) => groupMap.get(id)?.name ?? id).join(' → ');
        cycleDescriptions.push(
          `${namedPath} (${edge.kind === 'dialer' ? '链式代理环路' : '成员引用环路'})`,
        );
      } else if (c === 0) {
        dfs(v);
      }
    }

    stack.pop();
    color.set(u, 2);
  }

  for (const g of groups) {
    if ((color.get(g.id) ?? 0) === 0) {
      dfs(g.id);
    }
  }

  return {
    hasCycle: cycleDescriptions.length > 0,
    cycleGroupIds,
    cycleEdgeKeys,
    cycleDescriptions,
  };
}

/**
 * Builds an instant client-side TopologyGraph from TemplateIRv1 so the Topology tab
 * stays responsive on every edit before a server preview is run.
 */
export function buildLocalTopologyGraph(ir: TemplateIRv1): TopologyGraph {
  const effectiveGroups = expandIrGroupsWithRelays(ir);
  const cycle = detectGroupCycles(effectiveGroups);
  const nodes: TopologyNode[] = [];
  const edges: TopologyEdge[] = [];
  const groupIds = new Set(effectiveGroups.map((g) => g.id));
  const usedBuiltins = new Set<string>();

  for (const g of effectiveGroups) {
    nodes.push({
      id: `group:${g.id}`,
      kind: 'group',
      label: g.name,
      groupType: g.type,
      inCycle: cycle.cycleGroupIds.has(g.id),
    });

    for (const m of g.members) {
      if (m.kind === 'group' && groupIds.has(m.groupId)) {
        edges.push({
          id: `e:m:${g.id}:${m.groupId}`,
          source: `group:${g.id}`,
          target: `group:${m.groupId}`,
          kind: 'member',
          inCycle: cycle.cycleEdgeKeys.has(`${g.id}->${m.groupId}`),
        });
      } else if (m.kind === 'builtin') {
        usedBuiltins.add(m.target);
        edges.push({
          id: `e:mb:${g.id}:${m.target}`,
          source: `group:${g.id}`,
          target: `builtin:${m.target}`,
          kind: 'member',
        });
      }
    }

    if (g.dialer?.kind === 'group' && groupIds.has(g.dialer.groupId)) {
      edges.push({
        id: `e:d:${g.id}:${g.dialer.groupId}`,
        source: `group:${g.id}`,
        target: `group:${g.dialer.groupId}`,
        kind: 'dialer',
        inCycle: cycle.cycleEdgeKeys.has(`${g.id}->${g.dialer.groupId}:dialer`),
      });
    }
  }

  for (const rs of ir.ruleSets) {
    if (!rs.enabled) continue;
    nodes.push({
      id: `ruleset:${rs.id}`,
      kind: 'ruleset',
      label: rs.name,
    });
    const targetId =
      rs.target.kind === 'builtin' ? `builtin:${rs.target.target}` : `group:${rs.target.groupId}`;
    if (rs.target.kind === 'builtin') {
      usedBuiltins.add(rs.target.target);
    }
    edges.push({
      id: `e:r:${rs.id}`,
      source: `ruleset:${rs.id}`,
      target: targetId,
      kind: 'rule',
    });
  }

  if (ir.finalTarget.kind === 'builtin') {
    usedBuiltins.add(ir.finalTarget.target);
  }

  for (const b of usedBuiltins) {
    nodes.push({
      id: `builtin:${b}`,
      kind: 'builtin',
      label: b,
    });
  }

  return { nodes, edges };
}

export interface GroupReferenceSummary {
  memberInGroups: string[];
  dialerInGroups: string[];
  ruleSets: string[];
  customRules: string[];
  isDnsProxy: boolean;
  isFinalTarget: boolean;
  totalCount: number;
}

export function findGroupReferences(ir: TemplateIRv1, groupId: string): GroupReferenceSummary {
  const memberInGroups = ir.groups
    .filter(
      (g) => g.id !== groupId && g.members.some((m) => m.kind === 'group' && m.groupId === groupId),
    )
    .map((g) => g.name);
  const dialerInGroups = ir.groups
    .filter((g) => g.id !== groupId && g.dialer?.kind === 'group' && g.dialer.groupId === groupId)
    .map((g) => g.name);
  const ruleSets = ir.ruleSets
    .filter((rs) => rs.target.kind === 'group' && rs.target.groupId === groupId)
    .map((rs) => rs.name);
  const customRules = ir.customRules
    .filter((r) => r.target.kind === 'group' && r.target.groupId === groupId)
    .map((r) => `${r.type},${r.value}`);
  const isDnsProxy = ir.dns.dnsProxyGroupId === groupId;
  const isFinalTarget = ir.finalTarget.kind === 'group' && ir.finalTarget.groupId === groupId;

  return {
    memberInGroups,
    dialerInGroups,
    ruleSets,
    customRules,
    isDnsProxy,
    isFinalTarget,
    totalCount:
      memberInGroups.length +
      dialerInGroups.length +
      ruleSets.length +
      customRules.length +
      (isDnsProxy ? 1 : 0) +
      (isFinalTarget ? 1 : 0),
  };
}
