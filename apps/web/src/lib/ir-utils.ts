import type {
  ProxyGroupSpec,
  TargetRef,
  TemplateIRv1,
  TopologyEdge,
  TopologyGraph,
  TopologyNode,
} from '@subdeck/shared';

export interface RegionChoice {
  code: string;
  flag: string;
  label: string;
}

export const COMMON_REGIONS: readonly RegionChoice[] = [
  { code: 'HK', flag: '🇭🇰', label: '香港' },
  { code: 'TW', flag: '🇹🇼', label: '台湾' },
  { code: 'JP', flag: '🇯🇵', label: '日本' },
  { code: 'SG', flag: '🇸🇬', label: '新加坡' },
  { code: 'US', flag: '🇺🇸', label: '美国' },
  { code: 'KR', flag: '🇰🇷', label: '韩国' },
  { code: 'GB', flag: '🇬🇧', label: '英国' },
  { code: 'DE', flag: '🇩🇪', label: '德国' },
  { code: 'FR', flag: '🇫🇷', label: '法国' },
  { code: 'NL', flag: '🇳🇱', label: '荷兰' },
  { code: 'CA', flag: '🇨🇦', label: '加拿大' },
  { code: 'AU', flag: '🇦🇺', label: '澳大利亚' },
  { code: 'RU', flag: '🇷🇺', label: '俄罗斯' },
  { code: 'IN', flag: '🇮🇳', label: '印度' },
  { code: 'TR', flag: '🇹🇷', label: '土耳其' },
  { code: 'AR', flag: '🇦🇷', label: '阿根廷' },
  { code: 'BR', flag: '🇧🇷', label: '巴西' },
  { code: 'MY', flag: '🇲🇾', label: '马来西亚' },
  { code: 'TH', flag: '🇹🇭', label: '泰国' },
  { code: 'VN', flag: '🇻🇳', label: '越南' },
  { code: 'PH', flag: '🇵🇭', label: '菲律宾' },
  { code: 'ID', flag: '🇮🇩', label: '印度尼西亚' },
  { code: 'CH', flag: '🇨🇭', label: '瑞士' },
  { code: 'IT', flag: '🇮🇹', label: '意大利' },
  { code: 'ES', flag: '🇪🇸', label: '西班牙' },
  { code: 'SE', flag: '🇸🇪', label: '瑞典' },
  { code: 'PL', flag: '🇵🇱', label: '波兰' },
  { code: 'AE', flag: '🇦🇪', label: '阿联酋' },
  { code: 'ZA', flag: '🇿🇦', label: '南非' },
  { code: 'MO', flag: '🇲🇴', label: '澳门' },
  { code: 'OTHER', flag: '🏳️', label: '其他地区' },
];

export interface CycleDetectionResult {
  hasCycle: boolean;
  cycleGroupIds: Set<string>;
  cycleEdgeKeys: Set<string>;
  cycleDescriptions: string[];
}

/**
 * 3-color DFS across combined `member` + `dialer` edges in TemplateIRv1.groups.
 * Used for real-time cycle warnings in the Strategy Group editor & Topology graph.
 */
export function detectGroupCycles(groups: readonly ProxyGroupSpec[]): CycleDetectionResult {
  const groupMap = new Map(groups.map((g) => [g.id, g]));
  const adj = new Map<string, Array<{ to: string; kind: 'member' | 'dialer' }>>();

  for (const g of groups) {
    const edges: Array<{ to: string; kind: 'member' | 'dialer' }> = [];
    for (const m of g.members) {
      if (m.kind === 'group' && groupMap.has(m.groupId)) {
        edges.push({ to: m.groupId, kind: 'member' });
      }
    }
    if (g.dialer?.kind === 'group' && groupMap.has(g.dialer.groupId)) {
      edges.push({ to: g.dialer.groupId, kind: 'dialer' });
    }
    adj.set(g.id, edges);
  }

  // 0 = unvisited, 1 = visiting, 2 = visited
  const color = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const cycleGroupIds = new Set<string>();
  const cycleEdgeKeys = new Set<string>();
  const cycleDescriptions: string[] = [];

  function dfs(u: string) {
    color.set(u, 1);
    stack.push(u);

    for (const edge of adj.get(u) ?? []) {
      const v = edge.to;
      const c = color.get(v) ?? 0;
      if (c === 1) {
        const startIdx = stack.indexOf(v);
        const path = [...stack.slice(startIdx), v];
        for (let i = 0; i < path.length - 1; i++) {
          const a = path[i]!;
          const b = path[i + 1]!;
          cycleGroupIds.add(a);
          cycleGroupIds.add(b);
          if (i < path.length - 2) {
            cycleEdgeKeys.add(`${a}->${b}`);
          }
        }
        cycleEdgeKeys.add(`${u}->${v}:${edge.kind}`);
        cycleEdgeKeys.add(`${u}->${v}`);
        const namedPath = path.map((id) => groupMap.get(id)?.name ?? id).join(' → ');
        cycleDescriptions.push(
          `${namedPath} (${edge.kind === 'dialer' ? '链式代理环路' : '成员引用环路'})`,
        );
      } else if (c === 0) {
        dfs(v);
      }
    }

    stack.pop();
    color.set(u, 2);
  }

  for (const g of groups) {
    if ((color.get(g.id) ?? 0) === 0) {
      dfs(g.id);
    }
  }

  return {
    hasCycle: cycleDescriptions.length > 0,
    cycleGroupIds,
    cycleEdgeKeys,
    cycleDescriptions,
  };
}

