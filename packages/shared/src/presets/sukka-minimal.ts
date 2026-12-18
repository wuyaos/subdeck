import { createDefaultTemplateIR } from '../ir/defaults';
import type { ProxyGroupSpec, RuleSetBinding, TemplateIRv1 } from '../ir/schema';
import { qureIconUrl } from './icon-map';
import { SUKKA_RULESET_CATALOG, toRuleSetBinding } from './ruleset-catalog';
import {
  buildCoreTier1To3Groups,
  CORE_BUSINESS_FALLBACK_MEMBERS,
  createAntiLeakDnsConfig,
  groupRef,
} from './shared-groups';

function buildSukkaTier4Groups(): ProxyGroupSpec[] {
  return [
    {
      id: 'foreign-media',
      name: '国际流媒体',
      plainName: '国际流媒体',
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

const SUKKA_RULE_SETS: RuleSetBinding[] = SUKKA_RULESET_CATALOG.map((entry) =>
  toRuleSetBinding(entry),
);

export const SUKKA_MINIMAL_TEMPLATE_IR: TemplateIRv1 = createDefaultTemplateIR({
  meta: {
    name: 'Sukka 极简高质版',
    description:
      '基于 ruleset.skk.moe 精选规则集（五层策略架构 / 18 策略组 / 12 条高净度分流规则，附 MetaCubeX .srs 近似源兼容 sing-box）。',
    author: 'Sukka',
    tags: ['sukka', 'minimal', 'high-quality', 'anti-leak-dns'],
    presetOrigin: 'sukka-minimal',
  },
  groups: [...buildCoreTier1To3Groups(), ...buildSukkaTier4Groups()],
  portBindings: [],
  ruleSets: SUKKA_RULE_SETS,
  customRules: [],
  finalTarget: { kind: 'group', groupId: 'final' },
  dns: createAntiLeakDnsConfig('proxy'),
});
