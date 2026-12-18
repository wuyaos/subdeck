import {
  type GroupMemberRef,
  type PortBinding,
  type PortBindingRuleMapping,
  type ProxyGroupSpec,
  ProxyGroupSpecSchema,
  type TemplateIRv1,
} from '../ir/schema';
import type { MultiPortPackId } from '../models/dtos/profiles';
import { qureIconUrl } from './icon-map';
import {
  AI_COMPLIANT_MATCHER,
  AI_QUALITY_SORT,
  createNodeMatcher,
  groupRef,
} from './shared-groups';

export const MULTIPORT_GROUP_IDS: ReadonlySet<string> = new Set([
  'port-17890-ai',
  'port-17890-proxy',
  'port-17890-scraper-jp',
  'port-17890-scraper-nojp',
  'direct-27890',
]);

const REGION_AUTO_IDS = [
  'auto-jp',
  'auto-sg',
  'auto-us',
  'auto-hk',
  'auto-tw',
  'auto-other',
] as const;

const NON_JP_REGION_AUTO_IDS = ['auto-hk', 'auto-tw', 'auto-sg', 'auto-us', 'auto-other'] as const;

const DEV_PROXY_RULESET_IDS = [
  'oc-developer',
  'acl-developer',
  'acl-docker',
  'acl-jetbrains',
  'acl-proxy-gfwlist',
  'acl-proxy-lite',
  'mcx-github',
] as const;

function collectReferencedGroupIdsOutsidePorts(ir: TemplateIRv1): Set<string> {
  const refs = new Set<string>();
  if (ir.finalTarget.kind === 'group') {
    refs.add(ir.finalTarget.groupId);
  }
  if (ir.dns.dnsProxyGroupId) {
    refs.add(ir.dns.dnsProxyGroupId);
  }
  for (const rs of ir.ruleSets) {
    if (rs.target.kind === 'group') refs.add(rs.target.groupId);
    if (rs.excludeTarget?.kind === 'group') refs.add(rs.excludeTarget.groupId);
  }
  for (const cr of ir.customRules) {
    if (cr.target.kind === 'group') refs.add(cr.target.groupId);
    if (cr.portTargets) {
      for (const target of Object.values(cr.portTargets)) {
        if (target.kind === 'group') refs.add(target.groupId);
      }
    }
  }
  for (const relay of ir.relayGroups) {
    for (const member of [...relay.relayMembers, ...relay.landingMembers]) {
      if (member.kind === 'group') refs.add(member.groupId);
    }
  }
  for (const group of ir.groups) {
    if (MULTIPORT_GROUP_IDS.has(group.id)) continue;
    if (group.dialer?.kind === 'group') refs.add(group.dialer.groupId);
    for (const member of group.members) {
      if (member.kind === 'group') refs.add(member.groupId);
    }
  }
  return refs;
}

function dedupGroupMembers(
  groupIds: Array<string | undefined>,
  trailing: GroupMemberRef[],
): GroupMemberRef[] {
  const seen = new Set<string>();
  const members: GroupMemberRef[] = [];
  for (const id of groupIds) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    members.push(groupRef(id));
  }
  members.push(...trailing);
  return members;
}

function resolveSemanticSlots(baseGroups: readonly ProxyGroupSpec[]) {
  const ids = new Set(baseGroups.map((g) => g.id));
  const has = (id: string): boolean => ids.has(id);
  const firstGroup = baseGroups[0]?.id;
  const firstSelect = baseGroups.find((g) => g.type === 'select')?.id ?? firstGroup;

  const proxyTarget = has('proxy') ? 'proxy' : has('my-proxy') ? 'my-proxy' : firstSelect;
  const aiTarget = has('ai')
    ? 'ai'
    : has('my-ai')
      ? 'my-ai'
      : has('proxy')
        ? 'proxy'
        : has('my-proxy')
          ? 'my-proxy'
          : firstGroup;
  const aiUsTarget = has('ai-us') ? 'ai-us' : has('auto-us') ? 'auto-us' : aiTarget;
  const aiJpTarget = has('ai-jp') ? 'ai-jp' : has('auto-jp') ? 'auto-jp' : aiTarget;
  const autoTarget = has('auto')
    ? 'auto'
    : has('my-auto-speedtest')
      ? 'my-auto-speedtest'
      : proxyTarget;
  const scraperJpTarget = has('scraper-jp')
    ? 'scraper-jp'
    : has('auto-jp')
      ? 'auto-jp'
      : proxyTarget;
  const lbNoJpTarget = has('lb-no-jp') ? 'lb-no-jp' : has('auto') ? 'auto' : proxyTarget;

  return {
    has,
    proxyTarget,
    aiTarget,
    aiUsTarget,
    aiJpTarget,
    autoTarget,
    scraperJpTarget,
    lbNoJpTarget,
    existingRegionAutos: REGION_AUTO_IDS.filter(has),
    existingNonJpRegionAutos: NON_JP_REGION_AUTO_IDS.filter(has),
  };
}

