import type { Diagnostic } from '@subdeck/shared';
import type { ResolvedCompilePlan } from '../../graph/types';
import {
  expandCustomRuleValuesForPlatform,
  hasActiveProcessRules,
  resolvePortCustomRuleTarget,
  ruleAppliesToPlatform,
  ruleAppliesToPort,
} from '../../rules/custom-rules';
import {
  LEADING_LAN_RULESET_CANDIDATES,
  parseExcludedItem,
  resolveExcludeBypassTarget,
} from '../../rules/pipeline-order';
import { resolveTargetName } from './proxies-groups';

export function applyClientBase(doc: Record<string, unknown>, plan: ResolvedCompilePlan): void {
  const { ir, customRules } = plan;
  // 1. Client base
  if (ir.clientBase.fullConfig) {
    doc['mixed-port'] = ir.clientBase.mixedPort;
    doc['allow-lan'] = ir.clientBase.allowLan;
    doc['bind-address'] = '*';
    doc.mode = 'rule';
    doc['unified-delay'] = ir.clientBase.unifiedDelay;
    doc['tcp-concurrent'] = ir.clientBase.tcpConcurrent;
    doc.ipv6 = ir.dns.ipv6;
    if (plan.platform === 'router' && !hasActiveProcessRules(customRules, plan.platform)) {
      doc['find-process-mode'] = 'off';
    }
    if (Object.keys(ir.dns.hosts).length > 0) {
      doc.hosts = ir.dns.hosts;
    }
  }
}

export function applyDns(doc: Record<string, unknown>, plan: ResolvedCompilePlan): void {
  const { ir } = plan;
  // 2. Anti-leak DNS (OpenClash-Rules clash/config.yaml)
  if (ir.dns.enabled) {
    const dns = ir.dns;
    const dnsBlock: Record<string, unknown> = {
      enable: true,
      listen: '0.0.0.0:1053',
      'enhanced-mode': dns.mode,
      'fake-ip-range': dns.fakeIpRangeV4,
      ...(dns.ipv6 && dns.mode === 'fake-ip' ? { 'fake-ip-range6': dns.fakeIpRangeV6 } : {}),
      'use-hosts': true,
      'use-system-hosts': true,
      ipv6: dns.ipv6,
      'cache-algorithm': 'arc',
      'respect-rules': dns.respectRules,
      'fallback-lazy-query': true,
      'default-nameserver': dns.bootstrapDns,
      nameserver: dns.domesticDns,
      ...(dns.respectRules ? { 'direct-nameserver': dns.domesticDns } : {}),
      'proxy-server-nameserver': dns.proxyServerDns,
      'nameserver-policy': {
        'geosite:cn': dns.domesticDns,
        'geosite:category-ai-!cn': dns.overseasDns,
        'geosite:geolocation-!cn': dns.overseasDns,
      },
      fallback: dns.overseasDns,
      'fallback-filter': {
        geoip: true,
        'geoip-code': 'CN',
        ipcidr: ['240.0.0.0/4', '0.0.0.0/32'],
      },
    };

    if (dns.mode === 'fake-ip') {
      dnsBlock['fake-ip-filter-mode'] = 'blacklist';
      dnsBlock['fake-ip-filter'] = [
        '*.lan',
        '*.localhost',
        '*.test',
        '*.local',
        '*.home.arpa',
        'geosite:private',
        'geosite:category-ntp',
        'stun.*.*',
        'stun.*.*.*',
        'WORKGROUP',
        ...(dns.windowsNcsiBypass
          ? ['msftconnecttest.com', '*.msftconnecttest.com', 'msftncsi.com', '*.msftncsi.com']
          : []),
        ...dns.extraFakeIpBypass,
      ];
    }

    doc.dns = dnsBlock;
  }
}

