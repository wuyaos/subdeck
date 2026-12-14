import type {
  BuiltinTarget,
  CustomRule,
  CustomRuleType,
  NodeMatcher,
  ProxyGroupSpec,
  ProxyProtocol,
  RelayGroupSpec,
  RuleSetBinding,
  RuleSetCategory,
  TargetRef,
  TemplateIRv1,
} from '@subdeck/shared';
import { detectGroupCycles } from '@/lib/ir-utils';

export const GROUP_TYPE_META: Record<
  ProxyGroupSpec['type'],
  { label: string; shortLabel: string; tone: 'indigo' | 'emerald' | 'amber' | 'sky' }
> = {
  select: { label: '手动选择', shortLabel: '手动', tone: 'indigo' },
  'url-test': { label: '自动测速', shortLabel: '测速', tone: 'emerald' },
  fallback: { label: '故障转移', shortLabel: '容灾', tone: 'amber' },
  'load-balance': { label: '负载均衡', shortLabel: '均衡', tone: 'sky' },
};

export const BUILTIN_TARGET_META: Record<
  BuiltinTarget,
  { label: string; desc: string; tone: 'emerald' | 'rose' | 'neutral' }
> = {
  DIRECT: { label: 'DIRECT 直连', desc: '不经过代理直接连接目标地址', tone: 'emerald' },
  REJECT: { label: 'REJECT 拦截', desc: '拒绝连接请求，常用于广告与追踪拦截', tone: 'rose' },
  REJECT_DROP: {
    label: 'REJECT_DROP 丢弃',
    desc: '静默丢弃数据包，不返回拒绝响应',
    tone: 'neutral',
  },
};

export const CATEGORY_LABELS: Record<RuleSetCategory, string> = {
  adblock: '广告拦截',
  ai: 'AI 服务',
  streaming: '流媒体',
  social: '社交通讯',
  dev: '开发工具',
  microsoft: '微软服务',
  apple: '苹果服务',
  google: '谷歌服务',
  china: '国内直连',
  pt: 'PT / 下载',
  scraper: '媒体刮削',
  custom: '其他规则',
};

export const CUSTOM_RULE_TYPES: CustomRuleType[] = [
  'DOMAIN-SUFFIX',
  'DOMAIN',
  'DOMAIN-KEYWORD',
  'IP-CIDR',
  'IP-CIDR6',
  'IP-ASN',
  'PROCESS-NAME',
  'GEOIP',
  'GEOSITE',
  'DST-PORT',
  'SRC-PORT',
  'SRC-IP-CIDR',
  'DOMAIN-REGEX',
  'URL-REGEX',
];

export const CUSTOM_RULE_PLACEHOLDERS: Record<CustomRuleType, string> = {
  'DOMAIN-SUFFIX': '例如 openai.com',
  DOMAIN: '例如 api.github.com',
  'DOMAIN-KEYWORD': '例如 google',
  'DOMAIN-REGEX': '例如 ^.*\\.example\\.com$',
  'IP-CIDR': '例如 192.168.0.0/16',
  'IP-CIDR6': '例如 2001:db8::/32',
  'IP-ASN': '例如 13335',
  'SRC-IP-CIDR': '例如 192.168.1.10/32',
  'DST-PORT': '例如 443',
  'SRC-PORT': '例如 7890',
  'PROCESS-NAME': '例如 qbittorrent.exe',
  'PROCESS-PATH': '例如 C:\\Program Files\\App\\app.exe',
  'PROCESS-PATH-REGEX': '例如 .*\\\\nodejs.*\\\\node\\.exe$',
  GEOIP: '例如 CN',
  GEOSITE: '例如 cn',
  'URL-REGEX': '例如 ^https://example\\.com/api',
};

export const PROTOCOLS: ProxyProtocol[] = [
  'vless',
  'vmess',
  'trojan',
  'ss',
  'hysteria2',
  'tuic',
  'wireguard',
  'socks5',
  'http',
  'anytls',
];

export function createEmptyMatcher(): NodeMatcher {
  return {
    includeAll: false,
    regions: [],
    excludeRegions: [],
    keywords: [],
    excludeKeywords: [],
    sourceIds: [],
    protocols: [],
  };
}

export function serializeTargetRef(ref: TargetRef): string {
  return ref.kind === 'builtin' ? `builtin:${ref.target}` : `group:${ref.groupId}`;
}

export function parseTargetRef(val: string): TargetRef {
  if (val.startsWith('builtin:')) {
    return { kind: 'builtin', target: val.slice(8) as BuiltinTarget };
  }
  return { kind: 'group', groupId: val.slice(6) };
}

export function targetsEqual(a: TargetRef, b: TargetRef): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'builtin' && b.kind === 'builtin') return a.target === b.target;
  if (a.kind === 'group' && b.kind === 'group') return a.groupId === b.groupId;
  return false;
}

export function getRelayExitGroupId(relayId: string): string {
  return `${relayId}:exit`;
}