function buildPort17890AiGroup(slots: ReturnType<typeof resolveSemanticSlots>): ProxyGroupSpec {
  const aiMemberIds: Array<string | undefined> = [];
  if (slots.has('ai-us')) {
    aiMemberIds.push('ai-us');
  } else if (slots.aiUsTarget && slots.aiUsTarget !== slots.aiTarget) {
    aiMemberIds.push(slots.aiUsTarget);
  }
  if (slots.has('ai-jp')) {
    aiMemberIds.push('ai-jp');
  } else if (slots.aiJpTarget && slots.aiJpTarget !== slots.aiTarget) {
    aiMemberIds.push(slots.aiJpTarget);
  }
  if (slots.has('ai-tw')) {
    aiMemberIds.push('ai-tw');
  }
  if (slots.has('ai-sg')) {
    aiMemberIds.push('ai-sg');
  }
  aiMemberIds.push(slots.aiTarget);

  return ProxyGroupSpecSchema.parse({
    id: 'port-17890-ai',
    name: '🎯 17890-AI',
    plainName: '17890-AI',
    type: 'select',
    icon: qureIconUrl('AI.png'),
    hidden: false,
    members: dedupGroupMembers(aiMemberIds, [
      { kind: 'dynamic', matcher: { ...AI_COMPLIANT_MATCHER } },
    ]),
    qualitySort: { ...AI_QUALITY_SORT, preferredChecks: [...AI_QUALITY_SORT.preferredChecks] },
  });
}

function appendDedupedGroups(
  baseGroups: readonly ProxyGroupSpec[],
  extraGroups: readonly ProxyGroupSpec[],
): ProxyGroupSpec[] {
  const existingIds = new Set(baseGroups.map((g) => g.id));
  const result = [...baseGroups];
  for (const group of extraGroups) {
    if (!existingIds.has(group.id)) {
      existingIds.add(group.id);
      result.push(group);
    }
  }
  return result;
}

/**
 * Pure, orthogonal multi-port pack composer.
 * Composes or strips Tier 5 port-scoped groups and `portBindings` on any TemplateIRv1
 * without mutating the input IR.
 */
