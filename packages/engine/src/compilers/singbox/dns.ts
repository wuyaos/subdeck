import type { TemplateIRv1 } from '@subdeck/shared';
import type { EnsureFn } from './route-rules';
import { MCX_SING_BASE } from './route-rules';

function parseDnsServerSpec(
  tag: string,
  rawUrl: string,
  bootstrapTag: string,
  detourTag?: string,
): Record<string, unknown> {
  const trimmed = rawUrl.trim();
  const isIp = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(trimmed);
  if (isIp) {
    return {
      tag,
      type: 'udp',
      server: trimmed,
      ...(detourTag ? { detour: detourTag } : {}),
    };
  }

  try {
    const u = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const hostIsIp =
      /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) ||
      (host.includes(':') && /^[0-9a-fA-F:]+$/.test(host));
    const proto = u.protocol.replace(':', '').toLowerCase();

    if (proto === 'https' || proto === 'h3') {
      return {
        tag,
        type: 'https',
        server: host,
        path: u.pathname && u.pathname !== '/' ? u.pathname : '/dns-query',
        ...(!hostIsIp ? { domain_resolver: bootstrapTag } : {}),
        ...(detourTag ? { detour: detourTag } : {}),
      };
    }
    if (proto === 'tls') {
      return {
        tag,
        type: 'tls',
        server: host,
        ...(!hostIsIp ? { domain_resolver: bootstrapTag } : {}),
        ...(detourTag ? { detour: detourTag } : {}),
      };
    }
    if (proto === 'quic') {
      return {
        tag,
        type: 'quic',
        server: host,
        ...(!hostIsIp ? { domain_resolver: bootstrapTag } : {}),
        ...(detourTag ? { detour: detourTag } : {}),
      };
    }
    return {
      tag,
      type: 'udp',
      server: host,
      ...(!hostIsIp ? { domain_resolver: bootstrapTag } : {}),
      ...(detourTag ? { detour: detourTag } : {}),
    };
  } catch {
    return {
      tag,
      type: 'udp',
      server: trimmed,
      ...(detourTag ? { detour: detourTag } : {}),
    };
  }
}

export function compileSingboxDns(
  ir: TemplateIRv1,
  dnsProxyTag: string,
  config: Record<string, unknown>,
  ensureRemoteRuleSet: EnsureFn,
): void {
  const dns = ir.dns;
  const bootstrapIp = dns.bootstrapDns[0] ?? '223.5.5.5';
  const localUrl = dns.domesticDns[0] ?? 'https://223.5.5.5/dns-query';
  const remoteUrl = dns.overseasDns[0] ?? 'https://1.1.1.1/dns-query';
  const isFakeIp = dns.mode === 'fake-ip';

  const servers: Record<string, unknown>[] = [
    { tag: 'dns-bootstrap', type: 'udp', server: bootstrapIp },
    parseDnsServerSpec('dns-local', localUrl, 'dns-bootstrap'),
    parseDnsServerSpec(
      'dns-remote',
      remoteUrl,
      'dns-local',
      dns.respectRules && dnsProxyTag !== 'direct' ? dnsProxyTag : undefined,
    ),
  ];

  if (isFakeIp) {
    servers.push({
      tag: 'dns-fakeip',
      type: 'fakeip',
      inet4_range: dns.fakeIpRangeV4,
      ...(dns.ipv6 ? { inet6_range: dns.fakeIpRangeV6 } : {}),
    });
  }

  if (Object.keys(dns.hosts).length > 0) {
    servers.push({
      tag: 'dns-hosts',
      type: 'hosts',
      predefined: dns.hosts,
    });
  }

  ensureRemoteRuleSet('geosite-cn', `${MCX_SING_BASE}/geosite/cn.srs`, 'binary');
  ensureRemoteRuleSet(
    'geosite-category-ai-!cn',
    `${MCX_SING_BASE}/geosite/category-ai-!cn.srs`,
    'binary',
  );
  ensureRemoteRuleSet(
    'geosite-geolocation-!cn',
    `${MCX_SING_BASE}/geosite/geolocation-!cn.srs`,
    'binary',
  );

  const dnsRules: Record<string, unknown>[] = [
    { clash_mode: 'direct', server: 'dns-local' },
    { clash_mode: 'global', server: isFakeIp ? 'dns-fakeip' : 'dns-remote' },
  ];

  if (isFakeIp && dns.windowsNcsiBypass) {
    dnsRules.push({
      domain_suffix: [
        'msftconnecttest.com',
        'msftncsi.com',
        'lan',
        'local',
        'localhost',
        'home.arpa',
        'test',
      ],
      server: 'dns-local',
    });
  }

  dnsRules.push(
    { rule_set: ['geosite-cn'], server: 'dns-local' },
    { rule_set: ['geosite-category-ai-!cn'], server: isFakeIp ? 'dns-fakeip' : 'dns-remote' },
    { rule_set: ['geosite-geolocation-!cn'], server: isFakeIp ? 'dns-fakeip' : 'dns-remote' },
  );

  if (isFakeIp) {
    dnsRules.push({ query_type: ['A', 'AAAA'], server: 'dns-fakeip' });
  }

  config.dns = {
    servers,
    rules: dnsRules,
    strategy: dns.ipv6 ? 'prefer_ipv4' : 'ipv4_only',
    independent_cache: true,
    final: 'dns-remote',
  };
}
