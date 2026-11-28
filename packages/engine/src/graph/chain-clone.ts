import type { Diagnostic, ProxyGroupSpec } from '@subdeck/shared';
import type { ResolvedGroupMember, ResolvedProxyNode } from './types';

export interface ChainCloneResult {
  nodes: ResolvedProxyNode[];
  membersByGroupId: Map<string, ResolvedGroupMember[]>;
  chainedVirtualNodeCount: number;
  diagnostics: Diagnostic[];
}

/**
 * Chain-proxy virtual node cloning:
 * When group `G` has `dialer -> R`, each leaf node `N` inside `G` is cloned into a dedicated
 * virtual node `N_via_G` carrying `dialerTarget = resolvedTarget(R)` so both Mihomo
 * (`dialer-proxy`) and Sing-box 1.12+ (`detour` on leaf outbounds) work identically.
 * Original unchained `N` remains untouched for all other groups.
 */
export function applyChainProxyCloning(
  groups: readonly ProxyGroupSpec[],
  baseNodes: readonly ResolvedProxyNode[],
  membersByGroupId: Map<string, ResolvedGroupMember[]>,
  displayNames: ReadonlyMap<string, string>,
  brokenDialerGroupIds: ReadonlySet<string>,
  prunedOrFoldedIds: ReadonlySet<string>,
): ChainCloneResult {
  const diagnostics: Diagnostic[] = [];
  const allNodes: ResolvedProxyNode[] = [...baseNodes];
  const baseNodeById = new Map(baseNodes.map((n) => [n.id, n]));
  const usedNames = new Set(baseNodes.map((n) => n.name));
  let chainedVirtualNodeCount = 0;

  for (const group of groups) {
    const dialer = group.dialer;
    if (!dialer || brokenDialerGroupIds.has(group.id)) {
      continue;
    }

    let relayTargetName: string | undefined;
    if (dialer.kind === 'group') {
      if (prunedOrFoldedIds.has(dialer.groupId)) {
        continue;
      }
      relayTargetName = displayNames.get(dialer.groupId);
    } else if (dialer.kind === 'node') {
      relayTargetName = baseNodeById.get(dialer.nodeId)?.name;
    }

    if (!relayTargetName) {
      continue;
    }

    const members = membersByGroupId.get(group.id) ?? [];
    const updatedMembers: ResolvedGroupMember[] = [];

    for (const member of members) {
      if (member.kind !== 'node') {
        updatedMembers.push(member);
        continue;
      }

      const orig = baseNodeById.get(member.nodeId);
      if (!orig) continue;

      const cloneId = `${orig.id}__via__${group.id}`;
      let cloneName = `${orig.name} ⇢ ${relayTargetName}`;
      if (usedNames.has(cloneName)) {
        let idx = 2;
        while (usedNames.has(`${cloneName} (${idx})`)) {
          idx += 1;
        }
        cloneName = `${cloneName} (${idx})`;
      }
      usedNames.add(cloneName);

      const clonedNode: ResolvedProxyNode = {
        ...orig,
        id: cloneId,
        name: cloneName,
        dialerTarget: relayTargetName,
        isChainedClone: true,
      };
      allNodes.push(clonedNode);
      updatedMembers.push({ kind: 'node', nodeId: cloneId });
      chainedVirtualNodeCount += 1;
    }

    membersByGroupId.set(group.id, updatedMembers);
  }

  return {
    nodes: allNodes,
    membersByGroupId,
    chainedVirtualNodeCount,
    diagnostics,
  };
}
