import type { GroupMemberRef, NodeMatcher, ProxyGroupSpec } from '../../ir/schema';
import { qureIconUrl } from '../icon-map';
import { createNodeMatcher, groupRef } from '../shared-groups';

export function matcher(partial: Partial<NodeMatcher>): NodeMatcher {
  return createNodeMatcher(partial);
}

export function grp(groupId: string): GroupMemberRef {
  return groupRef(groupId);
}

const ALL_AUTO_IDS = [
  'auto',
  'manual-1',
  'auto-hk',
  'auto-tw',
  'auto-sg',
  'auto-jp',
  'auto-us',
  'auto-other',
  'low-rate',
  'fallback',
  'load-balance',
] as const;

export const ALL_AUTO_MEMBERS: GroupMemberRef[] = ALL_AUTO_IDS.map(grp);

export function openclashAdblockGroups(): ProxyGroupSpec[] {
  return [
    {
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
    },
  ];
}

export function openclashInfraGroups(): ProxyGroupSpec[] {
  return [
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
      members: [grp('proxy'), { kind: 'builtin', target: 'DIRECT' }, ...ALL_AUTO_MEMBERS],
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
      id: 'manual-2',
      name: '手动选择2',
      plainName: '手动选择2',
      type: 'select',
      icon: qureIconUrl('Available.png'),
      hidden: true,
      members: [{ kind: 'dynamic', matcher: matcher({ includeAll: true, rawRegex: '.*' }) }],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
    {
      id: 'auto-cn',
      name: '中国自动',
      plainName: '中国自动',
      type: 'url-test',
      icon: qureIconUrl('China.png'),
      hidden: true,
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
  ];
}
