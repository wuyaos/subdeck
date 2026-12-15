import type { ProxyGroupSpec, TargetRef, TemplateIRv1 } from '@subdeck/shared';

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