/**
 * Expand `ir.relayGroups` into synthetic ProxyGroupSpec pairs for client-side topology & cycle preview.
 */
export function expandIrGroupsWithRelays(ir: TemplateIRv1): ProxyGroupSpec[] {
  const relays = (ir.relayGroups ?? []).filter((r) => r.enabled !== false);
  if (relays.length === 0) return [...ir.groups];
  const synthetic: ProxyGroupSpec[] = [];
  for (const r of relays) {
    synthetic.push(
      {
        id: r.id,
        name: r.name,
        type: r.type,
        ...(r.strategy ? { strategy: r.strategy } : {}),
        ...(r.icon ? { icon: r.icon } : {}),
        hidden: false,
        members: r.relayMembers,
        dialer: null,
        foldWhenWeak: false,
        isFoldableRegionGroup: false,
        isFallbackOtherGroup: false,
      },
      {
        id: `${r.id}:exit`,
        name: `${r.name} 落地`,
        type: 'select',
        ...(r.icon ? { icon: r.icon } : {}),
        hidden: false,
        members: r.landingMembers,
        dialer: { kind: 'group', groupId: r.id },
        foldWhenWeak: false,
        isFoldableRegionGroup: false,
        isFallbackOtherGroup: false,
      },
    );
  }
  const insertIdx = ir.groups.findIndex((g) => g.isFoldableRegionGroup || g.isFallbackOtherGroup);
  return insertIdx >= 0
    ? [...ir.groups.slice(0, insertIdx), ...synthetic, ...ir.groups.slice(insertIdx)]
    : [...ir.groups, ...synthetic];
}

/**
 * Builds an instant client-side TopologyGraph from TemplateIRv1 so the Topology tab
 * stays responsive on every edit before a server preview is run.
 */
export function buildLocalTopologyGraph(ir: TemplateIRv1): TopologyGraph {
  const effectiveGroups = expandIrGroupsWithRelays(ir);
  const cycle = detectGroupCycles(effectiveGroups);
  const nodes: TopologyNode[] = [];
  const edges: TopologyEdge[] = [];
  const groupIds = new Set(effectiveGroups.map((g) => g.id));
  const usedBuiltins = new Set<string>();

  for (const g of effectiveGroups) {
    nodes.push({
      id: `group:${g.id}`,
      kind: 'group',
      label: g.name,
      groupType: g.type,
      inCycle: cycle.cycleGroupIds.has(g.id),
    });

    for (const m of g.members) {
      if (m.kind === 'group' && groupIds.has(m.groupId)) {
        edges.push({
          id: `e:m:${g.id}:${m.groupId}`,
          source: `group:${g.id}`,
          target: `group:${m.groupId}`,
          kind: 'member',
          inCycle: cycle.cycleEdgeKeys.has(`${g.id}->${m.groupId}`),
        });
      } else if (m.kind === 'builtin') {
        usedBuiltins.add(m.target);
        edges.push({
          id: `e:mb:${g.id}:${m.target}`,
          source: `group:${g.id}`,
          target: `builtin:${m.target}`,
          kind: 'member',
        });
      }
    }

    if (g.dialer?.kind === 'group' && groupIds.has(g.dialer.groupId)) {
      edges.push({
        id: `e:d:${g.id}:${g.dialer.groupId}`,
        source: `group:${g.id}`,
        target: `group:${g.dialer.groupId}`,
        kind: 'dialer',
        inCycle: cycle.cycleEdgeKeys.has(`${g.id}->${g.dialer.groupId}:dialer`),
      });
    }
  }

  for (const rs of ir.ruleSets) {
    if (!rs.enabled) continue;
    nodes.push({
      id: `ruleset:${rs.id}`,
      kind: 'ruleset',
      label: rs.name,
    });
    const targetId =
      rs.target.kind === 'builtin' ? `builtin:${rs.target.target}` : `group:${rs.target.groupId}`;
    if (rs.target.kind === 'builtin') {
      usedBuiltins.add(rs.target.target);
    }
    edges.push({
      id: `e:r:${rs.id}`,
      source: `ruleset:${rs.id}`,
      target: targetId,
      kind: 'rule',
    });
  }

  if (ir.finalTarget.kind === 'builtin') {
    usedBuiltins.add(ir.finalTarget.target);
  }

  for (const b of usedBuiltins) {
    nodes.push({
      id: `builtin:${b}`,
      kind: 'builtin',
      label: b,
    });
  }

  return { nodes, edges };
}

