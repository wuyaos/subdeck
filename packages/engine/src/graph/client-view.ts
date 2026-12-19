import type {
  ClientViewBoundRule,
  ClientViewGroup,
  ClientViewGroupMember,
  ClientViewPort,
  ClientViewPortRule,
  ClientViewPrunedGroup,
  ClientViewSnapshot,
  TargetFormat,
  TargetRef,
} from '@subdeck/shared';
import {
  resolvePortCustomRuleTarget,
  ruleAppliesToPlatform,
  ruleAppliesToPort,
} from '../rules/custom-rules';
import { LEADING_LAN_RULESET_IDS, resolveEffectiveRulePipeline } from '../rules/pipeline-order';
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

  const resolveTargetGroupId = (ref: TargetRef): string | null => {
    if (ref.kind !== 'group') return null;
    if (isSingbox && omittedSingboxRejectIds.has(ref.groupId)) return null;
    return plan.groupById.has(ref.groupId) ? ref.groupId : null;
  };

  const directLabel = formatBuiltinLabel('DIRECT', isSingbox);
  const finalTargetName = resolveTargetDisplayName(plan.finalTarget, plan.groupById, isSingbox);
  const finalTargetGroupId = resolveTargetGroupId(plan.finalTarget);

  // Build per-port compiled rule previews (Main port 7890 + every enabled secondary portBinding)
  const ports: ClientViewPort[] = [];

  // 1. Main inbound port (7890)
  const mainRules: ClientViewPortRule[] = [];
  const quicBlockEnabled = plan.ir.clientBase.blockQuic !== false;
  const quicRejectLabel = formatBuiltinLabel('REJECT_DROP', isSingbox);

  let mainQuicPending = false;
  let mainQuicEmitted = false;
  const flushMainQuic = () => {
    if (quicBlockEnabled && mainQuicPending && !mainQuicEmitted) {
      mainRules.push({
        id: 'main:block-quic',
        kind: 'bypass',
        label: '阻断 QUIC（防 AI 流式断流，自动回退 TCP）',
        detail: isSingbox ? 'protocol=quic' : 'UDP/443',
        targetName: quicRejectLabel,
        targetGroupId: null,
      });
      mainQuicEmitted = true;
      mainQuicPending = false;
    }
  };
  const mainPipeline = resolveEffectiveRulePipeline({
    ruleSets: plan.ruleSets,
    customRules: plan.customRules,
    ruleOrder: plan.ir.ruleOrder,
  });
  for (const entry of mainPipeline) {
    if (entry.kind === 'overseas-doh') {
      mainQuicPending = true;
      continue;
    }
    if (entry.kind === 'custom') {
      const rule = entry.rule;
      if (!rule.enabled) continue;
      if (rule.position !== 'top') {
        flushMainQuic();
      }
      if (!ruleAppliesToPort(rule, 'main') || !ruleAppliesToPlatform(rule, plan.platform)) continue;
      mainRules.push({
        id: `main:custom:${rule.id}`,
        kind: 'custom',
        label: `${rule.type},${rule.value}`,
        ...(rule.noResolve ? { detail: 'no-resolve' } : {}),
        targetName: resolveTargetDisplayName(rule.target, plan.groupById, isSingbox),
        targetGroupId: resolveTargetGroupId(rule.target),
      });
    } else if (entry.kind === 'ruleset') {
      const rs = entry.ruleSet;
      if (!rs.enabled) continue;
      if (rs.catalogId === 'builtin-final' || rs.id === 'builtin-final') continue;
      const isLeadingLan =
        LEADING_LAN_RULESET_IDS.has(rs.id) ||
        (rs.catalogId ? LEADING_LAN_RULESET_IDS.has(rs.catalogId) : false);
      if (mainQuicPending && !isLeadingLan) {
        flushMainQuic();
      }
      const details: string[] = [rs.id];
      if (rs.noResolve) details.push('no-resolve');
      if (rs.excludedItems?.length) details.push(`排除 ${rs.excludedItems.length}`);
      mainRules.push({
        id: `main:rs:${rs.id}`,
        kind: 'ruleset',
        label: rs.name,
        detail: details.join(' · '),
        targetName: resolveTargetDisplayName(rs.target, plan.groupById, isSingbox),
        targetGroupId: resolveTargetGroupId(rs.target),
      });
    }
  }
  flushMainQuic();
  mainRules.push({
    id: 'main:fallback',
    kind: 'fallback',
    label: 'MATCH 兜底流量',
    targetName: finalTargetName,
    targetGroupId: finalTargetGroupId,
  });

  ports.push({
    id: 'main',
    port: plan.ir.clientBase.mixedPort ?? 7890,
    name: '主入站端口',
    protocol: 'mixed',
    routingMode: 'main-rules',
    bypassLanAndCn: false,
    defaultTargetName: finalTargetName,
    defaultTargetGroupId: finalTargetGroupId,
    rules: mainRules,
  });

  // 2. Enabled secondary ports (already composed/filtered by multiPortPack & multiPortEnabled)
  {
    const usedPorts = new Set<number>([plan.ir.clientBase.mixedPort ?? 7890]);
    const ruleSetById = new Map(plan.ruleSets.map((r) => [r.id, r]));
    const findRuleSet = (id: string) =>
      ruleSetById.get(id) ?? plan.ruleSets.find((r) => r.catalogId === id);

    for (const binding of plan.ir.portBindings ?? []) {
      if (!binding.enabled || usedPorts.has(binding.port)) continue;
      usedPorts.add(binding.port);
      const bindingTargetName = resolveTargetDisplayName(binding.target, plan.groupById, isSingbox);
      const bindingTargetGroupId = resolveTargetGroupId(binding.target);
      const portRules: ClientViewPortRule[] = [];

      if (binding.routingMode === 'direct-proxy' && !binding.bypassLanAndCn) {
        portRules.push({
          id: `${binding.id}:direct-all`,
          kind: 'fallback',
          label: '全部流量强制直通（不经过分流规则）',
          targetName: bindingTargetName,
          targetGroupId: bindingTargetGroupId,
        });
      } else {
        if (binding.bypassLanAndCn) {
          portRules.push({
            id: `${binding.id}:bypass-lan`,
            kind: 'bypass',
            label: '局域网与私有网络绕行',
            detail: 'LAN / Private IP',
            targetName: directLabel,
            targetGroupId: null,
          });
        }

        if (quicBlockEnabled) {
          portRules.push({
            id: `${binding.id}:block-quic`,
            kind: 'bypass',
            label: '阻断 QUIC（防 AI 流式断流，自动回退 TCP）',
            detail: isSingbox ? 'protocol=quic' : 'UDP/443',
            targetName: quicRejectLabel,
            targetGroupId: null,
          });
        }

        for (const rule of plan.customRules) {
          if (!rule.enabled || rule.position !== 'top') continue;
          if (!ruleAppliesToPort(rule, binding.id) || !ruleAppliesToPlatform(rule, plan.platform)) {
            continue;
          }
          const resolvedPortTarget = resolvePortCustomRuleTarget(rule, binding, plan.ir.groups);
          portRules.push({
            id: `${binding.id}:custom-top:${rule.id}`,
            kind: 'custom',
            label: `${rule.type},${rule.value}`,
            targetName: resolveTargetDisplayName(resolvedPortTarget, plan.groupById, isSingbox),
            targetGroupId: resolveTargetGroupId(resolvedPortTarget),
          });
        }

        if (binding.routingMode === 'sub-rules') {
          for (const [mIdx, mapping] of (binding.ruleMappings ?? []).entries()) {
            const mapTargetName = resolveTargetDisplayName(
              mapping.target,
              plan.groupById,
              isSingbox,
            );
            const mapTargetGroupId = resolveTargetGroupId(mapping.target);
            for (const rsId of mapping.ruleSetIds) {
              const rs = findRuleSet(rsId);
              if (rs && !rs.enabled) continue;
              const details: string[] = [rsId];
              if (rs?.excludedItems?.length) details.push(`排除 ${rs.excludedItems.length}`);
              portRules.push({
                id: `${binding.id}:map:${mIdx}:${rsId}`,
                kind: 'ruleset',
                label: rs?.name ?? rsId,
                detail: details.join(' · '),
                targetName: mapTargetName,
                targetGroupId: mapTargetGroupId,
              });
            }
          }
        }

        if (binding.bypassLanAndCn) {
          portRules.push({
            id: `${binding.id}:bypass-cn`,
            kind: 'bypass',
            label: '中国大陆域名与 IP 绕行',
            detail: 'China Domain / GEOIP,CN',
            targetName: directLabel,
            targetGroupId: null,
          });
        }

        for (const rule of plan.customRules) {
          if (!rule.enabled || rule.position === 'top') continue;
          if (!ruleAppliesToPort(rule, binding.id) || !ruleAppliesToPlatform(rule, plan.platform)) {
            continue;
          }
          const resolvedPortTarget = resolvePortCustomRuleTarget(rule, binding, plan.ir.groups);
          portRules.push({
            id: `${binding.id}:custom-bottom:${rule.id}`,
            kind: 'custom',
            label: `${rule.type},${rule.value}`,
            targetName: resolveTargetDisplayName(resolvedPortTarget, plan.groupById, isSingbox),
            targetGroupId: resolveTargetGroupId(resolvedPortTarget),
          });
        }

        portRules.push({
          id: `${binding.id}:fallback`,
          kind: 'fallback',
          label: '未命中默认兜底 (MATCH)',
          targetName: bindingTargetName,
          targetGroupId: bindingTargetGroupId,
        });
      }

      ports.push({
        id: binding.id,
        port: binding.port,
        name: binding.name,
        protocol: binding.protocol,
        routingMode: binding.routingMode,
        bypassLanAndCn: binding.bypassLanAndCn,
        defaultTargetName: bindingTargetName,
        defaultTargetGroupId: bindingTargetGroupId,
        rules: portRules,
      });
    }
  }

  return {
    target,
    groups: clientGroups,
    prunedGroups,
    finalTargetName,
    survivingNodeCount: plan.stats.survivingNodeCount,
    rejectedRuleCount,
    ports,
  };
}
