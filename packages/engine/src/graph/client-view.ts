import type {
  ClientViewBoundRule,
  ClientViewGroup,
  ClientViewGroupMember,
  ClientViewPrunedGroup,
  ClientViewSnapshot,
  TargetFormat,
  TargetRef,
} from '@subdeck/shared';
import type { ResolvedCompilePlan, ResolvedGroup } from './types';

function formatBuiltinLabel(
  target: 'DIRECT' | 'REJECT' | 'REJECT_DROP',
  isSingbox: boolean,
): string {
  if (isSingbox && target === 'DIRECT') return 'direct';
  if (target === 'REJECT_DROP') return 'REJECT-DROP';
  return target;
}

function isSingboxRejectOnlyGroup(group: ResolvedGroup | undefined): boolean {
  if (!group) return false;
  if (group.spec.id === 'ad-block') return true;
  const nonRejectBuiltins = group.members.filter(
    (m) => !(m.kind === 'builtin' && (m.target === 'REJECT' || m.target === 'REJECT_DROP')),
  );
  return nonRejectBuiltins.length === 0;
}

function resolveTargetDisplayName(
  target: TargetRef,
  groupById: ReadonlyMap<string, ResolvedGroup>,
  isSingbox: boolean,
): string {
  if (target.kind === 'builtin') {
    return formatBuiltinLabel(target.target, isSingbox);
  }
  const grp = groupById.get(target.groupId);
  if (isSingbox && isSingboxRejectOnlyGroup(grp)) {
    return 'REJECT (路由拦截)';
  }
  return grp?.displayName ?? (isSingbox ? 'direct' : 'DIRECT');
}

/**
 * Build a faithful client-facing snapshot (`ClientViewSnapshot`) representing the exact
 * proxy groups, default targets, chained relay hops, and bound routing rules the target client sees.
 */
