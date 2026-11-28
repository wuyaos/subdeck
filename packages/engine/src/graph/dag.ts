import type { Diagnostic, ProxyGroupSpec, ProxyNode, TemplateIRv1 } from '@subdeck/shared';

export interface GraphEdgeRef {
  id: string;
  from: string;
  to: string;
  kind: 'member' | 'dialer';
}

export interface DagAnalysisResult {
  diagnostics: Diagnostic[];
  cycleNodeIds: Set<string>;
  cycleEdgeIds: Set<string>;
  brokenMemberEdges: Set<string>; // key `${from}->${to}`
  brokenDialerGroupIds: Set<string>;
  bottomUpOrder: string[];
}

export function validateGroupReferences(
  ir: TemplateIRv1,
  nodeIds: ReadonlySet<string>,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const groupIds = new Set(ir.groups.map((g) => g.id));

  for (const group of ir.groups) {
    for (const member of group.members) {
      if (member.kind === 'group' && !groupIds.has(member.groupId)) {
        diagnostics.push({
          code: 'BROKEN_GROUP_REF',
          severity: 'error',
          stage: 'graph',
          entityType: 'group',
          entityId: group.id,
          message: `Group "${group.name}" references missing member group "${member.groupId}".`,
        });
      } else if (member.kind === 'node' && !nodeIds.has(member.nodeId) && nodeIds.size > 0) {
        diagnostics.push({
          code: 'BROKEN_GROUP_REF',
          severity: 'warn',
          stage: 'graph',
          entityType: 'group',
          entityId: group.id,
          message: `Group "${group.name}" pins missing node "${member.nodeId}".`,
        });
      }
    }

    if (group.dialer?.kind === 'group' && !groupIds.has(group.dialer.groupId)) {
      diagnostics.push({
        code: 'BROKEN_GROUP_REF',
        severity: 'error',
        stage: 'graph',
        entityType: 'group',
        entityId: group.id,
        message: `Group "${group.name}" dialer references missing group "${group.dialer.groupId}".`,
      });
    }
  }

  for (const rs of ir.ruleSets) {
    if (rs.enabled && rs.target.kind === 'group' && !groupIds.has(rs.target.groupId)) {
      diagnostics.push({
        code: 'BROKEN_GROUP_REF',
        severity: 'error',
        stage: 'graph',
        entityType: 'ruleset',
        entityId: rs.id,
        message: `Rule-set "${rs.name}" targets missing group "${rs.target.groupId}".`,
      });
    }
  }

  for (const rule of ir.customRules) {
    if (rule.enabled && rule.target.kind === 'group' && !groupIds.has(rule.target.groupId)) {
      diagnostics.push({
        code: 'BROKEN_GROUP_REF',
        severity: 'error',
        stage: 'graph',
        entityType: 'rule',
        entityId: rule.id,
        message: `Custom rule "${rule.type},${rule.value}" targets missing group "${rule.target.groupId}".`,
      });
    }
  }

  if (ir.dns.dnsProxyGroupId && !groupIds.has(ir.dns.dnsProxyGroupId)) {
    diagnostics.push({
      code: 'BROKEN_GROUP_REF',
      severity: 'error',
      stage: 'graph',
      entityType: 'dns',
      entityId: ir.dns.dnsProxyGroupId,
      message: `DNS proxy group "${ir.dns.dnsProxyGroupId}" does not exist.`,
    });
  }

  if (ir.finalTarget.kind === 'group' && !groupIds.has(ir.finalTarget.groupId)) {
    diagnostics.push({
      code: 'BROKEN_GROUP_REF',
      severity: 'error',
      stage: 'graph',
      entityType: 'group',
      entityId: ir.finalTarget.groupId,
      message: `Final target group "${ir.finalTarget.groupId}" does not exist.`,
    });
  }

  return diagnostics;
}

/**
 * Unified 3-color DFS DAG cycle check over `member ∪ dialer` edges.
 * - `validate` / `preview`: emits `CHAIN_CYCLE_DETECTED` (`error`)
 * - `distribute`: breaks back-edges (`dialer` first, then `member`) & emits `CHAIN_CYCLE_BROKEN` (`warn`)
 */
