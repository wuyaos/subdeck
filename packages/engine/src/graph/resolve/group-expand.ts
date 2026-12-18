import {
  applyMultiPortPack,
  type ClientViewPrunedGroup,
  type ProxyGroupSpec,
  type QueryOverrides,
  type TemplateIRv1,
} from '@subdeck/shared';
import type { EmptyGuardResult } from '../empty-guard';
import { rewriteTargetRef } from '../empty-guard';
import type { ExpandedRelayData } from '../relay';
import type { ThresholdFoldResult } from '../threshold';

export function applyQueryOverrides(ir: TemplateIRv1, overrides?: QueryOverrides): TemplateIRv1 {
  if (!overrides) return ir;
  const baseIr = overrides.multiPortPack ? applyMultiPortPack(ir, overrides.multiPortPack) : ir;
  return {
    ...baseIr,
    dns: {
      ...baseIr.dns,
      ...(overrides.ipv6 !== undefined ? { ipv6: overrides.ipv6 } : {}),
      ...(overrides.dnsMode !== undefined ? { mode: overrides.dnsMode } : {}),
    },
    ...(overrides.multiPortEnabled === false
      ? {
          portBindings: (baseIr.portBindings ?? []).map((b) => ({ ...b, enabled: false })),
        }
      : {}),
    groupDefaults: {
      ...baseIr.groupDefaults,
      ...(overrides.threshold !== undefined ? { weakRegionThreshold: overrides.threshold } : {}),
      ...(overrides.groupEmoji !== undefined ? { groupEmoji: overrides.groupEmoji } : {}),
    },
    clientBase: {
      ...baseIr.clientBase,
      ...(overrides.full !== undefined ? { fullConfig: overrides.full } : {}),
      ...(overrides.blockQuic !== undefined ? { blockQuic: overrides.blockQuic } : {}),
    },
  };
}

export function collectPrunedGroups(
  foldedGroupRedirect: ThresholdFoldResult['foldedGroupRedirect'],
  prunedGroupIds: EmptyGuardResult['prunedGroupIds'],
  expanded: ExpandedRelayData,
  expandedGroupById: ReadonlyMap<string, ProxyGroupSpec>,
): ClientViewPrunedGroup[] {
  const prunedGroups: ClientViewPrunedGroup[] = [];
  for (const [foldedId, sinkId] of foldedGroupRedirect.entries()) {
    const meta = expanded.metaByGroupId.get(foldedId);
    const grp = expandedGroupById.get(foldedId);
    const sinkGrp = expandedGroupById.get(sinkId);
    prunedGroups.push({
      id: foldedId,
      editorKind: meta?.editorKind ?? 'group',
      editorId: meta?.editorId ?? foldedId,
      name: grp?.name ?? foldedId,
      reason: `节点数少于阈值，已并入 ${sinkGrp?.name ?? sinkId}`,
    });
  }
  for (const prunedId of prunedGroupIds) {
    const meta = expanded.metaByGroupId.get(prunedId);
    const grp = expandedGroupById.get(prunedId);
    prunedGroups.push({
      id: prunedId,
      editorKind: meta?.editorKind ?? 'group',
      editorId: meta?.editorId ?? prunedId,
      name: grp?.name ?? prunedId,
      reason: meta?.editorKind?.startsWith('relay')
        ? '前置中转入口或落地节点为空，已自动清理'
        : '0 个可用成员，已自动清理',
    });
  }
  return prunedGroups;
}

export function rewriteTargetsAfterPruning(
  ir: TemplateIRv1,
  foldedGroupRedirect: ThresholdFoldResult['foldedGroupRedirect'],
  prunedGroupIds: EmptyGuardResult['prunedGroupIds'],
): {
  finalTarget: TemplateIRv1['finalTarget'];
  dnsProxyGroupId: TemplateIRv1['dns']['dnsProxyGroupId'];
  ruleSets: TemplateIRv1['ruleSets'];
  customRules: TemplateIRv1['customRules'];
} {
  // Rewrite finalTarget, dnsProxyGroupId, ruleSets, customRules
  let finalTarget = ir.finalTarget;
  if (finalTarget.kind === 'group') {
    const redirected = foldedGroupRedirect.get(finalTarget.groupId) ?? finalTarget.groupId;
    finalTarget = prunedGroupIds.has(redirected)
      ? { kind: 'builtin', target: 'DIRECT' }
      : { kind: 'group', groupId: redirected };
  }

  let dnsProxyGroupId = ir.dns.dnsProxyGroupId;
  if (dnsProxyGroupId) {
    const redirected = foldedGroupRedirect.get(dnsProxyGroupId) ?? dnsProxyGroupId;
    dnsProxyGroupId = prunedGroupIds.has(redirected) ? null : redirected;
  }

  const ruleSets = ir.ruleSets.map((rs) => ({
    ...rs,
    target: rewriteTargetRef(rs.target, foldedGroupRedirect, prunedGroupIds, finalTarget),
    ...(rs.excludeTarget
      ? {
          excludeTarget: rewriteTargetRef(
            rs.excludeTarget,
            foldedGroupRedirect,
            prunedGroupIds,
            finalTarget,
          ),
        }
      : {}),
  }));

  const customRules = ir.customRules.map((rule) => ({
    ...rule,
    target: rewriteTargetRef(rule.target, foldedGroupRedirect, prunedGroupIds, finalTarget),
  }));

  return { finalTarget, dnsProxyGroupId, ruleSets, customRules };
}
