import { createDefaultTemplateIR } from '../ir/defaults';
import type {
  GroupMemberRef,
  NodeMatcher,
  PortBinding,
  ProxyGroupSpec,
  RuleSetBinding,
  TemplateIRv1,
} from '../ir/schema';
import { qureIconUrl } from './icon-map';
import { OPENCLASH_RULESET_CATALOG, toRuleSetBinding } from './ruleset-catalog';

function matcher(partial: Partial<NodeMatcher>): NodeMatcher {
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

function grp(groupId: string): GroupMemberRef {
  return { kind: 'group', groupId };
}

const ALL_AUTO_IDS = [
  'manual-1',
  'manual-2',
  'auto',
  'fallback',
  'load-balance',
  'auto-hk',
  'auto-tw',
  'auto-cn',
  'auto-sg',
  'auto-jp',
  'auto-us',
  'auto-other',
] as const;

const ALL_AUTO_MEMBERS: GroupMemberRef[] = ALL_AUTO_IDS.map(grp);

export function buildOpenClashGroups(options: { includeAdBlock: boolean }): ProxyGroupSpec[] {
  const groups: ProxyGroupSpec[] = [
    {
      id: 'proxy',
      name: '节点选择',
      plainName: '节点选择',
      type: 'select',
      icon: qureIconUrl('Proxy.png'),
      hidden: false,
      members: [...ALL_AUTO_MEMBERS, { kind: 'builtin', target: 'DIRECT' }],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'manual-1',
      name: '手动选择1',
      plainName: '手动选择1',
      type: 'select',
      icon: qureIconUrl('Available.png'),
      hidden: false,
      members: [{ kind: 'dynamic', matcher: matcher({ includeAll: true, rawRegex: '.*' }) }],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'manual-2',
      name: '手动选择2',
      plainName: '手动选择2',
      type: 'select',
      icon: qureIconUrl('Available.png'),
      hidden: false,
      members: [{ kind: 'dynamic', matcher: matcher({ includeAll: true, rawRegex: '.*' }) }],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'onedrive',
      name: '微软云盘',
      plainName: '微软云盘',
      type: 'select',
      icon: qureIconUrl('OneDrive.png'),
      hidden: false,
      members: [{ kind: 'builtin', target: 'DIRECT' }, grp('proxy'), ...ALL_AUTO_MEMBERS],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'microsoft',
      name: '微软服务',
      plainName: '微软服务',
      type: 'select',
      icon: qureIconUrl('Microsoft.png'),
      hidden: false,
      members: [{ kind: 'builtin', target: 'DIRECT' }, grp('proxy'), ...ALL_AUTO_MEMBERS],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'pt-proxy',
      name: 'PT代理',
      plainName: 'PT代理',
      type: 'select',
      icon: qureIconUrl('Download.png'),
      hidden: false,
      members: [
        grp('proxy'),
        { kind: 'builtin', target: 'DIRECT' },
        grp('manual-1'),
        grp('manual-2'),
        grp('auto-hk'),
        grp('auto-jp'),
        grp('auto-us'),
        grp('auto-sg'),
        grp('auto-tw'),
      ],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'scraper',
      name: '刮削',
      plainName: '刮削',
      type: 'select',
      icon: qureIconUrl('Media.png'),
      hidden: false,
      members: [
        grp('lb-no-jp'),
        grp('proxy'),
        grp('auto-hk'),
        grp('auto-tw'),
        grp('auto-cn'),
        grp('auto-sg'),
        grp('auto-us'),
        grp('auto-other'),
      ],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'scraper-jp',
      name: '刮削日本',
      plainName: '刮削日本',
      type: 'select',
      icon: qureIconUrl('Japan.png'),
      hidden: false,
      members: [
        grp('auto-jp'),
        {
          kind: 'dynamic',
          matcher: matcher({
            includeAll: true,
            regions: ['JP'],
            rawRegex: '^(?!.*ℹ(?:️)?).*🇯🇵(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2})',
          }),
        },
      ],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'telegram',
      name: '电报消息',
      plainName: '电报消息',
      type: 'select',
      icon: qureIconUrl('Telegram.png'),
      hidden: false,
      members: [grp('proxy'), ...ALL_AUTO_MEMBERS, { kind: 'builtin', target: 'DIRECT' }],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'google-fcm',
      name: '谷歌FCM',
      plainName: '谷歌FCM',
      type: 'select',
      icon: qureIconUrl('Google_Search.png'),
      hidden: false,
      members: [{ kind: 'builtin', target: 'DIRECT' }, grp('proxy'), ...ALL_AUTO_MEMBERS],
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
        grp('auto-us'),
        grp('proxy'),
        grp('manual-1'),
        grp('manual-2'),
        grp('auto-hk'),
        grp('auto-tw'),
        grp('auto-cn'),
        grp('auto-sg'),
        grp('auto-jp'),
        grp('auto-other'),
        {
          kind: 'dynamic',
          matcher: matcher({
            includeAll: true,
            rawExcludeRegex: '香港|🇭🇰|HK|澳门|🇲🇴|MO|中国|🇨🇳|俄|🇷🇺|RU|0\\.1倍|0\\.01倍|下载',
          }),
        },
        { kind: 'builtin', target: 'DIRECT' },
      ],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'developer',
      name: '开发',
      plainName: '开发',
      type: 'select',
      icon: qureIconUrl('GitHub.png'),
      hidden: false,
      members: [grp('proxy'), ...ALL_AUTO_MEMBERS, { kind: 'builtin', target: 'DIRECT' }],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'foreign-media',
      name: '国外媒体',
      plainName: '国外媒体',
      type: 'select',
      icon: qureIconUrl('ForeignMedia.png'),
      hidden: false,
      members: [grp('proxy'), ...ALL_AUTO_MEMBERS, { kind: 'builtin', target: 'DIRECT' }],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'bilibili-hmt',
      name: '哔哩哔哩港澳台',
      plainName: '哔哩哔哩港澳台',
      type: 'select',
      icon: qureIconUrl('bilibili.png'),
      hidden: false,
      members: [
        grp('auto-cn'),
        grp('auto-hk'),
        grp('auto-tw'),
        grp('auto-sg'),
        grp('auto-other'),
        { kind: 'builtin', target: 'DIRECT' },
        grp('proxy'),
        grp('manual-1'),
        grp('manual-2'),
        grp('auto'),
        grp('fallback'),
        grp('load-balance'),
      ],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
  ];

  if (options.includeAdBlock) {
    groups.push({
      id: 'ad-block',
      name: '广告拦截',
      plainName: '广告拦截',
      type: 'select',
      icon: qureIconUrl('AdBlack.png'),
      hidden: false,
      members: [
        { kind: 'builtin', target: 'REJECT' },
        { kind: 'builtin', target: 'DIRECT' },
      ],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    });
  }

  groups.push(
    {
      id: 'direct',
      name: '全球直连',
      plainName: '全球直连',
      type: 'select',
      icon: qureIconUrl('Direct.png'),
      hidden: false,
      members: [{ kind: 'builtin', target: 'DIRECT' }],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'final',
      name: 'Final兜底',
      plainName: 'Final兜底',
      type: 'select',
      icon: qureIconUrl('Final.png'),
      hidden: false,
      members: [{ kind: 'builtin', target: 'DIRECT' }, grp('proxy'), ...ALL_AUTO_MEMBERS],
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
          matcher: matcher({ includeAll: true, rawRegex: '^(?!.*ℹ(?:️)?).*$' }),
        },
      ],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'fallback',
      name: '故障转移',
      plainName: '故障转移',
      type: 'fallback',
      icon: qureIconUrl('Available.png'),
      hidden: false,
      members: [
        {
          kind: 'dynamic',
          matcher: matcher({ includeAll: true, rawRegex: '^(?!.*ℹ(?:️)?).*$' }),
        },
      ],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'load-balance',
      name: '负载均衡',
      plainName: '负载均衡',
      type: 'load-balance',
      strategy: 'consistent-hashing',
      icon: qureIconUrl('Speedtest.png'),
      hidden: false,
      members: [
        {
          kind: 'dynamic',
          matcher: matcher({ includeAll: true, rawRegex: '^(?!.*ℹ(?:️)?).*$' }),
        },
      ],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'lb-no-jp',
      name: '负载均衡 非日本',
      plainName: '负载均衡 非日本',
      type: 'load-balance',
      strategy: 'consistent-hashing',
      icon: qureIconUrl('Speedtest.png'),
      hidden: false,
      members: [
        {
          kind: 'dynamic',
          matcher: matcher({
            includeAll: true,
            excludeRegions: ['JP'],
            rawRegex: '^(?!.*(日本|JP|Japan|🇯🇵))(?!.*ℹ(?:️)?).*$',
          }),
        },
      ],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'auto-hk',
      name: '香港自动',
      plainName: '香港自动',
      type: 'url-test',
      icon: qureIconUrl('Hong_Kong.png'),
      hidden: false,
      members: [
        {
          kind: 'dynamic',
          matcher: matcher({
            includeAll: true,
            regions: ['HK'],
            rawRegex: '^(?!.*ℹ(?:️)?).*🇭🇰(?!.*(?!🇨🇳)[\\u{1F1E6}-\\u{1F1FF}]{2})',
          }),
        },
      ],
      dialer: null,
      foldWhenWeak: true,
      isFoldableRegionGroup: true,
      isFallbackOtherGroup: false,
    },
    {
      id: 'auto-tw',
      name: '台湾自动',
      plainName: '台湾自动',
      type: 'url-test',
      icon: qureIconUrl('Taiwan.png'),
      hidden: false,
      members: [
        {
          kind: 'dynamic',
          matcher: matcher({
            includeAll: true,
            regions: ['TW'],
            rawRegex: '^(?!.*ℹ(?:️)?).*🇹🇼(?!.*(?!🇨🇳)[\\u{1F1E6}-\\u{1F1FF}]{2})',
          }),
        },
      ],
      dialer: null,
      foldWhenWeak: true,
      isFoldableRegionGroup: true,
      isFallbackOtherGroup: false,
    },
    {
      id: 'auto-cn',
      name: '中国自动',
      plainName: '中国自动',
      type: 'url-test',
      icon: qureIconUrl('China.png'),
      hidden: false,
      members: [
        {
          kind: 'dynamic',
          matcher: matcher({
            includeAll: true,
            regions: ['HK', 'TW', 'CN', 'MO'],
            rawRegex: '^(?!.*ℹ(?:️)?).*(🇭🇰|🇹🇼|🇨🇳|🇲🇴)(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2})',
          }),
        },
      ],
      dialer: null,
      foldWhenWeak: true,
      isFoldableRegionGroup: true,
      isFallbackOtherGroup: false,
    },
    {
      id: 'auto-sg',
      name: '狮城自动',
      plainName: '狮城自动',
      type: 'url-test',
      icon: qureIconUrl('Singapore.png'),
      hidden: false,
      members: [
        {
          kind: 'dynamic',
          matcher: matcher({
            includeAll: true,
            regions: ['SG'],
            rawRegex: '^(?!.*ℹ(?:️)?).*🇸🇬(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2})',
          }),
        },
      ],
      dialer: null,
      foldWhenWeak: true,
      isFoldableRegionGroup: true,
      isFallbackOtherGroup: false,
    },
    {
      id: 'auto-jp',
      name: '日本自动',
      plainName: '日本自动',
      type: 'url-test',
      icon: qureIconUrl('Japan.png'),
      hidden: false,
      members: [
        {
          kind: 'dynamic',
          matcher: matcher({
            includeAll: true,
            regions: ['JP'],
            rawRegex: '^(?!.*ℹ(?:️)?).*🇯🇵(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2})',
          }),
        },
      ],
      dialer: null,
      foldWhenWeak: true,
      isFoldableRegionGroup: true,
      isFallbackOtherGroup: false,
    },
    {
      id: 'auto-us',
      name: '美国自动',
      plainName: '美国自动',
      type: 'url-test',
      icon: qureIconUrl('United_States.png'),
      hidden: false,
      members: [
        {
          kind: 'dynamic',
          matcher: matcher({
            includeAll: true,
            regions: ['US'],
            rawRegex: '^(?!.*ℹ(?:️)?).*(🇺🇸|🇺🇲)(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2})',
          }),
        },
      ],
      dialer: null,
      foldWhenWeak: true,
      isFoldableRegionGroup: true,
      isFallbackOtherGroup: false,
    },
    {
      id: 'auto-other',
      name: '其他',
      plainName: '其他',
      type: 'url-test',
      icon: qureIconUrl('Global.png'),
      hidden: false,
      members: [
        {
          kind: 'dynamic',
          matcher: matcher({
            includeAll: true,
            regions: ['OTHER'],
            rawRegex:
              '^(?!.*ℹ(?:️)?)(?!.*(🇨🇳|🇭🇰|🇲🇴|🇹🇼|🇸🇬|🇯🇵|🇺🇸|🇺🇲)(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}))',
          }),
        },
      ],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: true,
    },
  );

  return groups;
}

