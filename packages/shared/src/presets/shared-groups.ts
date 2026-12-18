import type { DnsConfig, GroupMemberRef, NodeMatcher, ProxyGroupSpec } from '../ir/schema';
import { qureIconUrl } from './icon-map';

export const AI_RESTRICTED_REGIONS: readonly string[] = ['HK', 'MO', 'CN', 'RU', 'BY', 'KP', 'IR'];
export const HIGH_RATE_EXCLUDE_KEYWORDS: readonly string[] = ['高倍', '家宽', '住宅', '3x', '5x'];
export const AI_PREFERRED_CHECKS: readonly string[] = ['openai', 'claude', 'gemini'];
export const AI_HEALTH_CHECK_URL = 'https://cp.cloudflare.com/generate_204';

export function createNodeMatcher(partial: Partial<NodeMatcher>): NodeMatcher {
  return {
    includeAll: false,
    regions: [],
    excludeRegions: [],
    keywords: [],
    excludeKeywords: [],
    sourceIds: [],
    protocols: [],
    ...partial,
  };
}

export function groupRef(groupId: string): GroupMemberRef {
  return { kind: 'group', groupId };
}

export const AI_QUALITY_SORT = {
  enabled: true,
  prioritizeResidential: true,
  preferredChecks: [...AI_PREFERRED_CHECKS],
} as const;

export const AI_COMPLIANT_MATCHER: NodeMatcher = createNodeMatcher({
  includeAll: true,
  excludeRegions: [...AI_RESTRICTED_REGIONS],
  onlyAlive: true,
  requireAnyCheck: [...AI_PREFERRED_CHECKS],
  excludeCnRedirect: true,
  excludeCfBlocked: true,
  preferActualRegion: true,
  minSurvivingNodes: 2,
});

export const CORE_BUSINESS_FALLBACK_MEMBERS: readonly GroupMemberRef[] = [
  groupRef('auto'),
  groupRef('manual-1'),
  groupRef('auto-hk'),
  groupRef('auto-tw'),
  groupRef('auto-sg'),
  groupRef('auto-jp'),
  groupRef('auto-us'),
  groupRef('auto-other'),
  groupRef('low-rate'),
];

/**
 * Tier 1: Core entry groups (`proxy`, `auto`, `manual-1`, `ai`).
 */
export function buildTier1CoreGroups(): ProxyGroupSpec[] {
  return [
    {
      id: 'proxy',
      name: '节点选择',
      plainName: '节点选择',
      type: 'select',
      icon: qureIconUrl('Proxy.png'),
      hidden: false,
      members: [...CORE_BUSINESS_FALLBACK_MEMBERS, { kind: 'builtin', target: 'DIRECT' }],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'auto',
      name: '自动选择',
      plainName: '自动选择',
      type: 'url-test',
      icon: qureIconUrl('Auto.png'),
      hidden: false,
      members: [
        {
          kind: 'dynamic',
          matcher: createNodeMatcher({
            includeAll: true,
            onlyAlive: true,
            maxMultiplier: 1.5,
            excludeKeywords: [...HIGH_RATE_EXCLUDE_KEYWORDS],
            excludeRegions: ['CN'],
            minSurvivingNodes: 2,
          }),
        },
      ],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'manual-1',
      name: '手动选择',
      plainName: '手动选择',
      type: 'select',
      icon: qureIconUrl('Available.png'),
      hidden: false,
      members: [{ kind: 'dynamic', matcher: createNodeMatcher({ includeAll: true }) }],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'ai',
      name: 'AI',
      plainName: 'AI',
      type: 'select',
      icon: qureIconUrl('AI.png'),
      hidden: false,
      members: [
        groupRef('ai-us'),
        groupRef('ai-jp'),
        groupRef('ai-tw'),
        groupRef('ai-sg'),
        { kind: 'dynamic', matcher: { ...AI_COMPLIANT_MATCHER } },
      ],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
      qualitySort: {
        enabled: AI_QUALITY_SORT.enabled,
        prioritizeResidential: AI_QUALITY_SORT.prioritizeResidential,
        preferredChecks: [...AI_QUALITY_SORT.preferredChecks],
      },
    },
  ];
}

/**
 * Tier 2: Regional AI auto groups (`ai-us`, `ai-jp`, `ai-tw`, `ai-sg`) using `fallback` + `qualitySort`.
 */
