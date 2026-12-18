import { createDefaultTemplateIR } from '../ir/defaults';
import type { ProxyGroupSpec, RuleSetBinding, TemplateIRv1 } from '../ir/schema';
import { qureIconUrl } from './icon-map';
import {
  RULESET_CATALOG_BY_ID,
  SUKKA_RULESET_CATALOG,
  toRuleSetBinding,
} from './ruleset-catalog';
import {
  buildCoreTier1To3Groups,
  CORE_BUSINESS_FALLBACK_MEMBERS,
  createAntiLeakDnsConfig,
  groupRef,
} from './shared-groups';

function buildSukkaTier4Groups(): ProxyGroupSpec[] {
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

const SUKKA_GITHUB_ENTRY = RULESET_CATALOG_BY_ID.get('mcx-github');
if (!SUKKA_GITHUB_ENTRY) {
  throw new Error('Missing catalog entry: mcx-github');
}

const SUKKA_RULE_SETS: RuleSetBinding[] = SUKKA_RULESET_CATALOG.flatMap((entry) => {
  const binding = toRuleSetBinding(entry);
  if (entry.id === 'skk-ai') {
    return [binding, toRuleSetBinding(SUKKA_GITHUB_ENTRY)];
  }
  return [binding];
});

export const SUKKA_MINIMAL_TEMPLATE_IR: TemplateIRv1 = createDefaultTemplateIR({
  meta: {
    name: 'Sukka 极简高质版',
    description:
      '基于 ruleset.skk.moe 精选规则集（五层策略架构 / 21 策略组 / 13 条高净度分流规则，含四区 AI 故障转移、独立开发组与 sing-box 近似源）。',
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