export function buildOpenClashRuleSets(excludedIds: ReadonlySet<string>): RuleSetBinding[] {
  return OPENCLASH_RULESET_CATALOG.filter((entry) => !excludedIds.has(entry.id)).map((entry) =>
    toRuleSetBinding(entry),
  );
}

export function buildOpenClashPreset(params: {
  presetOrigin:
    | 'openclash-general'
    | 'openclash-router'
    | 'openclash-app-proxy'
    | 'openclash-multiport'
    | 'openclash-router-multiport';
  name: string;
  description: string;
  tags: string[];
  includeAdBlock: boolean;
  excludedRuleSetIds: ReadonlySet<string>;
  portBindings?: PortBinding[];
}): TemplateIRv1 {
  return createDefaultTemplateIR({
    meta: {
      name: params.name,
      description: params.description,
      author: 'OpenClash-Rules',
      tags: params.tags,
      presetOrigin: params.presetOrigin,
    },
    groups: buildOpenClashGroups({ includeAdBlock: params.includeAdBlock }),
    portBindings: params.portBindings ?? [],
    ruleSets: buildOpenClashRuleSets(params.excludedRuleSetIds),
    customRules: [],
    finalTarget: { kind: 'group', groupId: 'final' },
    dns: {
      enabled: true,
      preset: 'anti-leak-fakeip',
      mode: 'fake-ip',
      ipv6: false,
      respectRules: true,
      dnsProxyGroupId: 'proxy',
      bootstrapDns: ['223.5.5.5', '119.29.29.29'],
      domesticDns: ['https://223.5.5.5/dns-query', 'https://1.12.12.12/dns-query'],
      proxyServerDns: ['https://223.5.5.5/dns-query', 'https://1.12.12.12/dns-query'],
      overseasDns: ['https://1.1.1.1/dns-query', 'https://doh.dns.sb/dns-query'],
      windowsNcsiBypass: true,
      extraFakeIpBypass: [],
      fakeIpRangeV4: '198.18.0.1/16',
      fakeIpRangeV6: 'fc00::/18',
      hosts: {},
    },
  });
}
