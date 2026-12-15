import type { GroupMemberRef, NodeMatcher, ProxyGroupSpec } from '../../ir/schema';
import { qureIconUrl } from '../icon-map';

export function matcher(partial: Partial<NodeMatcher>): NodeMatcher {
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

export function grp(groupId: string): GroupMemberRef {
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
  ];
}
