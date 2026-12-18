import type { Diagnostic, ProxyGroupSpec, TargetRef } from '@subdeck/shared';
import type { ResolvedGroupMember } from './types';

export interface EmptyGuardResult {
  survivingGroups: ProxyGroupSpec[];
  membersByGroupId: Map<string, ResolvedGroupMember[]>;
  prunedGroupIds: Set<string>;
  prunedCount: number;
  diagnostics: Diagnostic[];
}

export interface EmptyGuardOptions {
  pruneWhenEmptyIds?: ReadonlySet<string>;
  relayExitToEntryId?: ReadonlyMap<string, string>;
  relayEntryToExitId?: ReadonlyMap<string, string>;
}

/**
 * Bottom-up Empty-Group Guard invariant:
 * - `url-test` / `fallback` / `load-balance` (plus synthetic relay groups in `pruneWhenEmptyIds`)
 *   with 0 surviving members -> pruned; stripped from parent groups.
 * - `select` with 0 surviving members -> injects `DIRECT` fallback member.
 */
export function runEmptyGroupGuard(
  groups: readonly ProxyGroupSpec[],
  membersByGroupId: Map<string, ResolvedGroupMember[]>,
  bottomUpOrder: readonly string[],
  options: EmptyGuardOptions = {},
): EmptyGuardResult {
  const diagnostics: Diagnostic[] = [];
  const prunedGroupIds = new Set<string>();
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const pruneWhenEmptyIds = options.pruneWhenEmptyIds;

  // Order groups bottom-up, appending any remaining groups not in bottomUpOrder
  const orderedIds: string[] = [];
  const seen = new Set<string>();
  for (const id of bottomUpOrder) {
    if (groupById.has(id) && !seen.has(id)) {
      seen.add(id);
      orderedIds.push(id);
    }
  }
  for (const g of groups) {
    if (!seen.has(g.id)) {
      seen.add(g.id);
      orderedIds.push(g.id);
    }
  }

  const pruneGroup = (id: string, _group: ProxyGroupSpec, message: string) => {
    if (prunedGroupIds.has(id)) return false;
    prunedGroupIds.add(id);
    membersByGroupId.delete(id);
    diagnostics.push({
      code: 'EMPTY_GROUP_PRUNED',
      severity: 'warn',
      stage: 'graph',
      entityType: 'group',
      entityId: id,
      message,
    });
    return true;
  };

  let changed = true;
  while (changed) {
    changed = false;
    for (const id of orderedIds) {
      if (prunedGroupIds.has(id)) continue;
      const group = groupById.get(id);
      if (!group) continue;

      // If this group requires a dialer group that was pruned, prune it too
      if (group.dialer?.kind === 'group' && prunedGroupIds.has(group.dialer.groupId)) {
        if (
          pruneGroup(
            id,
            group,
            `Pruned group "${group.name}" because its relay entry group was empty.`,
          )
        ) {
          changed = true;
        }
        continue;
      }

      // If this is a relay-entry whose paired relay-exit was pruned and no surviving group references it, prune entry too
      const pairedExitId = options.relayEntryToExitId?.get(id);
      if (pairedExitId && prunedGroupIds.has(pairedExitId)) {
        const referencedElsewhere = orderedIds.some((otherId) => {
          if (otherId === id || otherId === pairedExitId || prunedGroupIds.has(otherId))
            return false;
          const otherGroup = groupById.get(otherId);
          if (otherGroup?.dialer?.kind === 'group' && otherGroup.dialer.groupId === id) return true;
          return (membersByGroupId.get(otherId) ?? []).some(
            (m) => m.kind === 'group' && m.groupId === id,
          );
        });
        if (!referencedElsewhere) {
          if (
            pruneGroup(
              id,
              group,
              `Pruned relay group "${group.name}" because its landing nodes were empty.`,
            )
          ) {
            changed = true;
          }
          continue;
        }
      }

      // Strip references to already-pruned groups
      const currentMembers = (membersByGroupId.get(id) ?? []).filter(
        (m) => !(m.kind === 'group' && prunedGroupIds.has(m.groupId)),
      );
      membersByGroupId.set(id, currentMembers);

      if (currentMembers.length === 0) {
        if (group.type === 'select' && !pruneWhenEmptyIds?.has(id)) {
          membersByGroupId.set(id, [{ kind: 'builtin', target: 'DIRECT' }]);
          diagnostics.push({
            code: 'EMPTY_GROUP_FALLBACK_DIRECT',
            severity: 'warn',
            stage: 'graph',
            entityType: 'group',
            entityId: id,
            message: `Select group "${group.name}" had 0 members and fell back to DIRECT.`,
          });
        } else {
          if (
            pruneGroup(
              id,
              group,
              `Pruned empty ${group.type} group "${group.name}" (0 surviving members).`,
            )
          ) {
            changed = true;
          }
        }
      }
    }
  }

  // Final cleanup pass on surviving groups
  const survivingGroups: ProxyGroupSpec[] = [];
  for (const group of groups) {
    if (prunedGroupIds.has(group.id)) continue;
    const filtered = (membersByGroupId.get(group.id) ?? []).filter(
      (m) => !(m.kind === 'group' && prunedGroupIds.has(m.groupId)),
    );
    membersByGroupId.set(group.id, filtered);
    survivingGroups.push(group);
  }

  return {
    survivingGroups,
    membersByGroupId,
    prunedGroupIds,
    prunedCount: prunedGroupIds.size,
    diagnostics,
  };
}

export function rewriteTargetRef(
  target: TargetRef,
  redirectMap: ReadonlyMap<string, string>,
  prunedIds: ReadonlySet<string>,
  fallbackTarget: TargetRef,
): TargetRef {
  if (target.kind !== 'group') return target;
  const redirected = redirectMap.get(target.groupId) ?? target.groupId;
  if (prunedIds.has(redirected)) {
    if (
      fallbackTarget.kind === 'group' &&
      (prunedIds.has(fallbackTarget.groupId) || fallbackTarget.groupId === redirected)
    ) {
      return { kind: 'builtin', target: 'DIRECT' };
    }
    return fallbackTarget;
  }
  return { kind: 'group', groupId: redirected };
}