export function applySniffer(doc: Record<string, unknown>, plan: ResolvedCompilePlan): void {
  const { ir } = plan;
  const hasActivePorts = (ir.portBindings ?? []).some((b) => b.enabled);
  if (!ir.clientBase.fullConfig || (!ir.dns.enabled && !hasActivePorts)) return;
  doc.sniffer = {
    enable: true,
    'parse-pure-ip': true,
    'override-destination': false,
    sniff: {
      HTTP: {
        ports: [80, '8080-8880'],
        'override-destination': true,
      },
      TLS: {
        ports: [443, 8443],
        'override-destination': true,
      },
      QUIC: {
        ports: [443, 8443],
      },
    },
    'skip-domain': ['Mijia Cloud', '+.push.apple.com'],
  };
}

export function extractHostFromDnsUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
    return u.hostname.replace(/^\[|\]$/g, '') || null;
  } catch {
    return null;
  }
}

export function isIpv4(host: string): boolean {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host);
}

export function isIpv6(host: string): boolean {
  return host.includes(':') && /^[0-9a-fA-F:]+$/.test(host);
}

export function applyPortBindings(
  doc: Record<string, unknown>,
  plan: ResolvedCompilePlan,
  diagnostics: Diagnostic[],
): void {
  const { ir, groupById, ruleSets, customRules } = plan;
  // 6.7 Multi-port listeners & sub-rules (Port Bindings)
  const activePortBindings = (ir.portBindings ?? []).filter((b) => b.enabled);
  if (activePortBindings.length > 0) {
    const usedPorts = new Set<number>();
    if (ir.clientBase.fullConfig) {
      usedPorts.add(ir.clientBase.mixedPort);
    }

    const listeners: Record<string, unknown>[] = [];
    const subRulesMap: Record<string, string[]> = {};
    const providerIds = new Set(
      Object.keys((doc['rule-providers'] as Record<string, unknown> | undefined) ?? {}),
    );

    const findRuleSetById = (id: string) =>
      ruleSets.find((rs) => rs.id === id || rs.catalogId === id);

    for (const binding of activePortBindings) {
      if (usedPorts.has(binding.port)) {
        diagnostics.push({
          code: 'PORT_BINDING_CONFLICT',
          severity: 'warn',
          stage: 'compile',
          entityId: binding.id,
          message: `Port binding "${binding.name}" (${binding.port}) conflicts with an existing port and was skipped.`,
        });
        continue;
      }
      usedPorts.add(binding.port);

      const listenerName = `port-${binding.id}`;
      const listen = binding.listen?.trim() || (ir.clientBase.allowLan ? '0.0.0.0' : '127.0.0.1');
      const resolvedTarget = resolveTargetName(binding.target, groupById);

      if (binding.routingMode === 'direct-proxy' && !binding.bypassLanAndCn) {
        listeners.push({
          name: listenerName,
          type: binding.protocol,
          port: binding.port,
          listen,
          proxy: resolvedTarget,
        });
        continue;
      }

      const subRuleName = `sub-port-${binding.id}`;
      const subRules: string[] = [];

      if (binding.bypassLanAndCn) {
        for (const id of LEADING_LAN_RULESET_CANDIDATES) {
          const rs = findRuleSetById(id);
          if (rs && rs.enabled && providerIds.has(rs.id)) {
            subRules.push(`RULE-SET,${rs.id},DIRECT,no-resolve`);
          }
        }
        subRules.push('GEOIP,LAN,DIRECT,no-resolve');
      }

      if (ir.clientBase.blockQuic !== false) {
        subRules.push('AND,((NETWORK,UDP),(DST-PORT,443)),REJECT-DROP');
      }

      // Top custom rules scoped to this secondary port
      for (const rule of customRules) {
        if (!rule.enabled || rule.position !== 'top') continue;
        if (!ruleAppliesToPort(rule, binding.id) || !ruleAppliesToPlatform(rule, plan.platform))
          continue;
        const resolvedPortTarget = resolvePortCustomRuleTarget(rule, binding, ir.groups);
        const targetName = resolveTargetName(resolvedPortTarget, groupById);
        const suffix = rule.noResolve ? ',no-resolve' : '';
        for (const val of expandCustomRuleValuesForPlatform(rule, plan.platform)) {
          subRules.push(`${rule.type},${val},${targetName}${suffix}`);
        }
      }

      if (binding.routingMode === 'sub-rules') {
        for (const mapping of binding.ruleMappings ?? []) {
          const mapTarget = resolveTargetName(mapping.target, groupById);
          for (const rsId of mapping.ruleSetIds) {
            const rs = findRuleSetById(rsId);
            if (!rs || !rs.enabled) continue;
            if (rs.excludedItems && rs.excludedItems.length > 0) {
              const bypassTarget = resolveTargetName(
                resolveExcludeBypassTarget(rs, plan.finalTarget),
                groupById,
              );
              for (const rawItem of rs.excludedItems) {
                const parsed = parseExcludedItem(rawItem);
                if (!parsed) continue;
                const suffix = parsed.needsNoResolve ? ',no-resolve' : '';
                subRules.push(`${parsed.type},${parsed.value},${bypassTarget}${suffix}`);
              }
            }
            if (rs.sources.mihomo && providerIds.has(rs.id)) {
              subRules.push(`RULE-SET,${rs.id},${mapTarget}${rs.noResolve ? ',no-resolve' : ''}`);
            } else if (rs.sources.inlineRules) {
              for (const inline of rs.sources.inlineRules) {
                const hasNoResolve = /,\s*no-resolve\s*$/i.test(inline);
                const cleanInline = hasNoResolve
                  ? inline.replace(/,\s*no-resolve\s*$/i, '')
                  : inline;
                subRules.push(`${cleanInline},${mapTarget}${hasNoResolve ? ',no-resolve' : ''}`);
              }
            }
          }
        }
      }

      if (binding.bypassLanAndCn) {
        const cnDomainCandidates = [
          'acl-china-domain',
          'mcx-cn',
          'mcx-geolocation-cn',
          'dw-cn',
          'skk-domestic',
          'youko-cn-domain',
        ];
        const cnIpCandidates = [
          'acl-china-ip',
          'mcx-cn-ip',
          'dw-cnip',
          'skk-china-ip',
          'youko-cn-ip',
        ];
        const cnDomainRs = cnDomainCandidates
          .map((id) => findRuleSetById(id))
          .find((rs) => rs && providerIds.has(rs.id));
        const cnIpRs = cnIpCandidates
          .map((id) => findRuleSetById(id))
          .find((rs) => rs && providerIds.has(rs.id));

        if (cnDomainRs) {
          subRules.push(`RULE-SET,${cnDomainRs.id},DIRECT,no-resolve`);
        } else {
          subRules.push('GEOSITE,CN,DIRECT');
        }
        // Omit no-resolve on CN IP / GEOIP rules so domain requests not in CN domain lists still resolve & direct-route accurately
        if (cnIpRs) {
          subRules.push(`RULE-SET,${cnIpRs.id},DIRECT`);
        }
        subRules.push('GEOIP,CN,DIRECT');
      }

      // Before-final custom rules scoped to this secondary port
      for (const rule of customRules) {
        if (!rule.enabled || rule.position !== 'before-final') continue;
        if (!ruleAppliesToPort(rule, binding.id) || !ruleAppliesToPlatform(rule, plan.platform))
          continue;
        const resolvedPortTarget = resolvePortCustomRuleTarget(rule, binding, ir.groups);
        const targetName = resolveTargetName(resolvedPortTarget, groupById);
        const suffix = rule.noResolve ? ',no-resolve' : '';
        for (const val of expandCustomRuleValuesForPlatform(rule, plan.platform)) {
          subRules.push(`${rule.type},${val},${targetName}${suffix}`);
        }
      }

      subRules.push(`MATCH,${resolvedTarget}`);
      subRulesMap[subRuleName] = subRules;
      listeners.push({
        name: listenerName,
        type: binding.protocol,
        port: binding.port,
        listen,
        rule: subRuleName,
      });
    }

    if (listeners.length > 0) {
      doc.listeners = listeners;
    }
    if (Object.keys(subRulesMap).length > 0) {
      doc['sub-rules'] = subRulesMap;
    }
  }
}
