import type { Diagnostic, NodeHealthDto, ProxyGroupSpec, ProxyNode } from '@subdeck/shared';
import { diversifyFallbackByExitIp, matchNodesWithHealth, sortNodesByQuality } from '../matcher';
import type { GroupEditorMeta } from '../relay';
import type { ResolvedGroupMember, ResolvedProxyNode } from '../types';

export function resolveInitialGroupMembers(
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
        const sorted = sortNodesByQuality(matchedRaw, nodeHealthMap, group.qualitySort);
        const matched =
          group.type === 'fallback' && group.qualitySort?.enabled
            ? diversifyFallbackByExitIp(sorted, nodeHealthMap)
            : sorted;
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

export function computeTransitiveHitCounts(
  groups: readonly ProxyGroupSpec[],
  membersByGroupId: ReadonlyMap<string, ResolvedGroupMember[]>,
): Map<string, number> {
  const counts = new Map<string, number>();
  const visiting = new Set<string>();

  function countGroup(groupId: string): number {
    const cached = counts.get(groupId);
    if (cached !== undefined) return cached;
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
 * Omit unreferenced isolated landing nodes from emitted proxies/outbounds so residential nodes
 * don't leak into client GLOBAL selectors when `isolateLandingNodes` is enabled.
 */
export function filterIsolatedLandingNodes(
  nodes: ResolvedProxyNode[],
  survivingGroups: readonly ProxyGroupSpec[],
  membersByGroupId: ReadonlyMap<string, ResolvedGroupMember[]>,
  isolatedLandingNodeIds: ReadonlySet<string>,
): ResolvedProxyNode[] {
  if (isolatedLandingNodeIds.size === 0) return nodes;
  const referencedNodeIds = new Set<string>();
  for (const g of survivingGroups) {
    if (g.dialer?.kind === 'node') {
      referencedNodeIds.add(g.dialer.nodeId);
    }
    for (const m of membersByGroupId.get(g.id) ?? []) {
      if (m.kind === 'node') referencedNodeIds.add(m.nodeId);
    }
  }
  return nodes.filter((n) => !isolatedLandingNodeIds.has(n.id) || referencedNodeIds.has(n.id));
}
