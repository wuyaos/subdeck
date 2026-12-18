import type {
  Diagnostic,
  InPlaceCleaningConfig,
  NodeHealthDto,
  ProxyNode,
  QueryOverrides,
  RuleMirror,
  TemplateIRv1,
} from '@subdeck/shared';
import {
  applyVirtualNodePoolFilter,
  runInPlaceCleaning,
  type VirtualPoolFilterSpec,
} from '../../pipeline/in-place-cleaning';
import { runNodePipeline } from '../../pipeline/run-pipeline';
import { applyChainProxyCloning } from '../chain-clone';
import { analyzeGroupDag, validateGroupReferences } from '../dag';
import { runEmptyGroupGuard } from '../empty-guard';
import { resolveGroupDisplayNames } from '../group-names';
import { expandRelayGroups } from '../relay';
import { applyThresholdFolding } from '../threshold';
import { buildTopologyGraph } from '../topology';
import type { ResolvedCompilePlan, ResolvedGroup, ResolvedProxyNode } from '../types';
import {
  applyQueryOverrides,
  collectPrunedGroups,
  rewriteTargetsAfterPruning,
} from './group-expand';
import {
  computeTransitiveHitCounts,
  filterIsolatedLandingNodes,
  resolveInitialGroupMembers,
} from './quality-filter';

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
  cleaningConfig?: InPlaceCleaningConfig;
  poolFilter?: VirtualPoolFilterSpec;
}): ResolvedCompilePlan {
  const ir = applyQueryOverrides(params.ir, params.queryOverrides);
  const diagnostics: Diagnostic[] = [];

  // Stage 2: Mutually exclusive cleaning path (global `cleaning_config` vs legacy template `nodePipeline`)
  const cleaningSource: 'global' | 'template' = params.cleaningConfig ? 'global' : 'template';
  let survivingNodes: ResolvedProxyNode[];
  let inputNodeCount = params.nodes.length;
  let filteredOutCount = 0;
  let dedupedCount = 0;

  if (params.cleaningConfig) {
    const cleaned = runInPlaceCleaning(params.nodes, params.cleaningConfig, params.nodeHealthMap);
    diagnostics.push(...cleaned.diagnostics);
    inputNodeCount = cleaned.inputNodeCount;
    filteredOutCount = cleaned.filteredOutCount;
    dedupedCount = cleaned.dedupedCount;
    if (params.poolFilter) {
      const pooled = applyVirtualNodePoolFilter(
        cleaned.available,
        params.poolFilter,
        params.nodeHealthMap,
      );
      diagnostics.push(...pooled.diagnostics);
      filteredOutCount += cleaned.available.length - pooled.nodes.length;
      survivingNodes = pooled.nodes;
    } else {
      survivingNodes = cleaned.available;
    }
  } else {
    const pipelineResult = runNodePipeline(params.nodes, ir.nodePipeline, params.nodeHealthMap);
    diagnostics.push(...pipelineResult.diagnostics);
    inputNodeCount = pipelineResult.inputNodeCount;
    filteredOutCount = pipelineResult.filteredOutCount;
    dedupedCount = pipelineResult.dedupedCount;
    survivingNodes = pipelineResult.nodes;
  }
  const pipelineResult = { inputNodeCount, filteredOutCount, dedupedCount };
  const nodeIds = new Set(survivingNodes.map((n) => n.id));

  // Expand first-class relay groups into [entryGroup, landingExitGroup]
  const expanded = expandRelayGroups(ir, survivingNodes, params.nodeHealthMap);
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

  const prunedGroups = collectPrunedGroups(
    thresholdResult.foldedGroupRedirect,
    emptyGuardResult.prunedGroupIds,
    expanded,
    expandedGroupById,
  );

  const rewritten = rewriteTargetsAfterPruning(
    ir,
    thresholdResult.foldedGroupRedirect,
    emptyGuardResult.prunedGroupIds,
  );
  const { finalTarget, dnsProxyGroupId, ruleSets, customRules } = rewritten;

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

  const emittedNodes = filterIsolatedLandingNodes(
    cloneResult.nodes,
    survivingGroups,
    membersByGroupId,
    expanded.isolatedLandingNodeIds,
  );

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
    cleaningSource,
    ...(params.cleaningConfig ? { cleaningConfig: params.cleaningConfig } : {}),
    inputNodes: params.nodes,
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
