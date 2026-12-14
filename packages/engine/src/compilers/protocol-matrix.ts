import type { Diagnostic, TargetRef } from '@subdeck/shared';
import { rewriteTargetRef, runEmptyGroupGuard } from '../graph/empty-guard';
import type { ResolvedCompilePlan, ResolvedGroup, ResolvedGroupMember } from '../graph/types';
import type { CompilerPlugin } from './types';

function computeHits(groups: readonly ResolvedGroup[]): void {
  const groupById = new Map(groups.map((g) => [g.spec.id, g]));
  const memo = new Map<string, number>();
  const visiting = new Set<string>();

  function count(id: string): number {
    if (memo.has(id)) return memo.get(id)!;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const g = groupById.get(id);
    if (!g) return 0;
    let total = 0;
    for (const m of g.members) {
      if (m.kind === 'node') total += 1;
      else if (m.kind === 'group') total += count(m.groupId);
    }
    visiting.delete(id);
    memo.set(id, total);
    g.totalHitCount = total;
    return total;
  }

  for (const g of groups) {
    count(g.spec.id);
  }
}

/**
 * Stage 4: Filter out nodes whose protocol or transport isn't supported by the target client,
 * emitting `NODE_PROTOCOL_UNSUPPORTED` (`warn`), and re-run the Empty-Group Guard so no
 * emitted group can ever become empty.
 */
export function filterPlanByProtocolMatrix(
  plan: ResolvedCompilePlan,
  compiler: CompilerPlugin,
): ResolvedCompilePlan {
  const extraDiagnostics: Diagnostic[] = [];
  const removedNodeIds = new Set<string>();
  const survivingNodes = [];

  for (const node of plan.nodes) {
    const protocolOk = compiler.supportedProtocols.has(node.protocol);
    const transportType = node.transport?.type;
    const transportOk =
      !transportType ||
      !compiler.unsupportedTransports ||
      !compiler.unsupportedTransports.has(transportType);

    if (!protocolOk || !transportOk) {
      removedNodeIds.add(node.id);
      extraDiagnostics.push({
        code: 'NODE_PROTOCOL_UNSUPPORTED',
        severity: 'warn',
        stage: 'compile',
        entityType: 'node',
        entityId: node.id,
        message: `Node "${node.name}" (${node.protocol}${transportType ? `/${transportType}` : ''}) is unsupported by ${compiler.displayName} and was omitted.`,
      });
      continue;
    }

    survivingNodes.push(node);
  }

  if (removedNodeIds.size === 0) {
    return plan;
  }

  const membersByGroupId = new Map<string, ResolvedGroupMember[]>();
  const displayNames = new Map<string, string>();
  const metaByGroupId = new Map<
    string,
    { editorKind?: 'group' | 'relay-entry' | 'relay-exit'; editorId?: string }
  >();
  const relayEntryToExitId = new Map<string, string>();
  for (const g of plan.groups) {
    displayNames.set(g.spec.id, g.displayName);
    metaByGroupId.set(g.spec.id, { editorKind: g.editorKind, editorId: g.editorId });
    if (g.editorKind === 'relay-exit' && g.editorId) {
      relayEntryToExitId.set(g.editorId, g.spec.id);
    }
    membersByGroupId.set(
      g.spec.id,
      g.members.filter((m) => !(m.kind === 'node' && removedNodeIds.has(m.nodeId))),
    );
  }

  const guardRes = runEmptyGroupGuard(
    plan.groups.map((g) => g.spec),
    membersByGroupId,
    [],
    {
      pruneWhenEmptyIds: plan.pruneWhenEmptyIds,
      relayEntryToExitId,
    },
  );
  extraDiagnostics.push(...guardRes.diagnostics);

  const emptyRedirect = new Map<string, string>();
  let finalTarget: TargetRef = plan.finalTarget;
  if (finalTarget.kind === 'group' && guardRes.prunedGroupIds.has(finalTarget.groupId)) {
    finalTarget = { kind: 'builtin', target: 'DIRECT' };
  }

  const dnsProxyGroupId =
    plan.dnsProxyGroupId && guardRes.prunedGroupIds.has(plan.dnsProxyGroupId)
      ? null
      : plan.dnsProxyGroupId;

  const ruleSets = plan.ruleSets.map((rs) => ({
    ...rs,
    target: rewriteTargetRef(rs.target, emptyRedirect, guardRes.prunedGroupIds, finalTarget),
  }));

  const customRules = plan.customRules.map((rule) => ({
    ...rule,
    target: rewriteTargetRef(rule.target, emptyRedirect, guardRes.prunedGroupIds, finalTarget),
  }));

  const survivingGroups: ResolvedGroup[] = guardRes.survivingGroups.map((spec) => {
    const meta = metaByGroupId.get(spec.id);
    return {
      spec,
      displayName: displayNames.get(spec.id) ?? spec.name,
      members: guardRes.membersByGroupId.get(spec.id) ?? [],
      totalHitCount: 0,
      ...(meta?.editorKind ? { editorKind: meta.editorKind } : {}),
      ...(meta?.editorId ? { editorId: meta.editorId } : {}),
    };
  });
  computeHits(survivingGroups);

  const extraPruned = Array.from(guardRes.prunedGroupIds).map((id) => {
    const meta = metaByGroupId.get(id);
    return {
      id,
      editorKind: meta?.editorKind ?? 'group',
      editorId: meta?.editorId ?? id,
      name: displayNames.get(id) ?? id,
      reason: `所选节点不被 ${compiler.displayName} 支持，策略组已无可用成员并自动清理`,
    };
  });

  const nodeById = new Map(survivingNodes.map((n) => [n.id, n]));
  const groupById = new Map(survivingGroups.map((g) => [g.spec.id, g]));

  return {
    ...plan,
    nodes: survivingNodes,
    nodeById,
    groups: survivingGroups,
    groupById,
    ruleSets,
    customRules,
    finalTarget,
    dnsProxyGroupId,
    diagnostics: [...plan.diagnostics, ...extraDiagnostics],
    prunedGroups: [...plan.prunedGroups, ...extraPruned],
    stats: {
      ...plan.stats,
      survivingNodeCount: survivingNodes.filter((n) => !n.isChainedClone).length,
      emittedGroupCount: survivingGroups.length,
      prunedGroupCount: plan.stats.prunedGroupCount + guardRes.prunedCount,
    },
  };
}
