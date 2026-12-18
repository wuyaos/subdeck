import type { NodeHealthDto, ProxyGroupSpec, ProxyNode, TemplateIRv1 } from '@subdeck/shared';
import { matchNodesWithHealth } from './matcher';

export interface GroupEditorMeta {
  editorKind: 'group' | 'relay-entry' | 'relay-exit';
  editorId: string;
}

export interface ExpandedRelayData {
  effectiveGroups: ProxyGroupSpec[];
  metaByGroupId: Map<string, GroupEditorMeta>;
  relayExitToEntryId: Map<string, string>;
  relayEntryToExitId: Map<string, string>;
  pruneWhenEmptyIds: Set<string>;
  isolatedLandingNodeIds: Set<string>;
}

export function getRelayExitGroupId(relayId: string): string {
  return `${relayId}:exit`;
}

/**
 * Expand `ir.relayGroups` into synthetic `[entryGroup, landingExitGroup]` pairs
 * placed before foldable region groups (or after normal groups), while recording
 * landing nodes to isolate from non-relay dynamic matchers.
 */
export function expandRelayGroups(
  ir: TemplateIRv1,
  survivingNodes?: readonly ProxyNode[],
  nodeHealthMap?: ReadonlyMap<string, NodeHealthDto>,
): ExpandedRelayData {
  const relayGroups = ir.relayGroups ?? [];
  const metaByGroupId = new Map<string, GroupEditorMeta>();
  const relayExitToEntryId = new Map<string, string>();
  const relayEntryToExitId = new Map<string, string>();
  const pruneWhenEmptyIds = new Set<string>();
  const isolatedLandingNodeIds = new Set<string>();

  for (const g of ir.groups) {
    metaByGroupId.set(g.id, { editorKind: 'group', editorId: g.id });
  }

  const enabledRelays = relayGroups.filter((r) => r.enabled !== false);
  if (enabledRelays.length === 0) {
    return {
      effectiveGroups: [...ir.groups],
      metaByGroupId,
      relayExitToEntryId,
      relayEntryToExitId,
      pruneWhenEmptyIds,
      isolatedLandingNodeIds,
    };
  }

  const nodeIdSet = survivingNodes ? new Set(survivingNodes.map((n) => n.id)) : null;
  const syntheticGroups: ProxyGroupSpec[] = [];

  for (const relay of enabledRelays) {
    const entryId = relay.id;
    const exitId = getRelayExitGroupId(relay.id);

    metaByGroupId.set(entryId, { editorKind: 'relay-entry', editorId: relay.id });
    metaByGroupId.set(exitId, { editorKind: 'relay-exit', editorId: relay.id });
    relayExitToEntryId.set(exitId, entryId);
    relayEntryToExitId.set(entryId, exitId);
    pruneWhenEmptyIds.add(entryId);
    pruneWhenEmptyIds.add(exitId);

    if (relay.isolateLandingNodes !== false && survivingNodes && survivingNodes.length > 0) {
      for (const m of relay.landingMembers) {
        if (m.kind === 'node' && nodeIdSet?.has(m.nodeId)) {
          isolatedLandingNodeIds.add(m.nodeId);
        } else if (m.kind === 'dynamic') {
          for (const matched of matchNodesWithHealth(survivingNodes, m.matcher, nodeHealthMap)
            .nodes) {
            isolatedLandingNodeIds.add(matched.id);
          }
        }
      }
    }

    syntheticGroups.push(
      {
        id: entryId,
        name: relay.name,
        type: relay.type,
        ...(relay.strategy ? { strategy: relay.strategy } : {}),
        ...(relay.icon ? { icon: relay.icon } : {}),
        hidden: false,
        members: relay.relayMembers,
        dialer: null,
        foldWhenWeak: false,
        isFoldableRegionGroup: false,
        isFallbackOtherGroup: false,
      },
      {
        id: exitId,
        name: `${relay.name} 落地`,
        type: 'select',
        ...(relay.icon ? { icon: relay.icon } : {}),
        hidden: false,
        members: relay.landingMembers,
        dialer: { kind: 'group', groupId: entryId },
        foldWhenWeak: false,
        isFoldableRegionGroup: false,
        isFallbackOtherGroup: false,
      },
    );
  }

  const insertIdx = ir.groups.findIndex((g) => g.isFoldableRegionGroup || g.isFallbackOtherGroup);
  const effectiveGroups =
    insertIdx >= 0
      ? [...ir.groups.slice(0, insertIdx), ...syntheticGroups, ...ir.groups.slice(insertIdx)]
      : [...ir.groups, ...syntheticGroups];

  return {
    effectiveGroups,
    metaByGroupId,
    relayExitToEntryId,
    relayEntryToExitId,
    pruneWhenEmptyIds,
    isolatedLandingNodeIds,
  };
}
