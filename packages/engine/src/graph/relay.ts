import type {
  NodeHealthDto,
  ProxyGroupSpec,
  ProxyNode,
  RelayGroupSpec,
  TemplateIRv1,
} from '@subdeck/shared';
import { computeNodeHealthKey } from '../pipeline/dedup';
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
export interface ExpandRelayOptions {
  /** When true, synthesize same-region relay groups for `chainRole: 'landing'` nodes using `chainRole: 'relay'` nodes. */
  autoChainMatch?: boolean;
}

function resolveNodeRegionCode(
  node: ProxyNode,
  nodeHealthMap?: ReadonlyMap<string, NodeHealthDto>,
): string {
  const healthRegion = nodeHealthMap?.get(computeNodeHealthKey(node))?.exitRegion?.trim();
  const region = healthRegion || node.meta?.detectedRegion?.trim();
  return region ? region.toUpperCase() : 'GLOBAL';
}

function isRelayCompatibleWithLanding(relay: ProxyNode, landing: ProxyNode): boolean {
  // HTTP forward proxies cannot carry UDP-only transports like Hysteria2 / TUIC / WireGuard.
  if (
    relay.protocol === 'http' &&
    (landing.protocol === 'hysteria2' ||
      landing.protocol === 'tuic' ||
      landing.protocol === 'wireguard')
  ) {
    return false;
  }
  return true;
}

/**
 * Synthesize virtual `RelayGroupSpec[]` for `chainRole: 'landing'` nodes not already covered
 * by manual `ir.relayGroups`, preferring same-region `chainRole: 'relay'` nodes and falling back
 * to global relays when no same-region relay is available.
 */
export function synthesizeAutoRelayGroups(
  manualRelays: readonly RelayGroupSpec[],
  survivingNodes: readonly ProxyNode[],
  nodeHealthMap?: ReadonlyMap<string, NodeHealthDto>,
  existingIds: ReadonlySet<string> = new Set(),
): RelayGroupSpec[] {
  const relayNodes = survivingNodes.filter((n) => n.meta?.chainRole === 'relay');
  const landingNodes = survivingNodes.filter((n) => n.meta?.chainRole === 'landing');
  if (relayNodes.length === 0 || landingNodes.length === 0) return [];

  // Manual relayGroups always take precedence over autoChainMatch.
  const manuallyCoveredLandingIds = new Set<string>();
  const nodeIdSet = new Set(survivingNodes.map((n) => n.id));
  for (const relay of manualRelays) {
    if (relay.enabled === false) continue;
    for (const m of relay.landingMembers) {
      if (m.kind === 'node' && nodeIdSet.has(m.nodeId)) {
        manuallyCoveredLandingIds.add(m.nodeId);
      } else if (m.kind === 'dynamic') {
        for (const matched of matchNodesWithHealth(survivingNodes, m.matcher, nodeHealthMap)
          .nodes) {
          manuallyCoveredLandingIds.add(matched.id);
        }
      }
    }
  }

  const remainingLandings = landingNodes.filter((n) => !manuallyCoveredLandingIds.has(n.id));
  if (remainingLandings.length === 0) return [];

  const relaysByRegion = new Map<string, ProxyNode[]>();
  for (const r of relayNodes) {
    const reg = resolveNodeRegionCode(r, nodeHealthMap);
    const list = relaysByRegion.get(reg) ?? [];
    list.push(r);
    relaysByRegion.set(reg, list);
  }

  // Bucket by (region | GLOBAL) + protocol-family ('udp' vs 'tcp') so UDP-only landings
  // (hysteria2/tuic/wireguard) never share a bucket with incompatible HTTP relays.
  const landingsByBucket = new Map<
    string,
    { regionLabel: string; needsUdp: boolean; relays: ProxyNode[]; landings: ProxyNode[] }
  >();
  for (const landing of remainingLandings) {
    const reg = resolveNodeRegionCode(landing, nodeHealthMap);
    const needsUdp =
      landing.protocol === 'hysteria2' ||
      landing.protocol === 'tuic' ||
      landing.protocol === 'wireguard';
    const sameRegionRelays = (relaysByRegion.get(reg) ?? []).filter((r) =>
      isRelayCompatibleWithLanding(r, landing),
    );
    const regionKey = sameRegionRelays.length > 0 ? reg : 'GLOBAL';
    const candidateRelays =
      sameRegionRelays.length > 0
        ? sameRegionRelays
        : relayNodes.filter((r) => isRelayCompatibleWithLanding(r, landing));
    if (candidateRelays.length === 0) continue;

    const bucketKey = `${regionKey}:${needsUdp ? 'udp' : 'tcp'}`;
    const existing = landingsByBucket.get(bucketKey);
    if (existing) {
      existing.landings.push(landing);
    } else {
      landingsByBucket.set(bucketKey, {
        regionLabel: regionKey === 'GLOBAL' ? '全局' : regionKey,
        needsUdp,
        relays: candidateRelays,
        landings: [landing],
      });
    }
  }

  const usedIds = new Set<string>(existingIds);
  const allocateId = (baseId: string): string => {
    let candidate = baseId;
    let suffix = 2;
    while (usedIds.has(candidate) || usedIds.has(getRelayExitGroupId(candidate))) {
      candidate = `${baseId}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(candidate);
    usedIds.add(getRelayExitGroupId(candidate));
    return candidate;
  };

  const synthetic: RelayGroupSpec[] = [];
  for (const [
    bucketKey,
    { regionLabel, needsUdp, relays, landings },
  ] of landingsByBucket.entries()) {
    const regionPart = (bucketKey.split(':')[0] ?? 'global').toLowerCase();
    const baseId = needsUdp ? `auto-relay-${regionPart}-udp` : `auto-relay-${regionPart}`;
    const id = allocateId(baseId);
    const suffix = needsUdp ? ' (UDP)' : '';
    synthetic.push({
      id,
      name: `自动中转 · ${regionLabel}${suffix}`,
      type: 'url-test',
      enabled: true,
      relayMembers: relays.map((n) => ({ kind: 'node', nodeId: n.id })),
      landingMembers: landings.map((n) => ({ kind: 'node', nodeId: n.id })),
      isolateLandingNodes: true,
    });
  }
  return synthetic;
}

export function expandRelayGroups(
  ir: TemplateIRv1,
  survivingNodes?: readonly ProxyNode[],
  nodeHealthMap?: ReadonlyMap<string, NodeHealthDto>,
  options: ExpandRelayOptions = {},
): ExpandedRelayData {
  const manualRelays = ir.relayGroups ?? [];
  const existingIds = new Set<string>([
    ...ir.groups.map((g) => g.id),
    ...manualRelays.flatMap((r) => [r.id, getRelayExitGroupId(r.id)]),
  ]);
  const autoRelays =
    options.autoChainMatch && survivingNodes && survivingNodes.length > 0
      ? synthesizeAutoRelayGroups(manualRelays, survivingNodes, nodeHealthMap, existingIds)
      : [];
  const relayGroups = [...manualRelays, ...autoRelays];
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
