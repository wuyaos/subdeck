import type { ProxyNode, TlsConfig, TransportConfig } from '@subdeck/shared';

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function asString(val: unknown): string | undefined {
  return typeof val === 'string' && val.length > 0 ? val : undefined;
}

function parseSingboxTls(raw: unknown): TlsConfig | undefined {
  const tls = asRecord(raw);
  if (!tls) return undefined;
  const enabled = Boolean(tls.enabled);
  const serverName = asString(tls.server_name);
  const alpn = Array.isArray(tls.alpn) ? tls.alpn.map(String).filter(Boolean) : undefined;
  const utls = asRecord(tls.utls);
  const fingerprint = asString(utls?.fingerprint);
  const skipCertVerify = typeof tls.insecure === 'boolean' ? tls.insecure : undefined;
  const realityRec = asRecord(tls.reality);
  const pbk = asString(realityRec?.public_key);
  const sid = asString(realityRec?.short_id);
  const reality =
    realityRec?.enabled && pbk ? { publicKey: pbk, ...(sid ? { shortId: sid } : {}) } : undefined;

  return {
    enabled,
    ...(serverName ? { serverName } : {}),
    ...(alpn?.length ? { alpn } : {}),
    ...(fingerprint ? { fingerprint } : {}),
    ...(skipCertVerify !== undefined ? { skipCertVerify } : {}),
    ...(reality ? { reality } : {}),
  };
}

function parseSingboxTransport(raw: unknown): TransportConfig | undefined {
  const tr = asRecord(raw);
  if (!tr) return undefined;
  const type = asString(tr.type)?.toLowerCase();
  if (type === 'ws') {
    const path = asString(tr.path);
    const headersObj = asRecord(tr.headers);
    const headers: Record<string, string> = {};
    if (headersObj) {
      for (const [k, v] of Object.entries(headersObj)) {
        if (typeof v === 'string') headers[k] = v;
      }
    }
    return {
      type: 'ws',
      ...(path ? { path } : {}),
      ...(Object.keys(headers).length ? { headers } : {}),
      ...(typeof tr.max_early_data === 'number' ? { maxEarlyData: tr.max_early_data } : {}),
      ...(asString(tr.early_data_header_name)
        ? { earlyDataHeaderName: asString(tr.early_data_header_name) }
        : {}),
    };
  }
  if (type === 'grpc') {
    return { type: 'grpc', serviceName: asString(tr.service_name) ?? '' };
  }
  if (type === 'http') {
    const host = Array.isArray(tr.host) ? tr.host.map(String).filter(Boolean) : undefined;
    return {
      type: 'http',
      ...(host?.length ? { host } : {}),
      ...(asString(tr.path) ? { path: asString(tr.path) } : {}),
      ...(asString(tr.method) ? { method: asString(tr.method) } : {}),
    };
  }
  if (type === 'httpupgrade') {
    return {
      type: 'httpupgrade',
      ...(asString(tr.host) ? { host: asString(tr.host) } : {}),
      ...(asString(tr.path) ? { path: asString(tr.path) } : {}),
    };
  }
  return { type: 'tcp' };
}

const NON_NODE_TYPES = new Set(['direct', 'block', 'dns', 'selector', 'urltest']);

/**
 * Parse a Sing-box JSON config (`{ outbounds: [...] }`) into canonical `ProxyNode[]`.
 */
