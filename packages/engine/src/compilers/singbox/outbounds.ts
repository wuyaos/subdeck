import type { Diagnostic } from '@subdeck/shared';
import type { ResolvedCompilePlan, ResolvedProxyNode } from '../../graph/types';
import { isRejectGroup } from './route-rules';

function serializeSingboxTls(node: ResolvedProxyNode): Record<string, unknown> | undefined {
  const tls = node.tls;
  if (!tls?.enabled) return undefined;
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

export function serializeSingboxOutbound(node: ResolvedProxyNode): Record<string, unknown> {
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

export function compileSingboxOutbounds(
  plan: ResolvedCompilePlan,
  diagnostics: Diagnostic[],
): Record<string, unknown>[] {
  const { ir, nodes, nodeById, groups, groupById } = plan;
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
      const defaultTolerance =
        group.spec.type === 'fallback'
          ? Math.max(500, ir.groupDefaults.toleranceMs)
          : ir.groupDefaults.toleranceMs;
      outbounds.push({
        type: 'urltest',
        tag: group.displayName,
        outbounds: memberTags,
        url: hc?.url ?? ir.groupDefaults.testUrl,
        interval: `${hc?.intervalSec ?? ir.groupDefaults.intervalSec}s`,
        tolerance: hc?.toleranceMs ?? defaultTolerance,
      });
    }
  }

  for (const node of nodes) {
    outbounds.push(serializeSingboxOutbound(node));
  }

  outbounds.push({ type: 'direct', tag: 'direct' });
  return outbounds;
}
