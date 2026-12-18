import { createDefaultTemplateIR } from '../ir/defaults';
import type { TemplateIRv1 } from '../ir/schema';

export const BLANK_TEMPLATE_IR: TemplateIRv1 = createDefaultTemplateIR({
  meta: {
    name: '空白策略方案',
    description: '不包含任何预设代理分组与规则集，从零开始构建自定义策略方案。',
    author: 'SubDeck',
    tags: ['blank', 'custom'],
    presetOrigin: 'blank',
  },
  groups: [
    {
      id: 'proxy',
      name: '节点选择',
      plainName: '节点选择',
      type: 'select',
      icon: 'https://cdn.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Proxy.png',
      hidden: false,
      members: [
        {
          kind: 'dynamic',
          matcher: {
            includeAll: true,
            regions: [],
            excludeRegions: [],
            keywords: [],
            excludeKeywords: [],
            sourceIds: [],
            protocols: [],
          },
        },
        { kind: 'builtin', target: 'DIRECT' },
      ],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    },
  ],
  ruleSets: [],
  customRules: [],
  finalTarget: { kind: 'group', groupId: 'proxy' },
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