export function buildClientViewSnapshot(
  plan: ResolvedCompilePlan,
  target: TargetFormat,
): ClientViewSnapshot {
  const isSingbox = target === 'singbox';
  const prunedGroups: ClientViewPrunedGroup[] = [...plan.prunedGroups];

  const omittedSingboxRejectIds = new Set<string>();
  if (isSingbox) {
    for (const g of plan.groups) {
      if (isSingboxRejectOnlyGroup(g)) {
        omittedSingboxRejectIds.add(g.spec.id);
      }
    }
  }

  let rejectedRuleCount = 0;
  const boundRulesByGroupId = new Map<string, ClientViewBoundRule[]>();
  const pushRule = (groupId: string, rule: ClientViewBoundRule) => {
    const existing = boundRulesByGroupId.get(groupId);
    if (existing) existing.push(rule);
    else boundRulesByGroupId.set(groupId, [rule]);
  };

  for (const rule of plan.customRules) {
    if (!rule.enabled) continue;
    if (
      rule.target.kind === 'builtin' &&
      (rule.target.target === 'REJECT' || rule.target.target === 'REJECT_DROP')
    ) {
      rejectedRuleCount += 1;
      continue;
    }
    if (rule.target.kind === 'group') {
      if (isSingbox && omittedSingboxRejectIds.has(rule.target.groupId)) {
        rejectedRuleCount += 1;
        continue;
      }
      pushRule(rule.target.groupId, {
        id: rule.id,
        kind: 'custom',
        label: `${rule.type},${rule.value}`,
      });
    }
  }

  for (const rs of plan.ruleSets) {
    if (!rs.enabled) continue;
    if (rs.catalogId === 'builtin-final' || rs.id === 'builtin-final') continue;
    if (
      rs.target.kind === 'builtin' &&
      (rs.target.target === 'REJECT' || rs.target.target === 'REJECT_DROP')
    ) {
      rejectedRuleCount += 1;
      continue;
    }
    if (rs.target.kind === 'group') {
      if (isSingbox && omittedSingboxRejectIds.has(rs.target.groupId)) {
        rejectedRuleCount += 1;
        continue;
      }
      pushRule(rs.target.groupId, {
        id: rs.id,
        kind: 'ruleset',
        label: rs.name,
        category: rs.category,
      });
    }
  }

  if (plan.finalTarget.kind === 'group' && !omittedSingboxRejectIds.has(plan.finalTarget.groupId)) {
    pushRule(plan.finalTarget.groupId, {
      id: 'final:match',
      kind: 'fallback',
      label: 'MATCH 兜底流量',
    });
  }

  const clientGroups: ClientViewGroup[] = [];

  for (const group of plan.groups) {
    if (isSingbox && omittedSingboxRejectIds.has(group.spec.id)) {
      prunedGroups.push({
        id: group.spec.id,
        editorKind: group.editorKind ?? 'group',
        editorId: group.editorId ?? group.spec.id,
        name: group.displayName,
        reason: 'Sing-box 1.12+ 已将拦截规则直接编译为路由 reject 动作，客户端无需额外策略组',
      });
      continue;
    }

    const members: ClientViewGroupMember[] = [];
    for (const m of group.members) {
      if (m.kind === 'builtin') {
        if (isSingbox && (m.target === 'REJECT' || m.target === 'REJECT_DROP')) continue;
        members.push({
          kind: 'builtin',
          id: `builtin:${m.target}`,
          label: formatBuiltinLabel(m.target, isSingbox),
        });
      } else if (m.kind === 'group') {
        if (isSingbox && omittedSingboxRejectIds.has(m.groupId)) continue;
        const targetGroup = plan.groupById.get(m.groupId);
        if (targetGroup) {
          members.push({
            kind: 'group',
            id: targetGroup.spec.id,
            label: targetGroup.displayName,
          });
        }
      } else if (m.kind === 'node') {
        const targetNode = plan.nodeById.get(m.nodeId);
        if (targetNode) {
          members.push({
            kind: 'node',
            id: targetNode.id,
            label: targetNode.name,
            protocol: targetNode.protocol,
            ...(targetNode.dialerTarget ? { dialerTarget: targetNode.dialerTarget } : {}),
            ...(targetNode.isChainedClone ? { isChainedClone: true } : {}),
          });
        }
      }
    }

    const compiledType = isSingbox
      ? group.spec.type === 'select'
        ? 'selector'
        : 'urltest'
      : group.spec.type;

    const dialerTarget =
      group.spec.dialer?.kind === 'group'
        ? plan.groupById.get(group.spec.dialer.groupId)?.displayName
        : group.spec.dialer?.kind === 'node'
          ? plan.nodeById.get(group.spec.dialer.nodeId)?.name
          : undefined;

    let relayChain: ClientViewGroup['relayChain'];
    if (group.editorKind === 'relay-exit' && group.spec.dialer?.kind === 'group') {
      const entryGroup = plan.groupById.get(group.spec.dialer.groupId);
      if (entryGroup) {
        const relayTargetLabels = entryGroup.members
          .map((em) => {
            if (em.kind === 'builtin') return formatBuiltinLabel(em.target, isSingbox);
            if (em.kind === 'group')
              return plan.groupById.get(em.groupId)?.displayName ?? em.groupId;
            return plan.nodeById.get(em.nodeId)?.name ?? em.nodeId;
          })
          .filter(Boolean);
        relayChain = {
          entryName: entryGroup.displayName,
          landingCount: members.length,
          relayTargetLabels,
        };
      }
    }

    clientGroups.push({
      id: group.spec.id,
      editorKind: group.editorKind ?? 'group',
      editorId: group.editorId ?? group.spec.id,
      displayName: group.displayName,
      type: group.spec.type,
      compiledType,
      ...(group.spec.type === 'load-balance'
        ? { strategy: group.spec.strategy ?? 'consistent-hashing' }
        : {}),
      ...(group.spec.icon ? { icon: group.spec.icon } : {}),
      hidden: group.spec.hidden,
      defaultTarget: members[0]?.label ?? (isSingbox ? 'direct' : 'DIRECT'),
      members,
      totalHitCount: group.totalHitCount,
      boundRules: boundRulesByGroupId.get(group.spec.id) ?? [],
      ...(dialerTarget ? { dialerTarget } : {}),
      ...(relayChain ? { relayChain } : {}),
    });
  }

  return {
    target,
    groups: clientGroups,
    prunedGroups,
    finalTargetName: resolveTargetDisplayName(plan.finalTarget, plan.groupById, isSingbox),
    survivingNodeCount: plan.stats.survivingNodeCount,
    rejectedRuleCount,
  };
}