export function getSelectableGroupsWithRelays(
  groups: readonly ProxyGroupSpec[],
  relayGroups: readonly RelayGroupSpec[] = [],
): ProxyGroupSpec[] {
  const relayAsGroups: ProxyGroupSpec[] = [];
  for (const r of relayGroups) {
    if (r.enabled === false) continue;
    relayAsGroups.push({
      id: getRelayExitGroupId(r.id),
      name: `${r.name} 落地`,
      type: 'select',
      hidden: false,
      members: r.landingMembers,
      dialer: { kind: 'group', groupId: r.id },
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    });
  }
  return [...groups, ...relayAsGroups];
}

export function formatTargetName(
  ref: TargetRef,
  groups: readonly ProxyGroupSpec[],
  relayGroups: readonly RelayGroupSpec[] = [],
): string {
  if (ref.kind === 'builtin') {
    return BUILTIN_TARGET_META[ref.target]?.label ?? ref.target;
  }
  const found = groups.find((g) => g.id === ref.groupId);
  if (found) return found.name;
  for (const r of relayGroups) {
    if (getRelayExitGroupId(r.id) === ref.groupId) return `${r.name} 落地`;
    if (r.id === ref.groupId) return r.name;
  }
  return `未知策略组 (${ref.groupId})`;
}

export function buildTargetOptions(
  groups: readonly ProxyGroupSpec[],
  relayGroups: readonly RelayGroupSpec[] = [],
): Array<{ value: string; label: string }> {
  const enabledRelays = relayGroups.filter((r) => r.enabled !== false);
  return [
    ...groups.map((g) => ({ value: `group:${g.id}`, label: `策略组 / ${g.name}` })),
    ...enabledRelays.map((r) => ({
      value: `group:${getRelayExitGroupId(r.id)}`,
      label: `中转落地 / ${r.name} 落地`,
    })),
    { value: 'builtin:DIRECT', label: 'DIRECT (直连)' },
    { value: 'builtin:REJECT', label: 'REJECT (拦截)' },
    { value: 'builtin:REJECT_DROP', label: 'REJECT_DROP (静默丢弃)' },
  ];
}

export interface TargetRuleCounts {
  total: number;
  enabled: number;
  ruleSets: number;
  customRules: number;
}

export function computeRuleCountsByTarget(ir: TemplateIRv1): Map<string, TargetRuleCounts> {
  const map = new Map<string, TargetRuleCounts>();
  const ensure = (key: string): TargetRuleCounts => {
    let entry = map.get(key);
    if (!entry) {
      entry = { total: 0, enabled: 0, ruleSets: 0, customRules: 0 };
      map.set(key, entry);
    }
    return entry;
  };

  for (const rs of ir.ruleSets) {
    const key = serializeTargetRef(rs.target);
    const entry = ensure(key);
    entry.total += 1;
    entry.ruleSets += 1;
    if (rs.enabled) entry.enabled += 1;
  }

  for (const cr of ir.customRules) {
    const key = serializeTargetRef(cr.target);
    const entry = ensure(key);
    entry.total += 1;
    entry.customRules += 1;
    if (cr.enabled) entry.enabled += 1;
  }

  return map;
}

export function duplicateGroupSpec(source: ProxyGroupSpec): ProxyGroupSpec {
  const cloned = structuredClone(source);
  const suffix = Math.random().toString(36).slice(2, 6);
  return {
    ...cloned,
    id: `grp_${Date.now().toString(36)}_${suffix}`,
    name: `${source.name} 副本`,
    plainName: source.plainName ? `${source.plainName} 副本` : undefined,
    isFallbackOtherGroup: false,
  };
}

export function wouldDialerCreateCycle(
  groups: readonly ProxyGroupSpec[],
  groupId: string,
  candidateDialerGroupId: string,
): boolean {
  const simulated = groups.map((g) =>
    g.id === groupId
      ? { ...g, dialer: { kind: 'group' as const, groupId: candidateDialerGroupId } }
      : g,
  );
  return detectGroupCycles(simulated).cycleGroupIds.has(groupId);
}

export function supportsNoResolve(type: CustomRuleType): boolean {
  return type === 'IP-CIDR' || type === 'IP-CIDR6' || type === 'IP-ASN' || type === 'GEOIP';
}

export function getCustomRulePositionIndex(
  customRules: readonly CustomRule[],
  ruleSets: readonly RuleSetBinding[],
  rule: CustomRule,
): number {
  const topRules = customRules.filter((r) => r.position === 'top');
  if (rule.position === 'top') {
    const idx = topRules.findIndex((r) => r.id === rule.id);
    return idx >= 0 ? idx + 1 : 1;
  }
  const beforeFinalRules = customRules.filter((r) => r.position === 'before-final');
  const idx = beforeFinalRules.findIndex((r) => r.id === rule.id);
  return topRules.length + ruleSets.length + (idx >= 0 ? idx + 1 : 1);
}

export function getRuleSetGlobalIndex(
  customRules: readonly CustomRule[],
  ruleSets: readonly RuleSetBinding[],
  ruleSetId: string,
): number {
  const topCount = customRules.filter((r) => r.position === 'top').length;
  const idx = ruleSets.findIndex((r) => r.id === ruleSetId);
  return topCount + (idx >= 0 ? idx + 1 : 1);
}
