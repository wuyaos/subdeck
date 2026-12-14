import type { BuiltinTarget, Diagnostic, ProxyProtocol, TargetRef } from '@subdeck/shared';
import yaml from 'yaml';
import type { ResolvedCompilePlan, ResolvedGroup, ResolvedProxyNode } from '../graph/types';
import {
  expandCustomRuleValuesForPlatform,
  hasActiveProcessRules,
  resolvePortCustomRuleTarget,
  ruleAppliesToPlatform,
  ruleAppliesToPort,
} from '../rules/custom-rules';
import { rewriteRuleSourceUrl } from './mirror';
import type { CompileOutput, CompilerPlugin } from './types';

const MIHOMO_PROTOCOLS: ReadonlySet<ProxyProtocol> = new Set([
  'vless',
  'vmess',
  'trojan',
  'ss',
  'hysteria2',
  'tuic',
  'wireguard',
  'socks5',
  'http',
  'anytls',
]);

function resolveBuiltinName(target: BuiltinTarget): string {
  if (target === 'REJECT_DROP') return 'REJECT-DROP';
  return target;
}

function resolveTargetName(
  target: TargetRef,
  groupById: ReadonlyMap<string, ResolvedGroup>,
): string {
  if (target.kind === 'builtin') {
    return resolveBuiltinName(target.target);
  }
  return groupById.get(target.groupId)?.displayName ?? 'DIRECT';
}

function serializeMihomoTransport(node: ResolvedProxyNode, out: Record<string, unknown>): void {
  const tr = node.transport;
  if (!tr || tr.type === 'tcp') return;
  out.network = tr.type === 'http' ? 'h2' : tr.type;

  if (tr.type === 'ws') {
    const wsOpts: Record<string, unknown> = {};
    if (tr.path) wsOpts.path = tr.path;
    if (tr.headers && Object.keys(tr.headers).length > 0) wsOpts.headers = tr.headers;
    if (tr.maxEarlyData !== undefined) wsOpts['max-early-data'] = tr.maxEarlyData;
    if (tr.earlyDataHeaderName) wsOpts['early-data-header-name'] = tr.earlyDataHeaderName;
    if (Object.keys(wsOpts).length > 0) out['ws-opts'] = wsOpts;
  } else if (tr.type === 'grpc') {
    out['grpc-opts'] = { 'grpc-service-name': tr.serviceName };
  } else if (tr.type === 'http') {
    const h2Opts: Record<string, unknown> = {};
    if (tr.host?.length) h2Opts.host = tr.host;
    if (tr.path) h2Opts.path = tr.path;
    if (Object.keys(h2Opts).length > 0) out['h2-opts'] = h2Opts;
  } else if (tr.type === 'httpupgrade') {
    const opts: Record<string, unknown> = {};
    if (tr.path) opts.path = tr.path;
    if (tr.host) opts.host = tr.host;
    if (Object.keys(opts).length > 0) out['ws-opts'] = { ...opts, 'v2ray-http-upgrade': true };
  } else if (tr.type === 'xhttp') {
    out.network = 'xhttp';
    const xOpts: Record<string, unknown> = {};
    if (tr.host) xOpts.host = tr.host;
    if (tr.path) xOpts.path = tr.path;
    if (tr.mode) xOpts.mode = tr.mode;
    if (tr.extra) xOpts.extra = tr.extra;
    if (Object.keys(xOpts).length > 0) out['xhttp-opts'] = xOpts;
  }
}

