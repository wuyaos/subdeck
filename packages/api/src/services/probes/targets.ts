import { templates } from '@subdeck/db';
import { computeNodeHealthKey, matchNodes } from '@subdeck/engine';
import { type GroupMemberRef, type ProxyGroupSpec, TemplateIRv1Schema } from '@subdeck/shared/ir';
import type { ProxyNode } from '@subdeck/shared/models';
import { asc } from 'drizzle-orm';
import type { AppDeps, ProbeTargetItem } from '../../types';
import { loadNodeHealthMap } from './store';

/**
 * 机场订阅常见的信息提示伪节点（剩余流量、重置天数、套餐到期、官网/订阅公告等），
 * 不应参与节点质量体检或在体检看板中拉低存活率；刻意避开 ISP / Premium 等真实节点常见词。
 */
const PROBE_INFO_NODE_RE =
  /剩[余餘]|(?:剩[余餘]|可用|已用|总|總|本月|当月|當月)流量|流量(?:剩[余餘]|重置|到期|过期|過期|清零|统计|統計|详情|詳情|提醒|说明|說明|查询|查詢|更新|不足|耗尽|耗盡|\s*[:：]|\s*\d[\d.]*\s*[KMGT]i?B(?![a-zA-Z]))|[到过過效]期|重置|官网|网址|订阅|套餐|客服|公告|通知|续费|Expir[ey]|Traffic\s*[:：]|(?:Remain(?:ing)?|Used|Total|Reset)\s+Traffic|Traffic\s+(?:Left|Remain|Reset|Expire|Usage|\d[\d.]*\s*[KMGT]i?B)|Reset|Data Left|Remain:/i;

export function isProbeInfoNode(node: Pick<ProxyNode, 'name' | 'meta'>): boolean {
  if (node.meta?.isManual) return false;
  return PROBE_INFO_NODE_RE.test(node.name);
}

export function dedupeProbeTargets(nodes: readonly ProxyNode[]): ProbeTargetItem[] {
  const deduped = new Map<string, ProbeTargetItem>();
  for (const node of nodes) {
    if (isProbeInfoNode(node)) continue;
    const dedupKey = computeNodeHealthKey(node);
    if (!deduped.has(dedupKey)) {
      deduped.set(dedupKey, { node, dedupKey });
    }
  }
  return [...deduped.values()];
}

function resolveMemberRefsToNodes(
  members: readonly GroupMemberRef[],
  groupsById: ReadonlyMap<string, ProxyGroupSpec>,
  allNodes: readonly ProxyNode[],
  visitedGroups: Set<string>,
): ProxyNode[] {
  const out: ProxyNode[] = [];
  const seenIds = new Set<string>();
  const pushUnique = (node: ProxyNode) => {
    if (!seenIds.has(node.id)) {
      seenIds.add(node.id);
      out.push(node);
    }
  };

  for (const m of members) {
    if (m.kind === 'node') {
      const hit = allNodes.find((n) => n.id === m.nodeId);
      if (hit) pushUnique(hit);
    } else if (m.kind === 'dynamic') {
      for (const hit of matchNodes(allNodes, m.matcher)) {
        pushUnique(hit);
      }
    } else if (m.kind === 'group') {
      if (visitedGroups.has(m.groupId)) continue;
      visitedGroups.add(m.groupId);
      const grp = groupsById.get(m.groupId);
      if (grp) {
        for (const hit of resolveMemberRefsToNodes(
          grp.members,
          groupsById,
          allNodes,
          visitedGroups,
        )) {
          pushUnique(hit);
        }
      }
    }
  }
  return out;
}

/**
 * Inspect enabled `relayGroups` across saved templates (custom templates first, then builtin)
 * and bind the best available front-end `dialerNode` to any target node matched by `landingMembers`.
 */
export async function attachRelayDialersForProbing(
  deps: Pick<AppDeps, 'dbRuntime'>,
  allGatheredNodes: readonly ProxyNode[],
  targetList: readonly ProbeTargetItem[],
): Promise<ProbeTargetItem[]> {
  if (targetList.length === 0 || allGatheredNodes.length === 0) return [...targetList];

  const [templateRows, healthMap] = await Promise.all([
    deps.dbRuntime.db
      .select()
      .from(templates)
      .orderBy(asc(templates.isBuiltin), asc(templates.createdAt)),
    loadNodeHealthMap(deps.dbRuntime),
  ]);

  const dialerByTargetKey = new Map<string, ProxyNode>();

  for (const row of templateRows) {
    let parsedIr: ReturnType<typeof TemplateIRv1Schema.safeParse> | undefined;
    try {
      parsedIr = TemplateIRv1Schema.safeParse(JSON.parse(row.irJson));
    } catch {
      continue;
    }
    if (!parsedIr?.success) continue;
    const enabledRelays = (parsedIr.data.relayGroups ?? []).filter((r) => r.enabled !== false);
    if (enabledRelays.length === 0) continue;

    const groupsById = new Map(parsedIr.data.groups.map((g) => [g.id, g]));

    for (const relay of enabledRelays) {
      const landingNodes = resolveMemberRefsToNodes(
        relay.landingMembers,
        groupsById,
        allGatheredNodes,
        new Set(),
      );
      if (landingNodes.length === 0) continue;

      const relayCandidates = resolveMemberRefsToNodes(
        relay.relayMembers,
        groupsById,
        allGatheredNodes,
        new Set(),
      );
      if (relayCandidates.length === 0) continue;

      const rankedCandidates = [...relayCandidates].sort((a, b) => {
        const ha = healthMap.get(computeNodeHealthKey(a));
        const hb = healthMap.get(computeNodeHealthKey(b));
        const aAlive = ha?.alive ? 1 : 0;
        const bAlive = hb?.alive ? 1 : 0;
        if (aAlive !== bAlive) return bAlive - aAlive;
        const aLat = ha?.alive && ha.latencyMs !== null ? ha.latencyMs : Number.POSITIVE_INFINITY;
        const bLat = hb?.alive && hb.latencyMs !== null ? hb.latencyMs : Number.POSITIVE_INFINITY;
        return aLat - bLat;
      });

      for (const landing of landingNodes) {
        const landingKey = computeNodeHealthKey(landing);
        if (dialerByTargetKey.has(landingKey)) continue;
        const bestDialer = rankedCandidates.find(
          (cand) => computeNodeHealthKey(cand) !== landingKey,
        );
        if (bestDialer) {
          dialerByTargetKey.set(landingKey, bestDialer);
        }
      }
    }
  }

  if (dialerByTargetKey.size === 0) return [...targetList];
  return targetList.map((item) => {
    const dialerNode = dialerByTargetKey.get(item.dedupKey);
    return dialerNode ? { ...item, dialerNode } : item;
  });
}