export function buildTier2AiAutoGroups(): ProxyGroupSpec[] {
  const buildRegionalAiFallback = (params: {
    id: string;
    name: string;
    region: string;
    iconFile: string;
  }): ProxyGroupSpec => ({
    id: params.id,
    name: params.name,
    plainName: params.name,
    type: 'fallback',
    icon: qureIconUrl(params.iconFile),
    hidden: false,
    members: [
      {
        kind: 'dynamic',
        matcher: createNodeMatcher({
          includeAll: true,
          regions: [params.region],
          onlyAlive: true,
          requireChecks: [...AI_PREFERRED_CHECKS],
          excludeCnRedirect: true,
          excludeCfBlocked: true,
          preferActualRegion: true,
          minSurvivingNodes: 3,
        }),
      },
    ],
    dialer: null,
    foldWhenWeak: false,
    isFoldableRegionGroup: false,
    isFallbackOtherGroup: false,
    qualitySort: {
      enabled: AI_QUALITY_SORT.enabled,
      prioritizeResidential: AI_QUALITY_SORT.prioritizeResidential,
      preferredChecks: [...AI_QUALITY_SORT.preferredChecks],
    },
    healthCheck: {
      url: AI_HEALTH_CHECK_URL,
      intervalSec: 180,
      timeoutMs: 5000,
      maxFailedTimes: 2,
    },
  });

  return [
    buildRegionalAiFallback({
      id: 'ai-us',
      name: 'AI-美国自动',
      region: 'US',
      iconFile: 'United_States.png',
    }),
    buildRegionalAiFallback({
      id: 'ai-jp',
      name: 'AI-日本自动',
      region: 'JP',
      iconFile: 'Japan.png',
    }),
    buildRegionalAiFallback({
      id: 'ai-tw',
      name: 'AI-台湾自动',
      region: 'TW',
      iconFile: 'Taiwan.png',
    }),
    buildRegionalAiFallback({
      id: 'ai-sg',
      name: 'AI-狮城自动',
      region: 'SG',
      iconFile: 'Singapore.png',
    }),
  ];
}

/**
 * Tier 3: Normal regional auto (`url-test`, <=1.5x, excluding high-rate/residential) + `low-rate`.
 */
export function buildTier3RegionGroups(): ProxyGroupSpec[] {
  const buildNormalRegionGroup = (params: {
    id: string;
    name: string;
    region: string;
    iconFile: string;
  }): ProxyGroupSpec => ({
    id: params.id,
    name: params.name,
    plainName: params.name,
    type: 'url-test',
    icon: qureIconUrl(params.iconFile),
    hidden: false,
    members: [
      {
        kind: 'dynamic',
        matcher: createNodeMatcher({
          includeAll: true,
          regions: [params.region],
          onlyAlive: true,
          maxMultiplier: 1.5,
          excludeKeywords: [...HIGH_RATE_EXCLUDE_KEYWORDS],
          minSurvivingNodes: 2,
        }),
      },
    ],
    dialer: null,
    foldWhenWeak: true,
    isFoldableRegionGroup: true,
    isFallbackOtherGroup: false,
  });

  return [
    buildNormalRegionGroup({
      id: 'auto-hk',
      name: '香港自动',
      region: 'HK',
      iconFile: 'Hong_Kong.png',
    }),
    buildNormalRegionGroup({
      id: 'auto-tw',
      name: '台湾自动',
      region: 'TW',
      iconFile: 'Taiwan.png',
    }),
    buildNormalRegionGroup({
      id: 'auto-sg',
      name: '狮城自动',
      region: 'SG',
      iconFile: 'Singapore.png',
    }),
    buildNormalRegionGroup({
      id: 'auto-jp',
      name: '日本自动',
      region: 'JP',
      iconFile: 'Japan.png',
    }),
    buildNormalRegionGroup({
      id: 'auto-us',
      name: '美国自动',
      region: 'US',
      iconFile: 'United_States.png',
    }),
    {
      id: 'auto-other',
      name: '其他地区',
      plainName: '其他地区',
      type: 'url-test',
      icon: qureIconUrl('Global.png'),
      hidden: false,
      members: [
        {
          kind: 'dynamic',
          matcher: createNodeMatcher({
            includeAll: true,
            regions: ['OTHER'],
            onlyAlive: true,
            maxMultiplier: 1.5,
            excludeKeywords: [...HIGH_RATE_EXCLUDE_KEYWORDS],
            minSurvivingNodes: 1,
          }),
        },
      ],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: true,
    },
    {
      id: 'low-rate',
      name: '低倍省流',
      plainName: '低倍省流',
      type: 'url-test',
      icon: qureIconUrl('Download.png'),
      hidden: false,
      members: [
        {
          kind: 'dynamic',
          matcher: createNodeMatcher({
            includeAll: true,
            onlyAlive: true,
            maxMultiplier: 0.5,
            minSurvivingNodes: 1,
          }),
        },
      ],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
  ];
}

export function buildCoreTier1To3Groups(): ProxyGroupSpec[] {
  return [...buildTier1CoreGroups(), ...buildTier2AiAutoGroups(), ...buildTier3RegionGroups()];
}

export function createAntiLeakDnsConfig(dnsProxyGroupId = 'proxy'): DnsConfig {
  return {
    enabled: true,
    preset: 'anti-leak-fakeip',
    mode: 'fake-ip',
    ipv6: false,
    respectRules: true,
    dnsProxyGroupId,
    bootstrapDns: ['223.5.5.5', '119.29.29.29'],
    domesticDns: ['https://223.5.5.5/dns-query', 'https://1.12.12.12/dns-query'],
    proxyServerDns: ['https://223.5.5.5/dns-query', 'https://1.12.12.12/dns-query'],
    overseasDns: ['https://1.1.1.1/dns-query', 'https://doh.dns.sb/dns-query'],
    windowsNcsiBypass: true,
    extraFakeIpBypass: [],
    fakeIpRangeV4: '198.18.0.1/16',
    fakeIpRangeV6: 'fc00::/18',
    hosts: {},
  };
}
