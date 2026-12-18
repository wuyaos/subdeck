import { createDefaultTemplateIR } from '../ir/defaults';
import type { ProxyGroupSpec, RuleSetBinding, TemplateIRv1 } from '../ir/schema';
import { qureIconUrl } from './icon-map';
import {
  DUSTINWIN_RULESET_CATALOG,
  RULESET_CATALOG_BY_ID,
  toRuleSetBinding,
} from './ruleset-catalog';
import {
  buildCoreTier1To3Groups,
  CORE_BUSINESS_FALLBACK_MEMBERS,
  createAntiLeakDnsConfig,
  groupRef,
} from './shared-groups';

function buildDustinWinTier4Groups(): ProxyGroupSpec[] {
  return [
    {
      id: 'developer',
      name: '开发',
      plainName: '开发',
      type: 'select',
      icon: qureIconUrl('GitHub.png'),
      hidden: false,
      members: [
        groupRef('proxy'),
        ...CORE_BUSINESS_FALLBACK_MEMBERS,
        { kind: 'builtin', target: 'DIRECT' },
      ],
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
      members: [
        groupRef('proxy'),
        ...CORE_BUSINESS_FALLBACK_MEMBERS,
        { kind: 'builtin', target: 'DIRECT' },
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
      members: [
        groupRef('proxy'),
        groupRef('auto'),
        groupRef('auto-sg'),
        groupRef('auto-hk'),
        groupRef('auto-jp'),
        groupRef('auto-us'),
        groupRef('auto-tw'),
        groupRef('auto-other'),
        groupRef('manual-1'),
        { kind: 'builtin', target: 'DIRECT' },
      ],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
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
      members: [
        groupRef('proxy'),
        { kind: 'builtin', target: 'DIRECT' },
        ...CORE_BUSINESS_FALLBACK_MEMBERS,
      ],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
  ];
}

function requireCatalogBinding(id: string): RuleSetBinding {
  const entry = RULESET_CATALOG_BY_ID.get(id);
  if (!entry) throw new Error(`Missing catalog entry: ${id}`);
  return toRuleSetBinding(entry);
}

// Insert mcx-github (dev) and mcx-telegram (domain, preventing Telegram domain/IP split-brain)
const DUSTINWIN_RULE_SETS: RuleSetBinding[] = DUSTINWIN_RULESET_CATALOG.flatMap((entry) => {
  const binding = toRuleSetBinding(entry);
  if (entry.id === 'dw-ai') {
    return [binding, requireCatalogBinding('mcx-github')];
  }
  if (entry.id === 'dw-telegramip') {
    return [requireCatalogBinding('mcx-telegram'), binding];
  }
  return [binding];
});

export const DUSTINWIN_BINARY_TEMPLATE_IR: TemplateIRv1 = createDefaultTemplateIR({
  meta: {
    name: 'DustinWin 二进制精简版',
    description:
      '基于 DustinWin/ruleset_geodata 精简二进制规则集（五层策略架构 / 21 策略组 / 14 条 .mrs/.srs 双原生规则集，含四区 AI 故障转移、独立开发组与 Telegram 域名防裂脑）。',
    author: 'DustinWin',
    tags: ['dustinwin', 'mrs', 'srs', 'binary', 'lightweight', 'anti-leak-dns'],
    presetOrigin: 'dustinwin-binary',
  },
  groups: [...buildCoreTier1To3Groups(), ...buildDustinWinTier4Groups()],
  portBindings: [],
  ruleSets: DUSTINWIN_RULE_SETS,
  customRules: [],
  finalTarget: { kind: 'group', groupId: 'final' },
  dns: createAntiLeakDnsConfig('proxy'),
});
