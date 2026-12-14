import type { Diagnostic, ProxyGroupSpec } from '@subdeck/shared';
import type { ResolvedGroupMember } from './types';

export interface ThresholdFoldResult {
  survivingGroups: ProxyGroupSpec[];
  membersByGroupId: Map<string, ResolvedGroupMember[]>;
  foldedGroupRedirect: Map<string, string>; // foldedGroupId -> sinkGroupId
  foldedCount: number;
  diagnostics: Diagnostic[];
}

/**
 * Fold weak region auto-groups (`isFoldableRegionGroup || foldWhenWeak`) whose matched node
 * count is strictly below `weakRegionThreshold` into the `isFallbackOtherGroup` sink.
 */
export function applyThresholdFolding(
  groups: readonly ProxyGroupSpec[],
  membersByGroupId: Map<string, ResolvedGroupMember[]>,
  weakRegionThreshold: number,
): ThresholdFoldResult {
  const diagnostics: Diagnostic[] = [];
  const foldedGroupRedirect = new Map<string, string>();

  if (weakRegionThreshold <= 0) {
    return {
      survivingGroups: [...groups],
      membersByGroupId,
      foldedGroupRedirect,
      foldedCount: 0,
      diagnostics,
    };
  }

  const sinkGroup = groups.find((g) => g.isFallbackOtherGroup);
  if (!sinkGroup) {
    return {
      survivingGroups: [...groups],
      membersByGroupId,
      foldedGroupRedirect,
      foldedCount: 0,
      diagnostics,
    };
  }

  const foldedIds = new Set<string>();
  const foldedNodeIds: string[] = [];

  for (const group of groups) {
    if (!(group.isFoldableRegionGroup || group.foldWhenWeak)) continue;
    if (group.id === sinkGroup.id) continue;

    const members = membersByGroupId.get(group.id) ?? [];
    const nodeCount = members.filter((m) => m.kind === 'node').length;

    if (nodeCount < weakRegionThreshold) {
      foldedIds.add(group.id);
      foldedGroupRedirect.set(group.id, sinkGroup.id);
      for (const m of members) {
        if (m.kind === 'node') {
          foldedNodeIds.push(m.nodeId);
        }
      }
      diagnostics.push({
        code: 'WEAK_GROUP_FOLDED',
        severity: 'info',
        stage: 'graph',
        entityType: 'group',
        entityId: group.id,
        message: `Folded weak group "${group.name}" (${nodeCount} < ${weakRegionThreshold} nodes) into "${sinkGroup.name}".`,
      });
    }
  }

  if (foldedIds.size === 0) {
    return {
      survivingGroups: [...groups],
      membersByGroupId,
      foldedGroupRedirect,
      foldedCount: 0,
      diagnostics,
    };
  }

  // Merge folded nodes into sinkGroup (deduplicated)
  const sinkMembers = [...(membersByGroupId.get(sinkGroup.id) ?? [])];
  const existingSinkNodes = new Set(
    sinkMembers
      .filter((m): m is { kind: 'node'; nodeId: string } => m.kind === 'node')
      .map((m) => m.nodeId),
  );
  for (const nodeId of foldedNodeIds) {
    if (!existingSinkNodes.has(nodeId)) {
      existingSinkNodes.add(nodeId);
      sinkMembers.push({ kind: 'node', nodeId });
    }
  }
  membersByGroupId.set(sinkGroup.id, sinkMembers);

  // Strip folded group IDs from all surviving groups
  const survivingGroups: ProxyGroupSpec[] = [];
  for (const group of groups) {
    if (foldedIds.has(group.id)) {
      membersByGroupId.delete(group.id);
      continue;
    }
    const members = membersByGroupId.get(group.id) ?? [];
    const filtered = members.filter((m) => !(m.kind === 'group' && foldedIds.has(m.groupId)));
    membersByGroupId.set(group.id, filtered);
    survivingGroups.push(group);
  }

  return {
    survivingGroups,
    membersByGroupId,
    foldedGroupRedirect,
    foldedCount: foldedIds.size,
    diagnostics,
  };
}
