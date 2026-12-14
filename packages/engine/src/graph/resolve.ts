import type {
  ClientViewPrunedGroup,
  Diagnostic,
  NodeHealthDto,
  ProxyGroupSpec,
  ProxyNode,
  QueryOverrides,
  RuleMirror,
  TargetRef,
  TemplateIRv1,
} from '@subdeck/shared';
import { runNodePipeline } from '../pipeline/run-pipeline';
import { applyChainProxyCloning } from './chain-clone';
import { analyzeGroupDag, validateGroupReferences } from './dag';
import { rewriteTargetRef, runEmptyGroupGuard } from './empty-guard';
import { resolveGroupDisplayNames } from './group-names';
import { matchNodesWithHealth, sortNodesByQuality } from './matcher';
import { expandRelayGroups, type GroupEditorMeta } from './relay';
import { applyThresholdFolding } from './threshold';
import { buildTopologyGraph } from './topology';
import type {
  ResolvedCompilePlan,
  ResolvedGroup,
  ResolvedGroupMember,
  ResolvedProxyNode,
} from './types';

function applyQueryOverrides(ir: TemplateIRv1, overrides?: QueryOverrides): TemplateIRv1 {
  if (!overrides) return ir;
  return {
    ...ir,
    dns: {
      ...ir.dns,
      ...(overrides.ipv6 !== undefined ? { ipv6: overrides.ipv6 } : {}),
    },
    groupDefaults: {
      ...ir.groupDefaults,
      ...(overrides.threshold !== undefined ? { weakRegionThreshold: overrides.threshold } : {}),
      ...(overrides.groupEmoji !== undefined ? { groupEmoji: overrides.groupEmoji } : {}),
    },
    clientBase: {
      ...ir.clientBase,
      ...(overrides.full !== undefined ? { fullConfig: overrides.full } : {}),
    },
  };
}

function resolveInitialGroupMembers(
  groups: readonly ProxyGroupSpec[],
  nodes: readonly ProxyNode[],
  brokenMemberEdges: ReadonlySet<string>,
  isolatedLandingNodeIds: ReadonlySet<string>,
  metaByGroupId: ReadonlyMap<string, GroupEditorMeta>,
  nodeHealthMap: ReadonlyMap<string, NodeHealthDto> | undefined,
  diagnostics: Diagnostic[],
): Map<string, ResolvedGroupMember[]> {
  const groupIds = new Set(groups.map((g) => g.id));
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const result = new Map<string, ResolvedGroupMember[]>();

  for (const group of groups) {
    const members: ResolvedGroupMember[] = [];
    const seenNodeIds = new Set<string>();
    const seenGroupIds = new Set<string>();
    const seenBuiltins = new Set<string>();
    const editorKind = metaByGroupId.get(group.id)?.editorKind;
    const excludeIsolated = editorKind !== 'relay-exit' && isolatedLandingNodeIds.size > 0;

    for (const m of group.members) {
      if (m.kind === 'builtin') {
        if (!seenBuiltins.has(m.target)) {
          seenBuiltins.add(m.target);
          members.push({ kind: 'builtin', target: m.target });
        }
      } else if (m.kind === 'group') {
        if (
          groupIds.has(m.groupId) &&
          !brokenMemberEdges.has(`${group.id}->${m.groupId}`) &&
          !seenGroupIds.has(m.groupId)
        ) {
          seenGroupIds.add(m.groupId);
          members.push({ kind: 'group', groupId: m.groupId });
        }
      } else if (m.kind === 'node') {
        if (nodeById.has(m.nodeId) && !seenNodeIds.has(m.nodeId)) {
          seenNodeIds.add(m.nodeId);
          members.push({ kind: 'node', nodeId: m.nodeId });
        }
      } else if (m.kind === 'dynamic') {
        const { nodes: matchedRaw, degradedStep } = matchNodesWithHealth(
          nodes,
          m.matcher,
          nodeHealthMap,
        );
        if (degradedStep > 0) {
          diagnostics.push({
            code: 'QUALITY_FILTER_DEGRADED',
            severity: 'info',
            stage: 'graph',
            entityType: 'group',
            entityId: group.id,
            message: `Group "${group.name}" relaxed quality filters to step ${degradedStep} to keep at least ${m.matcher.minSurvivingNodes ?? 2} surviving nodes.`,
          });
        }
        const matched = sortNodesByQuality(matchedRaw, nodeHealthMap, group.qualitySort);
        for (const mn of matched) {
          if (excludeIsolated && isolatedLandingNodeIds.has(mn.id)) continue;
          if (!seenNodeIds.has(mn.id)) {
            seenNodeIds.add(mn.id);
            members.push({ kind: 'node', nodeId: mn.id });
          }
        }
      }
    }

    result.set(group.id, members);
  }

  return result;
}