export function analyzeGroupDag(
  groups: readonly ProxyGroupSpec[],
  mode: 'validate' | 'preview' | 'distribute',
  _nodes?: readonly ProxyNode[],
): DagAnalysisResult {
  const groupIds = new Set(groups.map((g) => g.id));
  const adj = new Map<string, GraphEdgeRef[]>();

  for (const g of groups) {
    const edges: GraphEdgeRef[] = [];
    // Put dialer edge first or inspect both; when breaking we prefer breaking dialer back-edges
    if (g.dialer?.kind === 'group' && groupIds.has(g.dialer.groupId)) {
      edges.push({
        id: `dialer:${g.id}->${g.dialer.groupId}`,
        from: g.id,
        to: g.dialer.groupId,
        kind: 'dialer',
      });
    }
    for (const m of g.members) {
      if (m.kind === 'group' && groupIds.has(m.groupId)) {
        edges.push({
          id: `member:${g.id}->${m.groupId}`,
          from: g.id,
          to: m.groupId,
          kind: 'member',
        });
      }
    }
    adj.set(g.id, edges);
  }

  // 0 = UNVISITED, 1 = VISITING, 2 = VISITED
  const color = new Map<string, 0 | 1 | 2>();
  for (const g of groups) color.set(g.id, 0);

  const stack: string[] = [];
  const edgeStack: GraphEdgeRef[] = [];
  const diagnostics: Diagnostic[] = [];
  const cycleNodeIds = new Set<string>();
  const cycleEdgeIds = new Set<string>();
  const brokenMemberEdges = new Set<string>();
  const brokenDialerGroupIds = new Set<string>();
  const bottomUpOrder: string[] = [];
  const reportedCycleKeys = new Set<string>();

  function dfs(u: string): void {
    color.set(u, 1);
    stack.push(u);

    const edges = adj.get(u) ?? [];
    for (const edge of edges) {
      const v = edge.to;
      const vColor = color.get(v) ?? 0;

      if (vColor === 1) {
        // Found cycle from v back to v
        const startIdx = stack.indexOf(v);
        const cyclePath = [...stack.slice(startIdx), v];
        const cycleEdges = [...edgeStack.slice(startIdx), edge];

        for (const nid of cyclePath) cycleNodeIds.add(nid);
        for (const ce of cycleEdges) cycleEdgeIds.add(ce.id);

        const cycleKey = cyclePath.join('->');
        if (!reportedCycleKeys.has(cycleKey)) {
          reportedCycleKeys.add(cycleKey);

          if (mode === 'distribute') {
            // Break dialer edge in cycle if present, else break this back-edge
            const dialerEdgeInCycle = cycleEdges.find((ce) => ce.kind === 'dialer');
            const edgeToBreak = dialerEdgeInCycle ?? edge;
            if (edgeToBreak.kind === 'dialer') {
              brokenDialerGroupIds.add(edgeToBreak.from);
            } else {
              brokenMemberEdges.add(`${edgeToBreak.from}->${edgeToBreak.to}`);
            }

            diagnostics.push({
              code: 'CHAIN_CYCLE_BROKEN',
              severity: 'warn',
              stage: 'graph',
              entityType: 'group',
              entityId: edgeToBreak.from,
              message: `Broke ${edgeToBreak.kind} cycle edge "${edgeToBreak.from} -> ${edgeToBreak.to}" in cycle [${cycleKey}].`,
              hint: 'Remove the circular group or dialer reference in the template.',
            });
          } else {
            diagnostics.push({
              code: 'CHAIN_CYCLE_DETECTED',
              severity: 'error',
              stage: 'graph',
              entityType: 'group',
              entityId: u,
              message: `Detected group/dialer cycle: ${cycleKey}.`,
              hint: 'Break the circular reference between member groups and dialer chains.',
            });
          }
        }
      } else if (vColor === 0) {
        edgeStack.push(edge);
        dfs(v);
        edgeStack.pop();
      }
    }

    stack.pop();
    color.set(u, 2);
    bottomUpOrder.push(u);
  }

  for (const g of groups) {
    if (color.get(g.id) === 0) {
      dfs(g.id);
    }
  }

  return {
    diagnostics,
    cycleNodeIds,
    cycleEdgeIds,
    brokenMemberEdges,
    brokenDialerGroupIds,
    bottomUpOrder,
  };
}
