import type { BuiltinTarget, ProxyProtocol, TargetRef } from '@subdeck/shared';
import type { ResolvedCompilePlan, ResolvedGroup, ResolvedProxyNode } from '../../graph/types';

export const MIHOMO_PROTOCOLS: ReadonlySet<ProxyProtocol> = new Set([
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

export function resolveTargetName(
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
  if (tls.certFingerprint) out.fingerprint = tls.certFingerprint;
  if (tls.skipCertVerify !== undefined) out['skip-cert-verify'] = tls.skipCertVerify;
  if (tls.reality) {
    out['reality-opts'] = {
      'public-key': tls.reality.publicKey,
      ...(tls.reality.shortId ? { 'short-id': tls.reality.shortId } : {}),
    };
  }
}

export function serializeMihomoProxy(node: ResolvedProxyNode): Record<string, unknown> {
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
      if (node.hopInterval !== undefined) out['hop-interval'] = node.hopInterval;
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

export function buildProxyGroups(plan: ResolvedCompilePlan): Record<string, unknown>[] {
  const { ir, groups, groupById, nodeById } = plan;

  // 4. Proxy groups
  return groups.map((group) => {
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
}