export function applyMultiPortPack(ir: TemplateIRv1, packId: MultiPortPackId): TemplateIRv1 {
  const referencedOutsidePorts = collectReferencedGroupIdsOutsidePorts(ir);
  const baseGroups = ir.groups.filter(
    (g) => !MULTIPORT_GROUP_IDS.has(g.id) || referencedOutsidePorts.has(g.id),
  );

  if (packId === 'none') {
    return {
      ...ir,
      groups: baseGroups,
      portBindings: [],
    };
  }

  const slots = resolveSemanticSlots(baseGroups);
  const port17890AiGroup = buildPort17890AiGroup(slots);

  if (packId === 'ai-isolated-single') {
    const portBindings: PortBinding[] = [
      {
        id: 'ai',
        name: '17890 AI 独立端口',
        enabled: true,
        protocol: 'mixed',
        port: 17890,
        routingMode: 'sub-rules',
        target: { kind: 'group', groupId: 'port-17890-ai' },
        bypassLanAndCn: true,
        ruleMappings: [],
      },
    ];
    return {
      ...ir,
      groups: appendDedupedGroups(baseGroups, [port17890AiGroup]),
      portBindings,
    };
  }

  // packId === 'ai-scraper-dual'
  const port17890ProxyGroup = ProxyGroupSpecSchema.parse({
    id: 'port-17890-proxy',
    name: '🎯 17890-代理',
    plainName: '17890-代理',
    type: 'select',
    icon: qureIconUrl('Proxy.png'),
    hidden: false,
    members: dedupGroupMembers(
      [slots.proxyTarget, slots.autoTarget, ...slots.existingRegionAutos],
      [{ kind: 'dynamic', matcher: createNodeMatcher({ includeAll: true }) }],
    ),
  });

  const port17890ScraperJpGroup = ProxyGroupSpecSchema.parse({
    id: 'port-17890-scraper-jp',
    name: '🎯 17890-刮削',
    plainName: '17890-刮削',
    type: 'select',
    icon: qureIconUrl('Japan.png'),
    hidden: false,
    members: dedupGroupMembers(
      [slots.scraperJpTarget],
      [{ kind: 'dynamic', matcher: createNodeMatcher({ includeAll: true, regions: ['JP'] }) }],
    ),
  });

  const port17890ScraperNoJpGroup = ProxyGroupSpecSchema.parse({
    id: 'port-17890-scraper-nojp',
    name: '🎯 17890-刮削nojp',
    plainName: '17890-刮削nojp',
    type: 'select',
    icon: qureIconUrl('Media.png'),
    hidden: false,
    members: dedupGroupMembers(
      [slots.lbNoJpTarget, ...slots.existingNonJpRegionAutos],
      [
        {
          kind: 'dynamic',
          matcher: createNodeMatcher({ includeAll: true, excludeRegions: ['JP'] }),
        },
      ],
    ),
  });

  const direct27890Group = ProxyGroupSpecSchema.parse({
    id: 'direct-27890',
    name: '🌐 27890纯代理',
    plainName: '27890纯代理',
    type: 'select',
    icon: qureIconUrl('Global.png'),
    hidden: false,
    members: dedupGroupMembers(
      [slots.proxyTarget, slots.autoTarget, ...slots.existingRegionAutos],
      [{ kind: 'dynamic', matcher: createNodeMatcher({ includeAll: true }) }],
    ),
  });

  const ruleSetIdSet = new Set(ir.ruleSets.map((rs) => rs.id));
  const ruleMappings: PortBindingRuleMapping[] = [];

  if (ruleSetIdSet.has('oc-custom-direct')) {
    ruleMappings.push({
      ruleSetIds: ['oc-custom-direct'],
      target: { kind: 'builtin', target: 'DIRECT' },
    });
  }

  const aiRuleSetIds = ir.ruleSets
    .filter(
      (rs) =>
        rs.category === 'ai' ||
        (rs.target.kind === 'group' &&
          (rs.target.groupId === 'ai' || rs.target.groupId === 'my-ai')),
    )
    .map((rs) => rs.id);
  const aiRuleSetIdSet = new Set(aiRuleSetIds);

  if (aiRuleSetIds.length > 0) {
    ruleMappings.push({
      ruleSetIds: aiRuleSetIds,
      target: { kind: 'group', groupId: 'port-17890-ai' },
    });
  }

  if (ruleSetIdSet.has('oc-scraper-jp')) {
    ruleMappings.push({
      ruleSetIds: ['oc-scraper-jp'],
      target: { kind: 'group', groupId: 'port-17890-scraper-jp' },
    });
  }

  if (ruleSetIdSet.has('oc-scraper-nojp')) {
    ruleMappings.push({
      ruleSetIds: ['oc-scraper-nojp'],
      target: { kind: 'group', groupId: 'port-17890-scraper-nojp' },
    });
  }

  const devProxyIdSet = new Set<string>();
  for (const rs of ir.ruleSets) {
    if (aiRuleSetIdSet.has(rs.id)) continue;
    if (
      rs.category === 'dev' ||
      (rs.target.kind === 'group' && rs.target.groupId === 'developer') ||
      (DEV_PROXY_RULESET_IDS as readonly string[]).includes(rs.id)
    ) {
      devProxyIdSet.add(rs.id);
    }
  }
  const devProxyRuleSetIds = [...devProxyIdSet];
  if (devProxyRuleSetIds.length > 0) {
    ruleMappings.push({
      ruleSetIds: devProxyRuleSetIds,
      target: { kind: 'group', groupId: 'port-17890-proxy' },
    });
  }

  const portBindings: PortBinding[] = [
    {
      id: 'ai',
      name: '17890 AI/开发独立分流',
      enabled: true,
      protocol: 'mixed',
      port: 17890,
      routingMode: 'sub-rules',
      target: { kind: 'group', groupId: 'port-17890-proxy' },
      bypassLanAndCn: true,
      ruleMappings,
    },
    {
      id: 'direct-node',
      name: '27890 纯代理直通',
      enabled: true,
      protocol: 'mixed',
      port: 27890,
      routingMode: 'direct-proxy',
      target: { kind: 'group', groupId: 'direct-27890' },
      bypassLanAndCn: false,
      ruleMappings: [],
    },
  ];

  const extraGroups: ProxyGroupSpec[] = [port17890AiGroup, port17890ProxyGroup];
  if (ruleSetIdSet.has('oc-scraper-jp')) {
    extraGroups.push(port17890ScraperJpGroup);
  }
  if (ruleSetIdSet.has('oc-scraper-nojp')) {
    extraGroups.push(port17890ScraperNoJpGroup);
  }
  extraGroups.push(direct27890Group);

  return {
    ...ir,
    groups: appendDedupedGroups(baseGroups, extraGroups),
    portBindings,
  };
}