export interface GroupReferenceSummary {
  memberInGroups: string[];
  dialerInGroups: string[];
  ruleSets: string[];
  customRules: string[];
  isDnsProxy: boolean;
  isFinalTarget: boolean;
  totalCount: number;
}

export function findGroupReferences(ir: TemplateIRv1, groupId: string): GroupReferenceSummary {
  const memberInGroups = ir.groups
    .filter(
      (g) => g.id !== groupId && g.members.some((m) => m.kind === 'group' && m.groupId === groupId),
    )
    .map((g) => g.name);
  const dialerInGroups = ir.groups
    .filter((g) => g.id !== groupId && g.dialer?.kind === 'group' && g.dialer.groupId === groupId)
    .map((g) => g.name);
  const ruleSets = ir.ruleSets
    .filter((rs) => rs.target.kind === 'group' && rs.target.groupId === groupId)
    .map((rs) => rs.name);
  const customRules = ir.customRules
    .filter((r) => r.target.kind === 'group' && r.target.groupId === groupId)
    .map((r) => `${r.type},${r.value}`);
  const isDnsProxy = ir.dns.dnsProxyGroupId === groupId;
  const isFinalTarget = ir.finalTarget.kind === 'group' && ir.finalTarget.groupId === groupId;

  return {
    memberInGroups,
    dialerInGroups,
    ruleSets,
    customRules,
    isDnsProxy,
    isFinalTarget,
    totalCount:
      memberInGroups.length +
      dialerInGroups.length +
      ruleSets.length +
      customRules.length +
      (isDnsProxy ? 1 : 0) +
      (isFinalTarget ? 1 : 0),
  };
}

export function removeAndReassignGroup(
  ir: TemplateIRv1,
  removeGroupId: string,
  reassignTarget: TargetRef | null,
): TemplateIRv1 {
  const fallbackTarget: TargetRef = reassignTarget ?? { kind: 'builtin', target: 'DIRECT' };

  const groups = ir.groups
    .filter((g) => g.id !== removeGroupId)
    .map((g) => ({
      ...g,
      members: g.members.flatMap((m) => {
        if (m.kind === 'group' && m.groupId === removeGroupId) {
          if (reassignTarget?.kind === 'group' && reassignTarget.groupId !== g.id) {
            return [{ kind: 'group' as const, groupId: reassignTarget.groupId }];
          }
          if (reassignTarget?.kind === 'builtin') {
            return [{ kind: 'builtin' as const, target: reassignTarget.target }];
          }
          return [];
        }
        return [m];
      }),
      dialer:
        g.dialer?.kind === 'group' && g.dialer.groupId === removeGroupId
          ? reassignTarget?.kind === 'group' && reassignTarget.groupId !== g.id
            ? { kind: 'group' as const, groupId: reassignTarget.groupId }
            : null
          : g.dialer,
    }));

  const ruleSets = ir.ruleSets.map((rs) =>
    rs.target.kind === 'group' && rs.target.groupId === removeGroupId
      ? { ...rs, target: fallbackTarget }
      : rs,
  );

  const customRules = ir.customRules.map((r) =>
    r.target.kind === 'group' && r.target.groupId === removeGroupId
      ? { ...r, target: fallbackTarget }
      : r,
  );

  const dns = {
    ...ir.dns,
    dnsProxyGroupId:
      ir.dns.dnsProxyGroupId === removeGroupId
        ? reassignTarget?.kind === 'group'
          ? reassignTarget.groupId
          : null
        : ir.dns.dnsProxyGroupId,
  };

  const finalTarget =
    ir.finalTarget.kind === 'group' && ir.finalTarget.groupId === removeGroupId
      ? fallbackTarget
      : ir.finalTarget;

  return {
    ...ir,
    groups,
    ruleSets,
    customRules,
    dns,
    finalTarget,
  };
}
