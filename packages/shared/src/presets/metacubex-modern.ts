import { createDefaultTemplateIR } from '../ir/defaults';
import type { ProxyGroupSpec, RuleSetBinding, TemplateIRv1 } from '../ir/schema';
import { qureIconUrl } from './icon-map';
import { RULESET_CATALOG_BY_ID, toRuleSetBinding } from './ruleset-catalog';
import {
  buildCoreTier1To3Groups,
  CORE_BUSINESS_FALLBACK_MEMBERS,
  createAntiLeakDnsConfig,
  groupRef,
} from './shared-groups';

function buildMetaCubeXTier4Groups(): ProxyGroupSpec[] {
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
      id: 'microsoft',
      name: '微软服务',
      plainName: '微软服务',
      type: 'select',
      icon: qureIconUrl('Microsoft.png'),
      hidden: false,
      members: [
        { kind: 'builtin', target: 'DIRECT' },
        groupRef('proxy'),
        ...CORE_BUSINESS_FALLBACK_MEMBERS,
      ],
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
      members: [
        { kind: 'builtin', target: 'DIRECT' },
        groupRef('proxy'),
        ...CORE_BUSINESS_FALLBACK_MEMBERS,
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

const METACUBEX_MODERN_RULESET_IDS: readonly string[] = [
  'mcx-category-ads-all',
  'mcx-private',
  'mcx-private-ip',
  'mcx-openai',
  'mcx-anthropic',
  'mcx-google-gemini',
  'mcx-xai',
  'mcx-perplexity',
  'mcx-apple-intelligence',
  'mcx-cursor',
  'mcx-category-ai-chat-not-cn',
  'mcx-github',
  'mcx-docker',
  'mcx-jetbrains',
  'mcx-category-dev',
  'mcx-telegram',
  'mcx-telegram-ip',
  'mcx-youtube',
  'mcx-netflix',
  'mcx-netflix-ip',
  'mcx-disney',
  'mcx-bilibili',
  'mcx-steam-cn',
  'mcx-steam',
  'mcx-onedrive',
  'mcx-microsoft',
  'mcx-apple',
  'mcx-icloud',
  'mcx-google',
  'mcx-google-ip',
  'mcx-cn',
  'mcx-cn-ip',
  'mcx-geolocation-not-cn',
];

const METACUBEX_MODERN_RULE_SETS: RuleSetBinding[] = METACUBEX_MODERN_RULESET_IDS.map((id) => {
  const entry = RULESET_CATALOG_BY_ID.get(id);
  if (!entry) {
    throw new Error(`Missing MetaCubeX catalog entry: ${id}`);
  }
  return toRuleSetBinding(entry);
});

export const METACUBEX_MODERN_TEMPLATE_IR: TemplateIRv1 = createDefaultTemplateIR({
  meta: {
    name: 'MetaCubeX 现代二进制版',
    description:
      '基于 MetaCubeX 官方 meta-rules-dat 全二进制规则集（五层策略架构 / 23 策略组 / 33 条 .mrs/.srs 双原生规则集，含美/日/台/狮四区 AI 故障转移，覆盖 OpenAI / Claude / Gemini / Cursor / 开发者套件与 SteamCN 直连）。',
    author: 'MetaCubeX',
    tags: ['metacubex', 'mrs', 'srs', 'binary', 'modern', 'ai', 'anti-leak-dns'],
    presetOrigin: 'metacubex-modern',
  },
  groups: [...buildCoreTier1To3Groups(), ...buildMetaCubeXTier4Groups()],
  portBindings: [],
  ruleSets: METACUBEX_MODERN_RULE_SETS,
  customRules: [],
  finalTarget: { kind: 'group', groupId: 'final' },
  dns: createAntiLeakDnsConfig('proxy'),
});