function serializeMihomoTls(node: ResolvedProxyNode, out: Record<string, unknown>): void {
  const tls = node.tls;
  if (!tls) return;
  if (
    node.protocol === 'vless' ||
    node.protocol === 'vmess' ||
    node.protocol === 'socks5' ||
    node.protocol === 'http'
  ) {
    if (tls.enabled) out.tls = true;
  }
  if (tls.serverName) {
    if (
      node.protocol === 'trojan' ||
      node.protocol === 'hysteria2' ||
      node.protocol === 'tuic' ||
      node.protocol === 'anytls'
    ) {
      out.sni = tls.serverName;
    } else {
      out.servername = tls.serverName;
    }
  }
  if (tls.alpn?.length) out.alpn = tls.alpn;
  if (tls.fingerprint) out['client-fingerprint'] = tls.fingerprint;
  if (tls.skipCertVerify !== undefined) out['skip-cert-verify'] = tls.skipCertVerify;
  if (tls.reality) {
    out['reality-opts'] = {
      'public-key': tls.reality.publicKey,
      ...(tls.reality.shortId ? { 'short-id': tls.reality.shortId } : {}),
    };
  }
}

function serializeMihomoProxy(node: ResolvedProxyNode): Record<string, unknown> {
  const out: Record<string, unknown> = {
    name: node.name,
    type: node.protocol,
    server: node.server,
    port: node.port,
  };
  if (node.udp !== undefined) out.udp = node.udp;
  if (node.tfo !== undefined) out.tfo = node.tfo;

  switch (node.protocol) {
    case 'vless':
      out.uuid = node.uuid;
      if (node.flow) out.flow = node.flow;
      if (node.encryption && node.encryption !== 'none') out.encryption = node.encryption;
      serializeMihomoTls(node, out);
      serializeMihomoTransport(node, out);
      break;
    case 'vmess':
      out.uuid = node.uuid;
      out.alterId = node.alterId ?? 0;
      out.cipher = node.cipher ?? 'auto';
      serializeMihomoTls(node, out);
      serializeMihomoTransport(node, out);
      break;
    case 'trojan':
      out.password = node.password;
      serializeMihomoTls(node, out);
      serializeMihomoTransport(node, out);
      break;
    case 'ss':
      out.cipher = node.cipher ?? 'aes-256-gcm';
      out.password = node.password ?? '';
      if (node.plugin) out.plugin = node.plugin;
      if (node.pluginOpts) out['plugin-opts'] = node.pluginOpts;
      break;
    case 'hysteria2':
      out.password = node.password ?? '';
      if (node.obfs) {
        out.obfs = node.obfs.type;
        if (node.obfs.password) out['obfs-password'] = node.obfs.password;
      }
      if (node.upMbps !== undefined) out.up = `${node.upMbps} Mbps`;
      if (node.downMbps !== undefined) out.down = `${node.downMbps} Mbps`;
      if (node.ports) out.ports = node.ports;
      serializeMihomoTls(node, out);
      break;
    case 'tuic':
      out.uuid = node.uuid;
      if (node.password) out.password = node.password;
      if (node.congestionControl) out['congestion-controller'] = node.congestionControl;
      if (node.udpRelayMode) out['udp-relay-mode'] = node.udpRelayMode;
      serializeMihomoTls(node, out);
      break;
    case 'wireguard':
      if (node.wg) {
        out['private-key'] = node.wg.privateKey;
        out['public-key'] = node.wg.publicKey;
        out.ip = node.wg.ip;
        if (node.wg.ipv6) out.ipv6 = node.wg.ipv6;
        if (node.wg.preSharedKey) out['pre-shared-key'] = node.wg.preSharedKey;
        if (node.wg.reserved) out.reserved = node.wg.reserved;
        if (node.wg.mtu) out.mtu = node.wg.mtu;
      }
      break;
    case 'socks5':
    case 'http':
      if (node.username) out.username = node.username;
      if (node.password) out.password = node.password;
      serializeMihomoTls(node, out);
      break;
    case 'anytls':
      out.password = node.password ?? '';
      serializeMihomoTls(node, out);
      break;
  }

  if (node.dialerTarget) {
    out['dialer-proxy'] = node.dialerTarget;
  }

  return out;
}

function extractHostFromDnsUrl(rawUrl: string): string | null {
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

function isIpv4(host: string): boolean {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host);
}

function isIpv6(host: string): boolean {
  return host.includes(':') && /^[0-9a-fA-F:]+$/.test(host);
}

