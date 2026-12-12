import { ProxyGroupSpecSchema, type ProxyGroupSpec, type TemplateIRv1 } from '../ir/schema';
import { buildOpenClashPreset } from './openclash-base';
import { qureIconUrl } from './icon-map';

const baseMultiport = buildOpenClashPreset({
  presetOrigin: 'openclash-multiport',
  name: 'OpenClash 三端口版',
  description:
    '29 策略组 / 46 规则集 / 3 端口分流（7890 主规则 + 17890 AI/开发/刮削独立子规则 + 27890 纯代理直通，不含链式代理）',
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
      target: { kind: 'group', groupId: 'proxy' },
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
          ],
          target: { kind: 'group', groupId: 'ai' },
        },
        {
          ruleSetIds: ['oc-scraper-jp'],
          target: { kind: 'group', groupId: 'scraper-jp' },
        },
        {
          ruleSetIds: ['oc-scraper-nojp'],
          target: { kind: 'group', groupId: 'scraper' },
        },
        {
          ruleSetIds: [
            'oc-developer',
            'acl-developer',
            'acl-docker',
            'acl-jetbrains',
            'bm7-google',
            'acl-proxy-gfwlist',
            'acl-proxy-lite',
          ],
          target: { kind: 'group', groupId: 'developer' },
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

const DIRECT_27890_GROUP: ProxyGroupSpec = ProxyGroupSpecSchema.parse({
  id: 'direct-27890',
  name: '🌐 27890纯代理',
  type: 'select',
  icon: qureIconUrl('Global.png'),
  hidden: false,
  members: [
    { kind: 'group', groupId: 'auto' },
    { kind: 'group', groupId: 'fallback' },
    { kind: 'group', groupId: 'load-balance' },
    { kind: 'group', groupId: 'auto-hk' },
    { kind: 'group', groupId: 'auto-tw' },
    { kind: 'group', groupId: 'auto-cn' },
    { kind: 'group', groupId: 'auto-sg' },
    { kind: 'group', groupId: 'auto-jp' },
    { kind: 'group', groupId: 'auto-us' },
    { kind: 'group', groupId: 'auto-other' },
    {
      kind: 'dynamic',
      matcher: {
        includeAll: true,
      },
    },
  ],
});

export const OPENCLASH_MULTIPORT_TEMPLATE_IR: TemplateIRv1 = {
  ...baseMultiport,
  groups: [
    baseMultiport.groups[0]!,
    DIRECT_27890_GROUP,
    ...baseMultiport.groups.slice(1),
  ],
};
