import { createDefaultTemplateIR } from '../../ir/defaults';
import type { PortBinding, ProxyGroupSpec, TemplateIRv1 } from '../../ir/schema';
import { openclashAdblockGroups, openclashInfraGroups } from './dns-tun';
import { openclashPrimaryGroups } from './groups';
import { buildOpenClashRuleSets, openclashRegionGroups } from './rules';

export function buildOpenClashGroups(options: { includeAdBlock: boolean }): ProxyGroupSpec[] {
  const groups: ProxyGroupSpec[] = [...openclashPrimaryGroups()];

  if (options.includeAdBlock) {
    groups.push(...openclashAdblockGroups());
  }

  groups.push(...openclashInfraGroups(), ...openclashRegionGroups());

  return groups;
}

export { buildOpenClashRuleSets };

export function buildOpenClashPreset(params: {
  presetOrigin:
    | 'openclash-general'
    | 'openclash-router'
    | 'openclash-app-proxy'
    | 'openclash-multiport'
    | 'openclash-router-multiport';
  name: string;
  description: string;
  tags: string[];
  includeAdBlock: boolean;
  excludedRuleSetIds: ReadonlySet<string>;
  portBindings?: PortBinding[];
}): TemplateIRv1 {
  return createDefaultTemplateIR({
    meta: {
      name: params.name,
      description: params.description,
      author: 'OpenClash-Rules',
      tags: params.tags,
      presetOrigin: params.presetOrigin,
    },
    groups: buildOpenClashGroups({ includeAdBlock: params.includeAdBlock }),
    portBindings: params.portBindings ?? [],
    ruleSets: buildOpenClashRuleSets(params.excludedRuleSetIds),
    customRules: [],
    finalTarget: { kind: 'group', groupId: 'final' },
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
}