function deepMergeObjects(
  base: Record<string, unknown>,
  override: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...base };
  for (const [rawKey, v] of Object.entries(override)) {
    // Mihomo Party `+key` prepend syntax (e.g., `+rules:`, `sub-rules: { +sub-port-ai: [...] }`)
    if (rawKey.startsWith('+') && Array.isArray(v)) {
      const targetKey = rawKey.slice(1);
      const existing = result[targetKey];
      result[targetKey] = Array.isArray(existing) ? [...v, ...existing] : [...v];
      continue;
    }
    const existing = result[rawKey];
    if (
      v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      existing &&
      typeof existing === 'object' &&
      !Array.isArray(existing)
    ) {
      result[rawKey] = deepMergeObjects(
        existing as Record<string, unknown>,
        v as Record<string, unknown>,
      );
    } else {
      result[rawKey] = v;
    }
  }
  return result;
}

export const mihomoCompiler: CompilerPlugin = {
  id: 'mihomo',
  displayName: 'Mihomo (Clash Meta)',
  capabilityLevel: 'full',
  contentType: 'text/yaml; charset=utf-8',
  fileExtension: 'yaml',
  supportedProtocols: MIHOMO_PROTOCOLS,

  compile(plan: ResolvedCompilePlan): CompileOutput {
    const {
      ir,
      nodes,
      nodeById,
      groups,
      groupById,
      ruleSets,
      customRules,
      finalTarget,
      dnsProxyGroupId,
    } = plan;
    const diagnostics: Diagnostic[] = [];
    let doc: Record<string, unknown> = {};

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
        'proxy-server-nameserver': dns.proxyServerDns,
        'nameserver-policy': {
          'geosite:cn': dns.domesticDns,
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

    // 3. Proxies (concrete + chained virtual clones)
    doc.proxies = nodes.map(serializeMihomoProxy);

    // 4. Proxy groups
    doc['proxy-groups'] = groups.map((group) => {
      const spec = group.spec;
      const memberNames: string[] = [];
      for (const m of group.members) {
        if (m.kind === 'builtin') {
          memberNames.push(resolveBuiltinName(m.target));
        } else if (m.kind === 'group') {
          const targetGroup = groupById.get(m.groupId);
          if (targetGroup) memberNames.push(targetGroup.displayName);
        } else if (m.kind === 'node') {
          const targetNode = nodeById.get(m.nodeId);
          if (targetNode) memberNames.push(targetNode.name);
        }
      }

      const out: Record<string, unknown> = {
        name: group.displayName,
        type: spec.type,
        proxies: memberNames,
      };
      if (spec.icon) out.icon = spec.icon;
      if (spec.hidden) out.hidden = true;

      if (spec.type === 'load-balance') {
        out.strategy = spec.strategy ?? 'consistent-hashing';
      }

      if (spec.type === 'url-test' || spec.type === 'fallback' || spec.type === 'load-balance') {
        const hc = spec.healthCheck;
        out.url = hc?.url ?? ir.groupDefaults.testUrl;
        out.interval = hc?.intervalSec ?? ir.groupDefaults.intervalSec;
        out.tolerance = hc?.toleranceMs ?? ir.groupDefaults.toleranceMs;
        out.timeout = hc?.timeoutMs ?? ir.groupDefaults.timeoutMs;
        out.lazy = hc?.lazy ?? ir.groupDefaults.lazy;
        out['max-failed-times'] = hc?.maxFailedTimes ?? ir.groupDefaults.maxFailedTimes;
        out['expected-status'] = hc?.expectedStatus ?? ir.groupDefaults.expectedStatus;
      }

      return out;
    });

    // 5. Rule providers (skip builtin-final & builtin-geoip-cn)
    const ruleProviders: Record<string, unknown> = {};
    for (const rs of ruleSets) {
      if (!rs.enabled) continue;
      if (rs.catalogId === 'builtin-final' || rs.id === 'builtin-final') continue;
      if (rs.catalogId === 'builtin-geoip-cn' || rs.id === 'builtin-geoip-cn') continue;
      const m = rs.sources.mihomo;
      if (!m) continue;
      const ext = m.format === 'yaml' ? 'yaml' : m.format === 'mrs' ? 'mrs' : 'list';
      ruleProviders[rs.id] = {
        type: 'http',
        behavior: m.behavior,
        format: m.format,
        url: rewriteRuleSourceUrl(m.url, plan.ruleMirror, plan.ruleMirrorProxyPrefix),
        path: `./ruleset/${rs.id}.${ext}`,
        interval: m.intervalSec,
      };
    }
    if (Object.keys(ruleProviders).length > 0) {
      doc['rule-providers'] = ruleProviders;
    }

    // 6. Rules in exact OpenClash-Rules precedence order
    const rules: string[] = [];

    // 6.1 Custom rules (position: top, scoped to main port & platform)
    for (const rule of customRules) {
      if (!rule.enabled || rule.position !== 'top') continue;
      if (!ruleAppliesToPort(rule, 'main') || !ruleAppliesToPlatform(rule, plan.platform)) continue;
      const target = resolveTargetName(rule.target, groupById);
      const suffix = rule.noResolve ? ',no-resolve' : '';
      for (const val of expandCustomRuleValuesForPlatform(rule, plan.platform)) {
        rules.push(`${rule.type},${val},${target}${suffix}`);
      }
    }

    // 6.2 Ad-block ruleSets
    for (const rs of ruleSets) {
      if (!rs.enabled || rs.category !== 'adblock') continue;
      if (rs.catalogId === 'builtin-final' || rs.id === 'builtin-final') continue;
      const target = resolveTargetName(rs.target, groupById);
      if (rs.sources.mihomo) {
        rules.push(`RULE-SET,${rs.id},${target}${rs.noResolve ? ',no-resolve' : ''}`);
      } else if (rs.sources.inlineRules) {
        for (const inline of rs.sources.inlineRules) {
          rules.push(`${inline},${target}`);
        }
      }
    }

    // 6.3 Overseas DoH explicit proxy rules (AFTER adblock, BEFORE pt.list / oc-pt!)
    if (ir.dns.enabled && ir.dns.respectRules) {
      const dnsProxyName = dnsProxyGroupId
        ? (groupById.get(dnsProxyGroupId)?.displayName ?? groups[0]?.displayName)
        : groups[0]?.displayName;
      if (dnsProxyName) {
        const seenHosts = new Set<string>();
        for (const rawUrl of ir.dns.overseasDns) {
          const host = extractHostFromDnsUrl(rawUrl);
          if (!host || seenHosts.has(host)) continue;
          seenHosts.add(host);
          if (isIpv4(host)) {
            rules.push(`IP-CIDR,${host}/32,${dnsProxyName},no-resolve`);
          } else if (isIpv6(host)) {
            rules.push(`IP-CIDR6,${host}/128,${dnsProxyName},no-resolve`);
          } else {
            rules.push(`DOMAIN,${host},${dnsProxyName}`);
          }
        }
      }
    }

    // 6.4 Remaining enabled ruleSets
    for (const rs of ruleSets) {
      if (!rs.enabled || rs.category === 'adblock') continue;
      if (rs.catalogId === 'builtin-final' || rs.id === 'builtin-final') continue;
      const target = resolveTargetName(rs.target, groupById);

      if (rs.catalogId === 'builtin-geoip-cn' || rs.id === 'builtin-geoip-cn') {
        const code = rs.sources.builtinGeo?.code ?? 'CN';
        rules.push(`GEOIP,${code},${target}${rs.noResolve ? ',no-resolve' : ''}`);
      } else if (rs.sources.mihomo) {
        rules.push(`RULE-SET,${rs.id},${target}${rs.noResolve ? ',no-resolve' : ''}`);
      } else if (rs.sources.builtinGeo) {
        const kind = rs.sources.builtinGeo.kind === 'geoip' ? 'GEOIP' : 'GEOSITE';
        const suffix = kind === 'GEOIP' && rs.noResolve ? ',no-resolve' : '';
        rules.push(`${kind},${rs.sources.builtinGeo.code},${target}${suffix}`);
      } else if (rs.sources.inlineRules) {
        for (const inline of rs.sources.inlineRules) {
          rules.push(`${inline},${target}`);
        }
      }
    }

    // 6.5 Custom rules (position: before-final, scoped to main port & platform)
    for (const rule of customRules) {
      if (!rule.enabled || rule.position !== 'before-final') continue;
      if (!ruleAppliesToPort(rule, 'main') || !ruleAppliesToPlatform(rule, plan.platform)) continue;
      const target = resolveTargetName(rule.target, groupById);
      const suffix = rule.noResolve ? ',no-resolve' : '';
      for (const val of expandCustomRuleValuesForPlatform(rule, plan.platform)) {
        rules.push(`${rule.type},${val},${target}${suffix}`);
      }
    }

    // 6.6 MATCH final fallback
    const finalTargetName = resolveTargetName(finalTarget, groupById);
    rules.push(`MATCH,${finalTargetName}`);
    doc.rules = rules;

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

        if (binding.routingMode === 'direct-proxy') {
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
          const lanRs = findRuleSetById('acl-lan');
          if (lanRs && providerIds.has(lanRs.id)) {
            subRules.push(`RULE-SET,${lanRs.id},DIRECT,no-resolve`);
          }
          subRules.push('GEOIP,LAN,DIRECT,no-resolve');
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

        for (const mapping of binding.ruleMappings ?? []) {
          const mapTarget = resolveTargetName(mapping.target, groupById);
          for (const rsId of mapping.ruleSetIds) {
            const rs = findRuleSetById(rsId);
            if (!rs) continue;
            if (rs.sources.mihomo && providerIds.has(rs.id)) {
              subRules.push(`RULE-SET,${rs.id},${mapTarget}${rs.noResolve ? ',no-resolve' : ''}`);
            } else if (rs.sources.inlineRules) {
              for (const inline of rs.sources.inlineRules) {
                subRules.push(`${inline},${mapTarget}`);
              }
            }
          }
        }

        if (binding.bypassLanAndCn) {
          const cnDomainRs = findRuleSetById('acl-china-domain');
          const cnIpRs = findRuleSetById('acl-china-ip');
          if (cnDomainRs && providerIds.has(cnDomainRs.id)) {
            subRules.push(`RULE-SET,${cnDomainRs.id},DIRECT,no-resolve`);
          } else {
            subRules.push('GEOSITE,CN,DIRECT');
          }
          if (cnIpRs && providerIds.has(cnIpRs.id)) {
            subRules.push(`RULE-SET,${cnIpRs.id},DIRECT,no-resolve`);
          }
          subRules.push('GEOIP,CN,DIRECT,no-resolve');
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

    // 7. Advanced YAML Override
    const overrideYaml = ir.advancedOverrides.mihomoYaml?.trim();
    if (overrideYaml) {
      try {
        const parsed = yaml.parse(overrideYaml) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          diagnostics.push({
            code: 'OVERRIDE_PARSE_ERROR',
            severity: 'error',
            stage: 'override',
            entityType: 'override',
            message: 'Mihomo YAML override must evaluate to a YAML mapping/object.',
          });
        } else {
          const overrideRec = parsed as Record<string, unknown>;
          doc =
            ir.advancedOverrides.mergeMode === 'shallow'
              ? { ...doc, ...overrideRec }
              : deepMergeObjects(doc, overrideRec);
        }
      } catch (err) {
        diagnostics.push({
          code: 'OVERRIDE_PARSE_ERROR',
          severity: 'error',
          stage: 'override',
          entityType: 'override',
          message: `Failed to parse Mihomo YAML override: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    return {
      content: yaml.stringify(doc, { lineWidth: 0 }),
      diagnostics,
    };
  },
};
