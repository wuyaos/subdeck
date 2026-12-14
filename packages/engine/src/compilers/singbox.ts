import type {
  CustomRule,
  Diagnostic,
  PlatformFilter,
  ProxyProtocol,
  TargetRef,
} from '@subdeck/shared';
import { convertClashRulesetToSingbox } from '../converters/clash-ruleset-to-singbox';
import type { ResolvedCompilePlan, ResolvedGroup, ResolvedProxyNode } from '../graph/types';
import {
  expandCustomRuleValuesForPlatform,
  resolvePortCustomRuleTarget,
  ruleAppliesToPlatform,
  ruleAppliesToPort,
} from '../rules/custom-rules';
import { rewriteRuleSourceUrl } from './mirror';
import type { CompileOutput, CompilerPlugin } from './types';

const SINGBOX_PROTOCOLS: ReadonlySet<ProxyProtocol> = new Set([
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

const MCX_SING_BASE = 'https://github.com/MetaCubeX/meta-rules-dat/raw/refs/heads/sing/geo';
const ANDROID_PKG_RE =
  /^(?:com|cn|org|net|io|me|tv|app|im|edu|gov|mil|biz|info|xyz|top)\.[a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+$/i;
const EXECUTABLE_EXT_RE = /\.(?:exe|dll|so|bin|dmg|msi|bat|cmd|ps1|sh)$/i;

function serializeSingboxTls(node: ResolvedProxyNode): Record<string, unknown> | undefined {
  const tls = node.tls;
  if (!tls || !tls.enabled) return undefined;
  const out: Record<string, unknown> = { enabled: true };
  if (tls.serverName) out.server_name = tls.serverName;
  if (tls.alpn?.length) out.alpn = tls.alpn;
  if (tls.skipCertVerify !== undefined) out.insecure = tls.skipCertVerify;
  if (tls.fingerprint) {
    out.utls = { enabled: true, fingerprint: tls.fingerprint };
  }
  if (tls.reality) {
    out.reality = {
      enabled: true,
      public_key: tls.reality.publicKey,
      ...(tls.reality.shortId ? { short_id: tls.reality.shortId } : {}),
    };
  }
  return out;
}

function serializeSingboxTransport(node: ResolvedProxyNode): Record<string, unknown> | undefined {
  const tr = node.transport;
  if (!tr || tr.type === 'tcp' || tr.type === 'xhttp') return undefined;
  if (tr.type === 'ws') {
    const out: Record<string, unknown> = { type: 'ws' };
    if (tr.path) out.path = tr.path;
    if (tr.headers && Object.keys(tr.headers).length > 0) out.headers = tr.headers;
    if (tr.maxEarlyData !== undefined) out.max_early_data = tr.maxEarlyData;
    if (tr.earlyDataHeaderName) out.early_data_header_name = tr.earlyDataHeaderName;
    return out;
  }
  if (tr.type === 'grpc') {
    return { type: 'grpc', service_name: tr.serviceName };
  }
  if (tr.type === 'http') {
    const out: Record<string, unknown> = { type: 'http' };
    if (tr.host?.length) out.host = tr.host;
    if (tr.path) out.path = tr.path;
    if (tr.method) out.method = tr.method;
    return out;
  }
  if (tr.type === 'httpupgrade') {
    const out: Record<string, unknown> = { type: 'httpupgrade' };
    if (tr.host) out.host = tr.host;
    if (tr.path) out.path = tr.path;
    return out;
  }
  return undefined;
}

function serializeSingboxOutbound(node: ResolvedProxyNode): Record<string, unknown> {
  const base: Record<string, unknown> = {
    tag: node.name,
  };

  switch (node.protocol) {
    case 'vless': {
      base.type = 'vless';
      base.server = node.server;
      base.server_port = node.port;
      base.uuid = node.uuid;
      if (node.flow) base.flow = node.flow;
      const tls = serializeSingboxTls(node);
      if (tls) base.tls = tls;
      const tr = serializeSingboxTransport(node);
      if (tr) base.transport = tr;
      break;
    }
    case 'vmess': {
      base.type = 'vmess';
      base.server = node.server;
      base.server_port = node.port;
      base.uuid = node.uuid;
      base.alter_id = node.alterId ?? 0;
      base.security = node.cipher ?? 'auto';
      const tls = serializeSingboxTls(node);
      if (tls) base.tls = tls;
      const tr = serializeSingboxTransport(node);
      if (tr) base.transport = tr;
      break;
    }
    case 'trojan': {
      base.type = 'trojan';
      base.server = node.server;
      base.server_port = node.port;
      base.password = node.password ?? '';
      const tls = serializeSingboxTls(node);
      if (tls) base.tls = tls;
      const tr = serializeSingboxTransport(node);
      if (tr) base.transport = tr;
      break;
    }
    case 'ss': {
      base.type = 'shadowsocks';
      base.server = node.server;
      base.server_port = node.port;
      base.method = node.cipher ?? 'aes-256-gcm';
      base.password = node.password ?? '';
      if (node.plugin) base.plugin = node.plugin;
      break;
    }
    case 'hysteria2': {
      base.type = 'hysteria2';
      base.server = node.server;
      base.server_port = node.port;
      base.password = node.password ?? '';
      if (node.upMbps !== undefined) base.up_mbps = node.upMbps;
      if (node.downMbps !== undefined) base.down_mbps = node.downMbps;
      if (node.obfs) {
        base.obfs = {
          type: node.obfs.type,
          ...(node.obfs.password ? { password: node.obfs.password } : {}),
        };
      }
      const tls = serializeSingboxTls(node);
      if (tls) base.tls = tls;
      break;
    }
    case 'tuic': {
      base.type = 'tuic';
      base.server = node.server;
      base.server_port = node.port;
      base.uuid = node.uuid;
      if (node.password) base.password = node.password;
      if (node.congestionControl) base.congestion_control = node.congestionControl;
      if (node.udpRelayMode) base.udp_relay_mode = node.udpRelayMode;
      const tls = serializeSingboxTls(node);
      if (tls) base.tls = tls;
      break;
    }
    case 'wireguard': {
      base.type = 'wireguard';
      if (node.wg) {
        const localAddr = [node.wg.ip, ...(node.wg.ipv6 ? [node.wg.ipv6] : [])];
        base.address = localAddr;
        base.private_key = node.wg.privateKey;
        base.peers = [
          {
            address: node.server,
            port: node.port,
            public_key: node.wg.publicKey,
            ...(node.wg.preSharedKey ? { pre_shared_key: node.wg.preSharedKey } : {}),
            ...(node.wg.reserved ? { reserved: node.wg.reserved } : {}),
            allowed_ips: ['0.0.0.0/0', '::/0'],
          },
        ];
        if (node.wg.mtu) base.mtu = node.wg.mtu;
      }
      break;
    }
    case 'socks5': {
      base.type = 'socks';
      base.server = node.server;
      base.server_port = node.port;
      base.version = '5';
      if (node.username) base.username = node.username;
      if (node.password) base.password = node.password;
      break;
    }
    case 'http': {
      base.type = 'http';
      base.server = node.server;
      base.server_port = node.port;
      if (node.username) base.username = node.username;
      if (node.password) base.password = node.password;
      const tls = serializeSingboxTls(node);
      if (tls) base.tls = tls;
      break;
    }
    case 'anytls': {
      base.type = 'anytls';
      base.server = node.server;
      base.server_port = node.port;
      base.password = node.password ?? '';
      const tls = serializeSingboxTls(node);
      if (tls) base.tls = tls;
      break;
    }
  }

  if (node.dialerTarget) {
    base.detour = node.dialerTarget;
  }

  return base;
}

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

function isRejectGroup(group: ResolvedGroup | undefined): boolean {
  if (!group) return false;
  if (group.spec.id === 'ad-block') return true;
  const nonDirectBuiltins = group.members.filter(
    (m) => !(m.kind === 'builtin' && (m.target === 'REJECT' || m.target === 'REJECT_DROP')),
  );
  return nonDirectBuiltins.length === 0;
}

function buildActionForTarget(
  target: TargetRef,
  groupById: ReadonlyMap<string, ResolvedGroup>,
): Record<string, unknown> {
  if (target.kind === 'builtin') {
    if (target.target === 'REJECT') return { action: 'reject' };
    if (target.target === 'REJECT_DROP') return { action: 'reject', method: 'drop' };
    return { action: 'route', outbound: 'direct' };
  }
  const grp = groupById.get(target.groupId);
  if (isRejectGroup(grp)) {
    return { action: 'reject' };
  }
  return {
    action: 'route',
    outbound: grp?.displayName ?? 'direct',
  };
}

function compileCustomRuleToSingbox(
  rule: CustomRule,
  groupById: ReadonlyMap<string, ResolvedGroup>,
  ensureRuleSet: (tag: string, url: string, format: 'binary' | 'source') => void,
  diagnostics: Diagnostic[],
  platform: PlatformFilter | undefined,
  targetOverride?: TargetRef,
  inboundTag?: string,
): Record<string, unknown> | null {
  const actionFields = buildActionForTarget(targetOverride ?? rule.target, groupById);
  const inboundField = inboundTag ? { inbound: [inboundTag] } : {};
  const vals = expandCustomRuleValuesForPlatform(rule, platform);
  if (vals.length === 0) return null;

  switch (rule.type) {
    case 'DOMAIN':
      return { ...inboundField, domain: vals, ...actionFields };
    case 'DOMAIN-SUFFIX':
      return { ...inboundField, domain_suffix: vals, ...actionFields };
    case 'DOMAIN-KEYWORD':
      return { ...inboundField, domain_keyword: vals, ...actionFields };
    case 'DOMAIN-REGEX':
      return { ...inboundField, domain_regex: vals, ...actionFields };
    case 'IP-CIDR':
    case 'IP-CIDR6':
      return { ...inboundField, ip_cidr: vals, ...actionFields };
    case 'SRC-IP-CIDR':
      return { ...inboundField, source_ip_cidr: vals, ...actionFields };
    case 'DST-PORT': {
      const ports: number[] = [];
      const ranges: string[] = [];
      for (const v of vals) {
        const p = Number(v);
        if (Number.isInteger(p)) ports.push(p);
        else ranges.push(v.replace('-', ':'));
      }
      return {
        ...inboundField,
        ...(ports.length > 0 ? { port: ports } : {}),
        ...(ranges.length > 0 ? { port_range: ranges } : {}),
        ...actionFields,
      };
    }
    case 'SRC-PORT': {
      const ports: number[] = [];
      const ranges: string[] = [];
      for (const v of vals) {
        const p = Number(v);
        if (Number.isInteger(p)) ports.push(p);
        else ranges.push(v.replace('-', ':'));
      }
      return {
        ...inboundField,
        ...(ports.length > 0 ? { source_port: ports } : {}),
        ...(ranges.length > 0 ? { source_port_range: ranges } : {}),
        ...actionFields,
      };
    }
    case 'PROCESS-NAME': {
      const pkgs: string[] = [];
      const procs: string[] = [];
      for (const raw of vals) {
        const val = raw.trim();
        const isAndroidPkg = ANDROID_PKG_RE.test(val) && !EXECUTABLE_EXT_RE.test(val);
        if (isAndroidPkg) pkgs.push(val);
        else procs.push(val);
      }
      return {
        ...inboundField,
        ...(pkgs.length > 0 ? { package_name: pkgs } : {}),
        ...(procs.length > 0 ? { process_name: procs } : {}),
        ...actionFields,
      };
    }
    case 'PROCESS-PATH':
      return { ...inboundField, process_path: vals, ...actionFields };
    case 'PROCESS-PATH-REGEX':
      return { ...inboundField, process_path_regex: vals, ...actionFields };
    case 'GEOIP': {
      const code = vals[0]!.trim().toLowerCase();
      if (code === 'lan' || code === 'private') {
        return { ...inboundField, ip_is_private: true, ...actionFields };
      }
      const tag = `geoip-${code}`;
      ensureRuleSet(tag, `${MCX_SING_BASE}/geoip/${code}.srs`, 'binary');
      return { ...inboundField, rule_set: [tag], ...actionFields };
    }
    case 'GEOSITE': {
      const code = vals[0]!.trim().toLowerCase();
      const tag = `geosite-${code}`;
      ensureRuleSet(tag, `${MCX_SING_BASE}/geosite/${code}.srs`, 'binary');
      return { ...inboundField, rule_set: [tag], ...actionFields };
    }
    case 'URL-REGEX':
    case 'IP-ASN': {
      diagnostics.push({
        code: 'SINGBOX_RULE_UNSUPPORTED',
        severity: 'warn',
        stage: 'compile',
        entityType: 'rule',
        entityId: rule.id,
        message: `Skipped ${rule.type} rule "${rule.value}" (unsupported in Sing-box 1.12+ route rules).`,
      });
      return null;
    }
  }
}

function deepMergeObjects(
  base: Record<string, unknown>,
  override: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(override)) {
    const existing = result[k];
    if (
      v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      existing &&
      typeof existing === 'object' &&
      !Array.isArray(existing)
    ) {
      result[k] = deepMergeObjects(
        existing as Record<string, unknown>,
        v as Record<string, unknown>,
      );
    } else {
      result[k] = v;
    }
  }
  return result;
}

export const singboxCompiler: CompilerPlugin = {
  id: 'singbox',
  displayName: 'Sing-box (1.12+)',
  capabilityLevel: 'full',
  contentType: 'application/json; charset=utf-8',
  fileExtension: 'json',
  supportedProtocols: SINGBOX_PROTOCOLS,
  unsupportedTransports: new Set(['xhttp']),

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
      publicBaseUrl,
    } = plan;
    const diagnostics: Diagnostic[] = [];

    // Resolve DNS proxy tag (default to first non-reject group or 'direct')
    const nonRejectGroups = groups.filter((g) => !isRejectGroup(g));
    const dnsProxyTag =
      (dnsProxyGroupId ? groupById.get(dnsProxyGroupId)?.displayName : undefined) ??
      nonRejectGroups[0]?.displayName ??
      'direct';

    const routeRuleSetsMap = new Map<string, Record<string, unknown>>();
    const ensureRemoteRuleSet = (
      tag: string,
      url: string,
      format: 'binary' | 'source',
      updateInterval = '24h',
      downloadDetour?: string,
    ): void => {
      if (routeRuleSetsMap.has(tag)) return;
      const finalUrl = rewriteRuleSourceUrl(url, plan.ruleMirror, plan.ruleMirrorProxyPrefix);
      const wasRewritten = finalUrl !== url;
      const resolvedDetour = wasRewritten
        ? 'direct'
        : (downloadDetour ?? (dnsProxyTag !== 'direct' ? dnsProxyTag : undefined));
      routeRuleSetsMap.set(tag, {
        tag,
        type: 'remote',
        format,
        url: finalUrl,
        ...(resolvedDetour ? { download_detour: resolvedDetour } : {}),
        update_interval: updateInterval,
      });
    };

    let config: Record<string, unknown> = {};

    if (ir.clientBase.fullConfig) {
      config.log = { level: 'info', timestamp: true };
    }

    // 1. Sing-box 1.12+ typed DNS
    if (ir.dns.enabled) {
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

    // 2. Inbounds (including multi-port bindings)
    const activePortBindings = (ir.portBindings ?? []).filter((b) => b.enabled);
    const validPortBindings: typeof activePortBindings = [];
    {
      const inbounds: Record<string, unknown>[] = [];
      const usedPorts = new Set<number>();

      if (ir.clientBase.fullConfig) {
        if (ir.clientBase.singboxTun) {
          inbounds.push({
            type: 'tun',
            tag: 'tun-in',
            address: ['172.19.0.1/30', ...(ir.dns.ipv6 ? ['fdfe:dcba:9876::1/126'] : [])],
            auto_route: true,
            strict_route: true,
            stack: 'mixed',
          });
        }
        inbounds.push({
          type: 'mixed',
          tag: 'mixed-in',
          listen: ir.clientBase.allowLan ? '::' : '127.0.0.1',
          listen_port: ir.clientBase.mixedPort,
        });
        usedPorts.add(ir.clientBase.mixedPort);
      }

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
        validPortBindings.push(binding);
        inbounds.push({
          type: binding.protocol,
          tag: `in-port-${binding.id}`,
          listen: binding.listen?.trim() || (ir.clientBase.allowLan ? '::' : '127.0.0.1'),
          listen_port: binding.port,
        });
      }

      if (inbounds.length > 0) {
        config.inbounds = inbounds;
      }
    }

    // 3. Outbounds (groups + leaf proxies + direct; ZERO block/dns outbounds)
    const outbounds: Record<string, unknown>[] = [];
    const emittedGroupIds = new Set<string>();

    for (const group of groups) {
      // Skip pure reject sink groups (e.g. ad-block); rules targeting them emit { action: 'reject' }
      if (isRejectGroup(group)) continue;
      emittedGroupIds.add(group.spec.id);
    }

    for (const group of groups) {
      if (!emittedGroupIds.has(group.spec.id)) continue;

      const memberTags: string[] = [];
      for (const m of group.members) {
        if (m.kind === 'builtin') {
          if (m.target === 'DIRECT') memberTags.push('direct');
          // REJECT / REJECT_DROP are route actions in 1.12+, not outbounds
        } else if (m.kind === 'group') {
          if (emittedGroupIds.has(m.groupId)) {
            const targetGroup = groupById.get(m.groupId);
            if (targetGroup) memberTags.push(targetGroup.displayName);
          }
        } else if (m.kind === 'node') {
          const targetNode = nodeById.get(m.nodeId);
          if (targetNode) memberTags.push(targetNode.name);
        }
      }

      if (memberTags.length === 0) {
        memberTags.push('direct');
      }

      if (group.spec.type === 'select') {
        outbounds.push({
          type: 'selector',
          tag: group.displayName,
          outbounds: memberTags,
          default: memberTags[0],
        });
      } else {
        if (group.spec.type === 'fallback' || group.spec.type === 'load-balance') {
          diagnostics.push({
            code: 'SINGBOX_GROUP_TYPE_DEGRADED',
            severity: 'warn',
            stage: 'compile',
            entityType: 'group',
            entityId: group.spec.id,
            message: `Group "${group.displayName}" (${group.spec.type}) was compiled as Sing-box "urltest".`,
          });
        }

        const hc = group.spec.healthCheck;
        outbounds.push({
          type: 'urltest',
          tag: group.displayName,
          outbounds: memberTags,
          url: hc?.url ?? ir.groupDefaults.testUrl,
          interval: `${hc?.intervalSec ?? ir.groupDefaults.intervalSec}s`,
          tolerance: hc?.toleranceMs ?? ir.groupDefaults.toleranceMs,
        });
      }
    }

    for (const node of nodes) {
      outbounds.push(serializeSingboxOutbound(node));
    }

    outbounds.push({ type: 'direct', tag: 'direct' });
    config.outbounds = outbounds;

    // 4. Route (1.12+ actions)
    const routeRules: Record<string, unknown>[] = [
      { action: 'sniff' },
      { protocol: 'dns', action: 'hijack-dns' },
    ];

    // 4.0 Direct-proxy port bindings (bypass all rules including ip_is_private)
    for (const binding of validPortBindings) {
      if (binding.routingMode === 'direct-proxy') {
        routeRules.push({
          inbound: [`in-port-${binding.id}`],
          ...buildActionForTarget(binding.target, groupById),
        });
      }
    }

    routeRules.push({ ip_is_private: true, action: 'route', outbound: 'direct' });

    // 4.0b Sub-rules port bindings
    for (const binding of validPortBindings) {
      if (binding.routingMode !== 'sub-rules') continue;
      const tag = `in-port-${binding.id}`;

      // Top custom rules scoped to this secondary port
      for (const rule of customRules) {
        if (!rule.enabled || rule.position !== 'top') continue;
        if (!ruleAppliesToPort(rule, binding.id) || !ruleAppliesToPlatform(rule, plan.platform))
          continue;
        const resolvedPortTarget = resolvePortCustomRuleTarget(rule, binding, ir.groups);
        const compiled = compileCustomRuleToSingbox(
          rule,
          groupById,
          ensureRemoteRuleSet,
          diagnostics,
          plan.platform,
          resolvedPortTarget,
          tag,
        );
        if (compiled) routeRules.push(compiled);
      }

      for (const mapping of binding.ruleMappings ?? []) {
        const actionFields = buildActionForTarget(mapping.target, groupById);
        const mappedTags: string[] = [];
        for (const rsId of mapping.ruleSetIds) {
          const rs = ruleSets.find((item) => item.id === rsId || item.catalogId === rsId);
          if (!rs?.sources.singbox) continue;
          const sb = rs.sources.singbox;
          ensureRemoteRuleSet(rs.id, sb.url, sb.format === 'binary' ? 'binary' : 'source');
          mappedTags.push(rs.id);
        }
        if (mappedTags.length > 0) {
          routeRules.push({
            inbound: [tag],
            rule_set: mappedTags,
            ...actionFields,
          });
        }
      }

      if (binding.bypassLanAndCn) {
        ensureRemoteRuleSet('geosite-cn', `${MCX_SING_BASE}/geosite/cn.srs`, 'binary');
        ensureRemoteRuleSet('geoip-cn', `${MCX_SING_BASE}/geoip/cn.srs`, 'binary');
        routeRules.push({
          inbound: [tag],
          rule_set: ['geosite-cn', 'geoip-cn'],
          action: 'route',
          outbound: 'direct',
        });
      }

      // Before-final custom rules scoped to this secondary port
      for (const rule of customRules) {
        if (!rule.enabled || rule.position !== 'before-final') continue;
        if (!ruleAppliesToPort(rule, binding.id) || !ruleAppliesToPlatform(rule, plan.platform))
          continue;
        const resolvedPortTarget = resolvePortCustomRuleTarget(rule, binding, ir.groups);
        const compiled = compileCustomRuleToSingbox(
          rule,
          groupById,
          ensureRemoteRuleSet,
          diagnostics,
          plan.platform,
          resolvedPortTarget,
          tag,
        );
        if (compiled) routeRules.push(compiled);
      }

      routeRules.push({
        inbound: [tag],
        ...buildActionForTarget(binding.target, groupById),
      });
    }

    // Custom rules (top, scoped to main port & platform)
    for (const rule of customRules) {
      if (!rule.enabled || rule.position !== 'top') continue;
      if (!ruleAppliesToPort(rule, 'main') || !ruleAppliesToPlatform(rule, plan.platform)) continue;
      const compiled = compileCustomRuleToSingbox(
        rule,
        groupById,
        ensureRemoteRuleSet,
        diagnostics,
        plan.platform,
      );
      if (compiled) routeRules.push(compiled);
    }

    // Rule-sets
    const cleanBaseUrl = publicBaseUrl ? publicBaseUrl.replace(/\/$/, '') : undefined;

    for (const rs of ruleSets) {
      if (!rs.enabled) continue;
      if (rs.catalogId === 'builtin-final' || rs.id === 'builtin-final') continue;

      const actionFields =
        rs.category === 'adblock' &&
        rs.target.kind === 'group' &&
        isRejectGroup(groupById.get(rs.target.groupId))
          ? { action: 'reject' }
          : buildActionForTarget(rs.target, groupById);

      if (rs.catalogId === 'builtin-geoip-cn' || rs.id === 'builtin-geoip-cn') {
        const code = (rs.sources.builtinGeo?.code ?? 'CN').toLowerCase();
        const tag = `geoip-${code}`;
        ensureRemoteRuleSet(tag, `${MCX_SING_BASE}/geoip/${code}.srs`, 'binary');
        routeRules.push({ rule_set: [tag], ...actionFields });
        continue;
      }

      if (
        rs.catalogId === 'acl-lan' ||
        (rs.sources.builtinGeo?.kind === 'geoip' &&
          rs.sources.builtinGeo.code.toUpperCase() === 'LAN')
      ) {
        routeRules.push({ ip_is_private: true, ...actionFields });
        continue;
      }

      if (rs.sources.singbox) {
        const sb = rs.sources.singbox;
        const detourName = sb.downloadDetourGroupId
          ? groupById.get(sb.downloadDetourGroupId)?.displayName
          : undefined;
        ensureRemoteRuleSet(rs.id, sb.url, sb.format, sb.updateInterval, detourName);
        routeRules.push({ rule_set: [rs.id], ...actionFields });
        continue;
      }

      if (rs.useLiveConverter && cleanBaseUrl) {
        const slug = rs.catalogId || rs.id;
        ensureRemoteRuleSet(rs.id, `${cleanBaseUrl}/ruleset/${slug}.json`, 'source');
        routeRules.push({ rule_set: [rs.id], ...actionFields });
        continue;
      }

      if (rs.sources.inlineRules && rs.sources.inlineRules.length > 0) {
        const converted = convertClashRulesetToSingbox(rs.sources.inlineRules.join('\n'), 'text');
        if (converted.json.rules.length > 0) {
          routeRuleSetsMap.set(rs.id, {
            tag: rs.id,
            type: 'inline',
            rules: converted.json.rules,
          });
          routeRules.push({ rule_set: [rs.id], ...actionFields });
        }
        continue;
      }

      diagnostics.push({
        code: 'SINGBOX_RULESET_MISSING',
        severity: 'warn',
        stage: 'compile',
        entityType: 'ruleset',
        entityId: rs.id,
        message: `Rule-set "${rs.name}" (${rs.id}) lacks a Sing-box source and live converter base URL; skipped.`,
      });
    }

    // Custom rules (before-final, scoped to main port & platform)
    for (const rule of customRules) {
      if (!rule.enabled || rule.position !== 'before-final') continue;
      if (!ruleAppliesToPort(rule, 'main') || !ruleAppliesToPlatform(rule, plan.platform)) continue;
      const compiled = compileCustomRuleToSingbox(
        rule,
        groupById,
        ensureRemoteRuleSet,
        diagnostics,
        plan.platform,
      );
      if (compiled) routeRules.push(compiled);
    }

    const finalTag =
      finalTarget.kind === 'builtin'
        ? 'direct'
        : isRejectGroup(groupById.get(finalTarget.groupId))
          ? 'direct'
          : (groupById.get(finalTarget.groupId)?.displayName ?? 'direct');

    const routeObj: Record<string, unknown> = {
      auto_detect_interface: true,
      ...(ir.dns.enabled ? { default_domain_resolver: 'dns-local' } : {}),
      rules: routeRules,
      final: finalTag,
    };
    if (routeRuleSetsMap.size > 0) {
      routeObj.rule_set = Array.from(routeRuleSetsMap.values());
    }
    config.route = routeObj;

    // 5. Experimental
    if (ir.clientBase.fullConfig) {
      config.experimental = {
        cache_file: {
          enabled: true,
          store_fakeip: ir.dns.enabled && ir.dns.mode === 'fake-ip',
          store_rdrc: true,
        },
        ...(ir.clientBase.singboxClashApi
          ? { clash_api: { external_controller: '127.0.0.1:9090' } }
          : {}),
      };
    }

    // 6. Advanced JSON Override
    const overrideJson = ir.advancedOverrides.singboxJson?.trim();
    if (overrideJson) {
      try {
        const parsed = JSON.parse(overrideJson) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          diagnostics.push({
            code: 'OVERRIDE_PARSE_ERROR',
            severity: 'error',
            stage: 'override',
            entityType: 'override',
            message: 'Sing-box JSON override must evaluate to a JSON object.',
          });
        } else {
          const overrideRec = parsed as Record<string, unknown>;
          config =
            ir.advancedOverrides.mergeMode === 'shallow'
              ? { ...config, ...overrideRec }
              : deepMergeObjects(config, overrideRec);
        }
      } catch (err) {
        diagnostics.push({
          code: 'OVERRIDE_PARSE_ERROR',
          severity: 'error',
          stage: 'override',
          entityType: 'override',
          message: `Failed to parse Sing-box JSON override: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    return {
      content: JSON.stringify(config, null, 2),
      diagnostics,
    };
  },
};
