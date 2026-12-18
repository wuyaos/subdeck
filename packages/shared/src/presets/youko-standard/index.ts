import { createDefaultTemplateIR } from '../../ir/defaults';
import type { TemplateIRv1 } from '../../ir/schema';
import { YOUKO_GROUPS } from './groups';
import { YOUKO_CUSTOM_RULES, YOUKO_RULE_SETS } from './rules';

export const YOUKO_STANDARD_TEMPLATE_IR: TemplateIRv1 = createDefaultTemplateIR({
  meta: {
    name: 'Youko 影音分流版',
    description:
      '迁移自 subboost-youko（14 策略组 / 47 规则集 / 25 自定义规则，含美/日/台/狮四区 AI 故障转移、Emby 专有分流与中国 ASN 直连）。',
    author: 'Youko',
    tags: ['youko', 'emby', 'cn-asn', 'split-routing'],
    presetOrigin: 'youko-standard',
  },
  groupDefaults: {
    testUrl: 'http://www.google.com/blank.html',
    intervalSec: 300,
    toleranceMs: 50,
    timeoutMs: 10000,
    lazy: false,
    maxFailedTimes: 2,
    expectedStatus: '204',
    groupEmoji: true,
    weakRegionThreshold: 0,
  },
  groups: YOUKO_GROUPS,
  ruleSets: YOUKO_RULE_SETS,
  customRules: YOUKO_CUSTOM_RULES,
  finalTarget: { kind: 'group', groupId: 'my-final' },
  dns: {
    enabled: true,
    preset: 'anti-leak-fakeip',
    mode: 'fake-ip',
    ipv6: false,
    respectRules: true,
    dnsProxyGroupId: 'my-proxy',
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
  clientBase: {
    fullConfig: true,
    mixedPort: 7897,
    allowLan: true,
    unifiedDelay: true,
    tcpConcurrent: true,
    blockQuic: true,
    singboxTun: true,
    singboxClashApi: true,
  },
});
