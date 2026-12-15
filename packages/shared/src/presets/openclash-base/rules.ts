import type { ProxyGroupSpec, RuleSetBinding } from '../../ir/schema';
import { qureIconUrl } from '../icon-map';
import { OPENCLASH_RULESET_CATALOG, toRuleSetBinding } from '../ruleset-catalog';
import { matcher } from './dns-tun';

export function openclashRegionGroups(): ProxyGroupSpec[] {
  return [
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
  ];
}

export function buildOpenClashRuleSets(excludedIds: ReadonlySet<string>): RuleSetBinding[] {
  return OPENCLASH_RULESET_CATALOG.filter((entry) => !excludedIds.has(entry.id)).map((entry) =>
    toRuleSetBinding(entry),
  );
}
