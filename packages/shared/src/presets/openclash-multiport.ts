import { ProxyGroupSpecSchema, type ProxyGroupSpec, type TemplateIRv1 } from '../ir/schema';
import { buildOpenClashPreset } from './openclash-base';
import { qureIconUrl } from './icon-map';

const baseMultiport = buildOpenClashPreset({
  presetOrigin: 'openclash-multiport',
  name: 'OpenClash 三端口版',
  description:
    '33 策略组 / 46 规则集 / 3 端口独立策略组（7890 主规则 + 17890 AI/代理/刮削独立组 + 27890 纯代理直通，不含链式代理）',
  tags: ['openclash', 'multiport', '17890', '27890', 'ai'],
  includeAdBlock: true,
  excludedRuleSetIds: new Set(),
  portBindings: [
    {
      id: 'ai',
      name: '17890 AI/开发独立分流',
      enabled: true,
      protocol: 'mixed',
      port: 17890,
      routingMode: 'sub-rules',
      target: { kind: 'group', groupId: 'port-17890-proxy' },
      bypassLanAndCn: true,
      ruleMappings: [
        {
          ruleSetIds: [
            'oc-ai',
            'acl-ai',
            'vpsdance-google-ai',
            'vpsdance-cursor',
            'vpsdance-windsurf',
            '10ium-ai',
            'bm7-google',
          ],
          target: { kind: 'group', groupId: 'port-17890-ai' },
        },
        {
          ruleSetIds: ['oc-scraper-jp'],
          target: { kind: 'group', groupId: 'port-17890-scraper-jp' },
        },
        {
          ruleSetIds: ['oc-scraper-nojp'],
          target: { kind: 'group', groupId: 'port-17890-scraper-nojp' },
        },
        {
          ruleSetIds: [
            'oc-developer',
            'acl-developer',
            'acl-docker',
            'acl-jetbrains',
            'acl-proxy-gfwlist',
            'acl-proxy-lite',
          ],
          target: { kind: 'group', groupId: 'port-17890-proxy' },
        },
      ],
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
  ],
});

const PORT_17890_AI_GROUP: ProxyGroupSpec = ProxyGroupSpecSchema.parse({
  id: 'port-17890-ai',
  name: '🎯 17890-AI',
  type: 'select',
  icon: qureIconUrl('AI.png'),
  hidden: false,
  members: [
    { kind: 'group', groupId: 'auto-us' },
    { kind: 'group', groupId: 'auto-sg' },
    { kind: 'group', groupId: 'auto-jp' },
    { kind: 'group', groupId: 'auto' },
    {
      kind: 'dynamic',
      matcher: {
        includeAll: true,
        rawExcludeRegex: '香港|🇭🇰|HK|澳门|🇲🇴|MO|中国|🇨🇳|俄|🇷🇺|RU|0\\.1倍|0\\.01倍|下载',
      },
    },
  ],
});

const PORT_17890_PROXY_GROUP: ProxyGroupSpec = ProxyGroupSpecSchema.parse({
  id: 'port-17890-proxy',
  name: '🎯 17890-代理',
  type: 'select',
  icon: qureIconUrl('Proxy.png'),
  hidden: false,
  members: [
    { kind: 'group', groupId: 'auto-jp' },
    { kind: 'group', groupId: 'auto-sg' },
    { kind: 'group', groupId: 'auto-us' },
    { kind: 'group', groupId: 'auto' },
    { kind: 'group', groupId: 'fallback' },
    { kind: 'group', groupId: 'load-balance' },
    { kind: 'group', groupId: 'auto-hk' },
    { kind: 'group', groupId: 'auto-tw' },
    { kind: 'group', groupId: 'auto-cn' },
    { kind: 'group', groupId: 'auto-other' },
    { kind: 'dynamic', matcher: { includeAll: true } },
  ],
});

const PORT_17890_SCRAPER_JP_GROUP: ProxyGroupSpec = ProxyGroupSpecSchema.parse({
  id: 'port-17890-scraper-jp',
  name: '🎯 17890-刮削',
  type: 'select',
  icon: qureIconUrl('Japan.png'),
  hidden: false,
  members: [
    { kind: 'group', groupId: 'auto-jp' },
    {
      kind: 'dynamic',
      matcher: {
        includeAll: true,
        rawRegex: '日本|🇯🇵|JP|Japan',
      },
    },
  ],
});

const PORT_17890_SCRAPER_NOJP_GROUP: ProxyGroupSpec = ProxyGroupSpecSchema.parse({
  id: 'port-17890-scraper-nojp',
  name: '🎯 17890-刮削nojp',
  type: 'select',
  icon: qureIconUrl('Media.png'),
  hidden: false,
  members: [
    { kind: 'group', groupId: 'lb-no-jp' },
    { kind: 'group', groupId: 'auto-hk' },
    { kind: 'group', groupId: 'auto-tw' },
    { kind: 'group', groupId: 'auto-sg' },
    { kind: 'group', groupId: 'auto-us' },
    { kind: 'group', groupId: 'auto-other' },
    {
      kind: 'dynamic',
      matcher: {
        includeAll: true,
        rawExcludeRegex: '日本|🇯🇵|JP|Japan',
      },
    },
  ],
});

const DIRECT_27890_GROUP: ProxyGroupSpec = ProxyGroupSpecSchema.parse({
  id: 'direct-27890',
  name: '🌐 27890纯代理',
  type: 'select',
  icon: qureIconUrl('Global.png'),
  hidden: false,
  members: [
    { kind: 'group', groupId: 'auto-jp' },
    { kind: 'group', groupId: 'auto-sg' },
    { kind: 'group', groupId: 'auto-us' },
    { kind: 'group', groupId: 'auto' },
    { kind: 'group', groupId: 'fallback' },
    { kind: 'group', groupId: 'load-balance' },
    { kind: 'group', groupId: 'auto-hk' },
    { kind: 'group', groupId: 'auto-tw' },
    { kind: 'group', groupId: 'auto-cn' },
    { kind: 'group', groupId: 'auto-other' },
    { kind: 'dynamic', matcher: { includeAll: true } },
  ],
});

export const OPENCLASH_MULTIPORT_TEMPLATE_IR: TemplateIRv1 = {
  ...baseMultiport,
  groups: [
    baseMultiport.groups[0]!,
    PORT_17890_AI_GROUP,
    PORT_17890_PROXY_GROUP,
    PORT_17890_SCRAPER_JP_GROUP,
    PORT_17890_SCRAPER_NOJP_GROUP,
    DIRECT_27890_GROUP,
    ...baseMultiport.groups.slice(1),
  ],
  ruleSets: baseMultiport.ruleSets.map((rs) =>
    rs.id === 'bm7-google' ? { ...rs, target: { kind: 'group', groupId: 'ai' } } : rs,
  ),
};