function computeTransitiveHitCounts(
  groups: readonly ProxyGroupSpec[],
  membersByGroupId: ReadonlyMap<string, ResolvedGroupMember[]>,
): Map<string, number> {
  const counts = new Map<string, number>();
  const visiting = new Set<string>();

  function countGroup(groupId: string): number {
    if (counts.has(groupId)) return counts.get(groupId)!;
    if (visiting.has(groupId)) return 0;
    visiting.add(groupId);

    const members = membersByGroupId.get(groupId) ?? [];
    let total = 0;
    for (const m of members) {
      if (m.kind === 'node') total += 1;
      else if (m.kind === 'group') total += countGroup(m.groupId);
    }

    visiting.delete(groupId);
    counts.set(groupId, total);
    return total;
  }

  for (const g of groups) {
    countGroup(g.id);
  }

  return counts;
}

/**
 * Run Stage 2 (Node Pipeline) + Stage 3 (Graph Resolution, DAG Check, Threshold Folding,
 * Empty-Group Guard, Group Display Names, Chain-Proxy Virtual Node Cloning, and Topology).
 */
export function resolveTemplateGraph(params: {
  ir: TemplateIRv1;
  nodes: readonly ProxyNode[];
  mode: 'validate' | 'preview' | 'distribute';
  queryOverrides?: QueryOverrides;
  publicBaseUrl?: string;
  ruleMirror?: RuleMirror;
  ruleMirrorProxyPrefix?: string | null;
  nodeHealthMap?: ReadonlyMap<string, NodeHealthDto>;
}): ResolvedCompilePlan {
  const ir = applyQueryOverrides(params.ir, params.queryOverrides);
  const diagnostics: Diagnostic[] = [];

  // Stage 2: Node Pipeline
  const pipelineResult = runNodePipeline(params.nodes, ir.nodePipeline, params.nodeHealthMap);
  diagnostics.push(...pipelineResult.diagnostics);

  const survivingNodes: ResolvedProxyNode[] = pipelineResult.nodes;
  const nodeIds = new Set(survivingNodes.map((n) => n.id));

  // Expand first-class relay groups into [entryGroup, landingExitGroup]
  const expanded = expandRelayGroups(ir, survivingNodes);
  const expandedIr: TemplateIRv1 = {
    ...ir,
    groups: expanded.effectiveGroups,
  };
  const expandedGroupById = new Map(expanded.effectiveGroups.map((g) => [g.id, g]));

  // Stage 3.1: Reference Integrity
  diagnostics.push(...validateGroupReferences(expandedIr, nodeIds));

  // Stage 3.2: Unified 3-color DFS DAG check over member ∪ dialer
  const dag = analyzeGroupDag(expanded.effectiveGroups, params.mode, survivingNodes);
  diagnostics.push(...dag.diagnostics);

  // Stage 3.3: Resolve dynamic matchers + static refs (excluding isolated landing nodes from normal groups)
  let membersByGroupId = resolveInitialGroupMembers(
    expanded.effectiveGroups,
    survivingNodes,
    dag.brokenMemberEdges,
    expanded.isolatedLandingNodeIds,
    expanded.metaByGroupId,
    params.nodeHealthMap,
    diagnostics,
  );

  // Stage 3.4: weakRegionThreshold folding
  const thresholdResult = applyThresholdFolding(
    expanded.effectiveGroups,
    membersByGroupId,
    ir.groupDefaults.weakRegionThreshold,
  );
  diagnostics.push(...thresholdResult.diagnostics);
  membersByGroupId = thresholdResult.membersByGroupId;

  // Stage 3.5: Bottom-up Empty-Group Guard
  const emptyGuardResult = runEmptyGroupGuard(
    thresholdResult.survivingGroups,
    membersByGroupId,
    dag.bottomUpOrder,
    {
      pruneWhenEmptyIds: expanded.pruneWhenEmptyIds,
      relayExitToEntryId: expanded.relayExitToEntryId,
      relayEntryToExitId: expanded.relayEntryToExitId,
    },
  );
  diagnostics.push(...emptyGuardResult.diagnostics);
  membersByGroupId = emptyGuardResult.membersByGroupId;

  const survivingGroups = emptyGuardResult.survivingGroups;
  const prunedOrFoldedIds = new Set<string>([
    ...thresholdResult.foldedGroupRedirect.keys(),
    ...emptyGuardResult.prunedGroupIds,
  ]);

  const prunedGroups: ClientViewPrunedGroup[] = [];
  for (const [foldedId, sinkId] of thresholdResult.foldedGroupRedirect.entries()) {
    const meta = expanded.metaByGroupId.get(foldedId);
    const grp = expandedGroupById.get(foldedId);
    const sinkGrp = expandedGroupById.get(sinkId);
    prunedGroups.push({
      id: foldedId,
      editorKind: meta?.editorKind ?? 'group',
      editorId: meta?.editorId ?? foldedId,
      name: grp?.name ?? foldedId,
      reason: `节点数少于阈值，已并入 ${sinkGrp?.name ?? sinkId}`,
    });
  }
  for (const prunedId of emptyGuardResult.prunedGroupIds) {
    const meta = expanded.metaByGroupId.get(prunedId);
    const grp = expandedGroupById.get(prunedId);
    prunedGroups.push({
      id: prunedId,
      editorKind: meta?.editorKind ?? 'group',
      editorId: meta?.editorId ?? prunedId,
      name: grp?.name ?? prunedId,
      reason: meta?.editorKind?.startsWith('relay')
        ? '前置中转入口或落地节点为空，已自动清理'
        : '0 个可用成员，已自动清理',
    });
  }

  // Rewrite finalTarget, dnsProxyGroupId, ruleSets, customRules
  let finalTarget: TargetRef = ir.finalTarget;
  if (finalTarget.kind === 'group') {
    const redirected =
      thresholdResult.foldedGroupRedirect.get(finalTarget.groupId) ?? finalTarget.groupId;
    finalTarget = emptyGuardResult.prunedGroupIds.has(redirected)
      ? { kind: 'builtin', target: 'DIRECT' }
      : { kind: 'group', groupId: redirected };
  }

  let dnsProxyGroupId = ir.dns.dnsProxyGroupId;
  if (dnsProxyGroupId) {
    const redirected = thresholdResult.foldedGroupRedirect.get(dnsProxyGroupId) ?? dnsProxyGroupId;
    dnsProxyGroupId = emptyGuardResult.prunedGroupIds.has(redirected) ? null : redirected;
  }

  const ruleSets = ir.ruleSets.map((rs) => ({
    ...rs,
    target: rewriteTargetRef(
      rs.target,
      thresholdResult.foldedGroupRedirect,
      emptyGuardResult.prunedGroupIds,
      finalTarget,
    ),
  }));

  const customRules = ir.customRules.map((rule) => ({
    ...rule,
    target: rewriteTargetRef(
      rule.target,
      thresholdResult.foldedGroupRedirect,
      emptyGuardResult.prunedGroupIds,
      finalTarget,
    ),
  }));

  // Stage 3.6: Group Display Name Resolution (groupEmoji=true|false)
  const displayNames = resolveGroupDisplayNames(survivingGroups, ir.groupDefaults.groupEmoji);

  // Stage 3.7: Chain-Proxy Virtual Node Cloning
  const cloneResult = applyChainProxyCloning(
    survivingGroups,
    survivingNodes,
    membersByGroupId,
    displayNames,
    dag.brokenDialerGroupIds,
    prunedOrFoldedIds,
  );
  diagnostics.push(...cloneResult.diagnostics);
  membersByGroupId = cloneResult.membersByGroupId;

  // Omit unreferenced isolated landing nodes from emitted proxies/outbounds so residential nodes
  // don't leak into client GLOBAL selectors when `isolateLandingNodes` is enabled.
  let emittedNodes = cloneResult.nodes;
  if (expanded.isolatedLandingNodeIds.size > 0) {
    const referencedNodeIds = new Set<string>();
    for (const g of survivingGroups) {
      if (g.dialer?.kind === 'node') {
        referencedNodeIds.add(g.dialer.nodeId);
      }
      for (const m of membersByGroupId.get(g.id) ?? []) {
        if (m.kind === 'node') referencedNodeIds.add(m.nodeId);
      }
    }
    emittedNodes = cloneResult.nodes.filter(
      (n) => !expanded.isolatedLandingNodeIds.has(n.id) || referencedNodeIds.has(n.id),
    );
  }

  const hitCounts = computeTransitiveHitCounts(survivingGroups, membersByGroupId);

  const resolvedGroups: ResolvedGroup[] = survivingGroups.map((spec) => {
    const meta = expanded.metaByGroupId.get(spec.id);
    return {
      spec,
      displayName: displayNames.get(spec.id) ?? spec.name,
      members: membersByGroupId.get(spec.id) ?? [],
      totalHitCount: hitCounts.get(spec.id) ?? 0,
      ...(meta?.editorKind ? { editorKind: meta.editorKind } : {}),
      ...(meta?.editorId ? { editorId: meta.editorId } : {}),
    };
  });

  const nodeById = new Map(emittedNodes.map((n) => [n.id, n]));
  const groupById = new Map(resolvedGroups.map((g) => [g.spec.id, g]));

  const topology = buildTopologyGraph({
    nodes: emittedNodes,
    groups: resolvedGroups,
    ruleSets,
    cycleNodeIds: dag.cycleNodeIds,
    cycleEdgeIds: dag.cycleEdgeIds,
  });

  const effectiveRuleMirror = params.queryOverrides?.ruleMirror ?? params.ruleMirror;

  return {
    ir,
    mode: params.mode,
    ...(params.queryOverrides?.platform ? { platform: params.queryOverrides.platform } : {}),
    ...(params.publicBaseUrl ? { publicBaseUrl: params.publicBaseUrl } : {}),
    ...(effectiveRuleMirror ? { ruleMirror: effectiveRuleMirror } : {}),
    ...(params.ruleMirrorProxyPrefix !== undefined
      ? { ruleMirrorProxyPrefix: params.ruleMirrorProxyPrefix }
      : {}),
    ...(params.nodeHealthMap ? { nodeHealthMap: params.nodeHealthMap } : {}),
    nodes: emittedNodes,
    nodeById,
    groups: resolvedGroups,
    groupById,
    ruleSets,
    customRules,
    finalTarget,
    dnsProxyGroupId,
    diagnostics,
    topology,
    prunedGroups,
    pruneWhenEmptyIds: expanded.pruneWhenEmptyIds,
    stats: {
      inputNodeCount: pipelineResult.inputNodeCount,
      survivingNodeCount: survivingNodes.length,
      filteredOutCount: pipelineResult.filteredOutCount,
      dedupedCount: pipelineResult.dedupedCount,
      emittedGroupCount: resolvedGroups.length,
      foldedGroupCount: thresholdResult.foldedCount,
      prunedGroupCount: emptyGuardResult.prunedCount,
      chainedVirtualNodeCount: cloneResult.chainedVirtualNodeCount,
      ruleSetCount: ruleSets.filter((r) => r.enabled).length,
      customRuleCount: customRules.filter((r) => r.enabled).length,
    },
  };
}