export function parseSingboxJsonOutbounds(
  input: string,
  idPrefix: string,
): { nodes: ProxyNode[]; warnings: string[] } | null {
  let doc: unknown;
  try {
    doc = JSON.parse(input);
  } catch {
    return null;
  }

  const root = asRecord(doc);
  if (!root || !Array.isArray(root.outbounds)) {
    return null;
  }

  const nodes: ProxyNode[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < root.outbounds.length; i += 1) {
    const item = asRecord(root.outbounds[i]);
    if (!item) continue;
    const type = asString(item.type)?.toLowerCase();
    if (!type || NON_NODE_TYPES.has(type)) continue;

    const name = asString(item.tag) ?? `node-${i}`;
    const nodeId = `${idPrefix}:${i}`;
    const tls = parseSingboxTls(item.tls);
    const transport = parseSingboxTransport(item.transport);

    if (type === 'wireguard') {
      const peers = Array.isArray(item.peers) ? asRecord(item.peers[0]) : null;
      const server = asString(peers?.address ?? item.server);
      const port = Number(peers?.port ?? item.server_port);
      const privateKey = asString(item.private_key);
      const publicKey = asString(peers?.public_key ?? item.peer_public_key);
      const addresses = Array.isArray(item.address ?? item.local_address)
        ? ((item.address ?? item.local_address) as unknown[]).map(String)
        : [];
      const ip = addresses.find((a) => !a.includes(':')) ?? addresses[0] ?? '10.0.0.2/32';
      const ipv6 = addresses.find((a) => a.includes(':'));
      if (!server || !Number.isInteger(port) || !privateKey || !publicKey) {
        warnings.push(`Skipped Sing-box wireguard outbound "${name}"`);
        continue;
      }
      nodes.push({
        id: nodeId,
        name,
        protocol: 'wireguard',
        server,
        port,
        udp: true,
        wg: {
          privateKey,
          publicKey,
          ip,
          ...(ipv6 ? { ipv6 } : {}),
          ...(asString(peers?.pre_shared_key ?? item.pre_shared_key)
            ? { preSharedKey: asString(peers?.pre_shared_key ?? item.pre_shared_key) }
            : {}),
          ...(typeof item.mtu === 'number' ? { mtu: item.mtu } : {}),
        },
      });
      continue;
    }

    const server = asString(item.server);
    const port = Number(item.server_port);
    if (!server || !Number.isInteger(port) || port < 1 || port > 65535) {
      warnings.push(`Skipped Sing-box outbound "${name}": invalid server/port`);
      continue;
    }

    if (type === 'vless') {
      const uuid = asString(item.uuid);
      if (!uuid) continue;
      nodes.push({
        id: nodeId,
        name,
        protocol: 'vless',
        server,
        port,
        uuid,
        encryption: 'none',
        ...(asString(item.flow) ? { flow: asString(item.flow) } : {}),
        ...(tls ? { tls } : {}),
        ...(transport ? { transport } : {}),
      });
    } else if (type === 'vmess') {
      const uuid = asString(item.uuid);
      if (!uuid) continue;
      nodes.push({
        id: nodeId,
        name,
        protocol: 'vmess',
        server,
        port,
        uuid,
        alterId: typeof item.alter_id === 'number' ? item.alter_id : 0,
        cipher: asString(item.security) ?? 'auto',
        ...(tls ? { tls } : {}),
        ...(transport ? { transport } : {}),
      });
    } else if (type === 'trojan') {
      const password = asString(item.password);
      if (!password) continue;
      nodes.push({
        id: nodeId,
        name,
        protocol: 'trojan',
        server,
        port,
        password,
        ...(tls ? { tls } : {}),
        ...(transport ? { transport } : {}),
      });
    } else if (type === 'shadowsocks') {
      const cipher = asString(item.method);
      const password = asString(item.password);
      if (!cipher || password === undefined) continue;
      nodes.push({
        id: nodeId,
        name,
        protocol: 'ss',
        server,
        port,
        cipher,
        password,
        ...(asString(item.plugin) ? { plugin: asString(item.plugin) } : {}),
      });
    } else if (type === 'hysteria2') {
      nodes.push({
        id: nodeId,
        name,
        protocol: 'hysteria2',
        server,
        port,
        password: asString(item.password) ?? '',
        ...(typeof item.up_mbps === 'number' ? { upMbps: item.up_mbps } : {}),
        ...(typeof item.down_mbps === 'number' ? { downMbps: item.down_mbps } : {}),
        ...(tls ? { tls } : {}),
      });
    } else if (type === 'tuic') {
      const uuid = asString(item.uuid);
      if (!uuid) continue;
      const cc = asString(item.congestion_control);
      const urm = asString(item.udp_relay_mode);
      nodes.push({
        id: nodeId,
        name,
        protocol: 'tuic',
        server,
        port,
        uuid,
        ...(asString(item.password) ? { password: asString(item.password) } : {}),
        ...(cc === 'cubic' || cc === 'new_reno' || cc === 'bbr' ? { congestionControl: cc } : {}),
        ...(urm === 'native' || urm === 'quic' ? { udpRelayMode: urm } : {}),
        ...(tls ? { tls } : {}),
      });
    } else if (type === 'socks') {
      nodes.push({
        id: nodeId,
        name,
        protocol: 'socks5',
        server,
        port,
        ...(asString(item.username) ? { username: asString(item.username) } : {}),
        ...(asString(item.password) ? { password: asString(item.password) } : {}),
      });
    } else if (type === 'http') {
      nodes.push({
        id: nodeId,
        name,
        protocol: 'http',
        server,
        port,
        ...(asString(item.username) ? { username: asString(item.username) } : {}),
        ...(asString(item.password) ? { password: asString(item.password) } : {}),
        ...(tls ? { tls } : {}),
      });
    } else if (type === 'anytls') {
      const password = asString(item.password);
      if (!password) continue;
      nodes.push({
        id: nodeId,
        name,
        protocol: 'anytls',
        server,
        port,
        password,
        ...(tls ? { tls } : {}),
      });
    } else {
      warnings.push(`Skipped unsupported Sing-box outbound type "${type}" ("${name}")`);
    }
  }

  return { nodes, warnings };
}
