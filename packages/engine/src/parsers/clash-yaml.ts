import type { ProxyNode, TlsConfig, TransportConfig } from '@subdeck/shared';
import yaml from 'yaml';

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function asString(val: unknown): string | undefined {
  return typeof val === 'string' && val.length > 0 ? val : undefined;
}

function asBool(val: unknown): boolean | undefined {
  return typeof val === 'boolean' ? val : undefined;
}

function asPort(val: unknown): number | null {
  const n = typeof val === 'number' ? val : typeof val === 'string' ? Number(val) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > 65535) return null;
  return n;
}

function parseMbps(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  if (typeof val === 'string') {
    const m = val.trim().match(/^(\d+(?:\.\d+)?)\s*(mbps|kbps|gbps)?$/i);
    if (!m) return undefined;
    const num = Number(m[1]);
    const unit = m[2]?.toLowerCase();
    if (unit === 'gbps') return num * 1000;
    if (unit === 'kbps') return Math.max(1, Math.round(num / 1000));
    return num;
  }
  return undefined;
}

function parseStringArray(val: unknown): string[] | undefined {
  if (Array.isArray(val)) {
    const list = val.map((item) => String(item)).filter(Boolean);
    return list.length > 0 ? list : undefined;
  }
  if (typeof val === 'string' && val.trim()) {
    return val
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return undefined;
}

function parseClashTransport(raw: Record<string, unknown>): TransportConfig | undefined {
  const network = asString(raw.network)?.toLowerCase();
  if (!network || network === 'tcp') return { type: 'tcp' };

  if (network === 'ws') {
    const opts = asRecord(raw['ws-opts']);
    const path = asString(opts?.path);
    const headersObj = asRecord(opts?.headers);
    const headers: Record<string, string> = {};
    if (headersObj) {
      for (const [k, v] of Object.entries(headersObj)) {
        if (typeof v === 'string') headers[k] = v;
      }
    }
    const maxEarlyData =
      typeof opts?.['max-early-data'] === 'number' ? opts['max-early-data'] : undefined;
    const earlyDataHeaderName = asString(opts?.['early-data-header-name']);
    return {
      type: 'ws',
      ...(path ? { path } : {}),
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
      ...(maxEarlyData !== undefined ? { maxEarlyData } : {}),
      ...(earlyDataHeaderName ? { earlyDataHeaderName } : {}),
    };
  }

  if (network === 'grpc') {
    const opts = asRecord(raw['grpc-opts']);
    const serviceName = asString(opts?.['grpc-service-name']) ?? '';
    return { type: 'grpc', serviceName };
  }

  if (network === 'h2' || network === 'http') {
    const opts = asRecord(raw['h2-opts']) ?? asRecord(raw['http-opts']);
    const host = parseStringArray(opts?.host);
    const path = asString(Array.isArray(opts?.path) ? opts?.path[0] : opts?.path);
    const method = asString(opts?.method);
    return {
      type: 'http',
      ...(host ? { host } : {}),
      ...(path ? { path } : {}),
      ...(method ? { method } : {}),
    };
  }

  if (network === 'httpupgrade') {
    const opts = asRecord(raw['httpupgrade-opts']) ?? asRecord(raw['ws-opts']);
    const path = asString(opts?.path);
    const host = asString(opts?.host);
    return {
      type: 'httpupgrade',
      ...(host ? { host } : {}),
      ...(path ? { path } : {}),
    };
  }

  if (network === 'xhttp' || network === 'splithttp') {
    const opts = asRecord(raw['xhttp-opts']) ?? asRecord(raw['splithttp-opts']);
    const path = asString(opts?.path);
    const host = asString(opts?.host);
    const rawMode = asString(opts?.mode);
    const mode =
      rawMode === 'auto' ||
      rawMode === 'packet-up' ||
      rawMode === 'stream-up' ||
      rawMode === 'stream-one'
        ? rawMode
        : undefined;
    const extra = asRecord(opts?.extra) ?? undefined;
    return {
      type: 'xhttp',
      ...(host ? { host } : {}),
      ...(path ? { path } : {}),
      ...(mode ? { mode } : {}),
      ...(extra ? { extra } : {}),
    };
  }

  return { type: 'tcp' };
}

function parseClashTls(
  raw: Record<string, unknown>,
  defaultEnabled: boolean,
): TlsConfig | undefined {
  const enabled = asBool(raw.tls) ?? defaultEnabled;
  const serverName = asString(raw.servername) ?? asString(raw.sni);
  const alpn = parseStringArray(raw.alpn);
  const fingerprint = asString(raw['client-fingerprint']) ?? asString(raw.fingerprint);
  const skipCertVerify = asBool(raw['skip-cert-verify']);
  const realityOpts = asRecord(raw['reality-opts']);
  const pbk = asString(realityOpts?.['public-key']);
  const sid = asString(realityOpts?.['short-id']);
  const reality = pbk ? { publicKey: pbk, ...(sid ? { shortId: sid } : {}) } : undefined;

  if (
    !enabled &&
    !serverName &&
    !alpn &&
    !fingerprint &&
    skipCertVerify === undefined &&
    !reality
  ) {
    return undefined;
  }

  return {
    enabled: enabled || Boolean(reality),
    ...(serverName ? { serverName } : {}),
    ...(alpn ? { alpn } : {}),
    ...(fingerprint ? { fingerprint } : {}),
    ...(skipCertVerify !== undefined ? { skipCertVerify } : {}),
    ...(reality ? { reality } : {}),
  };
}

export function parseClashYamlProxies(
  input: string,
  idPrefix: string,
): { nodes: ProxyNode[]; warnings: string[] } | null {
  let doc: unknown;
  try {
    doc = yaml.parse(input);
  } catch {
    return null;
  }

  const root = asRecord(doc);
  if (!root || !Array.isArray(root.proxies)) {
    return null;
  }

  const nodes: ProxyNode[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < root.proxies.length; i += 1) {
    const item = asRecord(root.proxies[i]);
    if (!item) {
      warnings.push(`Skipped non-object Clash proxy at index ${i}`);
      continue;
    }

    const name = asString(item.name);
    const server = asString(item.server);
    const port = asPort(item.port);
    const rawType = asString(item.type)?.toLowerCase();

    if (!name || !server || port === null || !rawType) {
      warnings.push(`Skipped invalid Clash proxy at index ${i} (missing name/server/port/type)`);
      continue;
    }

    const nodeId = `${idPrefix}:${i}`;
    const udp = asBool(item.udp);
    const tfo = asBool(item.tfo);
    const transport = parseClashTransport(item);

    if (rawType === 'vless') {
      const uuid = asString(item.uuid);
      if (!uuid) {
        warnings.push(`Skipped VLESS proxy "${name}": missing uuid`);
        continue;
      }
      const tls = parseClashTls(item, false);
      const flow = asString(item.flow);
      nodes.push({
        id: nodeId,
        name,
        protocol: 'vless',
        server,
        port,
        uuid,
        encryption: asString(item.encryption) ?? 'none',
        ...(flow ? { flow } : {}),
        ...(udp !== undefined ? { udp } : {}),
        ...(tfo !== undefined ? { tfo } : {}),
        ...(transport ? { transport } : {}),
        ...(tls ? { tls } : {}),
      });
    } else if (rawType === 'vmess') {
      const uuid = asString(item.uuid);
      if (!uuid) {
        warnings.push(`Skipped VMess proxy "${name}": missing uuid`);
        continue;
      }
      const tls = parseClashTls(item, false);
      const alterId = typeof item.alterId === 'number' ? item.alterId : 0;
      nodes.push({
        id: nodeId,
        name,
        protocol: 'vmess',
        server,
        port,
        uuid,
        alterId,
        cipher: asString(item.cipher) ?? 'auto',
        ...(udp !== undefined ? { udp } : {}),
        ...(tfo !== undefined ? { tfo } : {}),
        ...(transport ? { transport } : {}),
        ...(tls ? { tls } : {}),
      });
    } else if (rawType === 'trojan') {
      const password = asString(item.password);
      if (!password) {
        warnings.push(`Skipped Trojan proxy "${name}": missing password`);
        continue;
      }
      const tls = parseClashTls(item, true);
      nodes.push({
        id: nodeId,
        name,
        protocol: 'trojan',
        server,
        port,
        password,
        ...(udp !== undefined ? { udp } : {}),
        ...(tfo !== undefined ? { tfo } : {}),
        ...(transport ? { transport } : {}),
        ...(tls ? { tls } : {}),
      });
    } else if (rawType === 'ss') {
      const cipher = asString(item.cipher);
      const password = asString(item.password);
      if (!cipher || password === undefined) {
        warnings.push(`Skipped SS proxy "${name}": missing cipher/password`);
        continue;
      }
      const plugin = asString(item.plugin);
      const pluginOpts = asRecord(item['plugin-opts']) ?? undefined;
      nodes.push({
        id: nodeId,
        name,
        protocol: 'ss',
        server,
        port,
        cipher,
        password,
        ...(udp !== undefined ? { udp } : {}),
        ...(tfo !== undefined ? { tfo } : {}),
        ...(plugin ? { plugin } : {}),
        ...(pluginOpts ? { pluginOpts } : {}),
      });
    } else if (rawType === 'hysteria2') {
      const password = asString(item.password) ?? '';
      const obfsType = asString(item.obfs);
      const obfsPassword = asString(item['obfs-password']);
      const upMbps = parseMbps(item.up);
      const downMbps = parseMbps(item.down);
      const ports =
        asString(item.ports) ?? (typeof item.ports === 'number' ? String(item.ports) : undefined);
      const tls = parseClashTls(item, true);
      nodes.push({
        id: nodeId,
        name,
        protocol: 'hysteria2',
        server,
        port,
        password,
        ...(udp !== undefined ? { udp } : {}),
        ...(tfo !== undefined ? { tfo } : {}),
        ...(obfsType
          ? { obfs: { type: obfsType, ...(obfsPassword ? { password: obfsPassword } : {}) } }
          : {}),
        ...(upMbps !== undefined ? { upMbps } : {}),
        ...(downMbps !== undefined ? { downMbps } : {}),
        ...(ports ? { ports } : {}),
        ...(tls ? { tls } : {}),
      });
    } else if (rawType === 'tuic') {
      const uuid = asString(item.uuid);
      if (!uuid) {
        warnings.push(`Skipped TUIC proxy "${name}": missing uuid`);
        continue;
      }
      const password = asString(item.password);
      const ccRaw = asString(item['congestion-controller'])?.toLowerCase();
      const congestionControl =
        ccRaw === 'cubic' || ccRaw === 'new_reno' || ccRaw === 'bbr' ? ccRaw : 'bbr';
      const urmRaw = asString(item['udp-relay-mode'])?.toLowerCase();
      const udpRelayMode = urmRaw === 'quic' ? 'quic' : 'native';
      const tls = parseClashTls(item, true);
      nodes.push({
        id: nodeId,
        name,
        protocol: 'tuic',
        server,
        port,
        uuid,
        ...(password ? { password } : {}),
        congestionControl,
        udpRelayMode,
        ...(udp !== undefined ? { udp } : {}),
        ...(tfo !== undefined ? { tfo } : {}),
        ...(tls ? { tls } : {}),
      });
    } else if (rawType === 'wireguard') {
      const privateKey = asString(item['private-key']);
      const publicKey = asString(item['public-key']);
      const ip = asString(item.ip);
      if (!privateKey || !publicKey || !ip) {
        warnings.push(`Skipped WireGuard proxy "${name}": missing key or ip`);
        continue;
      }
      const preSharedKey = asString(item['pre-shared-key']);
      const ipv6 = asString(item.ipv6);
      const reservedRaw = item.reserved;
      const reserved =
        Array.isArray(reservedRaw) &&
        reservedRaw.length === 3 &&
        reservedRaw.every((x) => typeof x === 'number' && Number.isInteger(x))
          ? ([reservedRaw[0]!, reservedRaw[1]!, reservedRaw[2]!] as [number, number, number])
          : undefined;
      const mtu = typeof item.mtu === 'number' && item.mtu > 0 ? Math.floor(item.mtu) : undefined;
      nodes.push({
        id: nodeId,
        name,
        protocol: 'wireguard',
        server,
        port,
        ...(udp !== undefined ? { udp } : {}),
        wg: {
          privateKey,
          publicKey,
          ip,
          ...(preSharedKey ? { preSharedKey } : {}),
          ...(ipv6 ? { ipv6 } : {}),
          ...(reserved ? { reserved } : {}),
          ...(mtu ? { mtu } : {}),
        },
      });
    } else if (rawType === 'socks5') {
      const username = asString(item.username);
      const password = asString(item.password);
      const tls = parseClashTls(item, false);
      nodes.push({
        id: nodeId,
        name,
        protocol: 'socks5',
        server,
        port,
        ...(username ? { username } : {}),
        ...(password ? { password } : {}),
        ...(udp !== undefined ? { udp } : {}),
        ...(tls ? { tls } : {}),
      });
    } else if (rawType === 'http') {
      const username = asString(item.username);
      const password = asString(item.password);
      const tls = parseClashTls(item, false);
      nodes.push({
        id: nodeId,
        name,
        protocol: 'http',
        server,
        port,
        ...(username ? { username } : {}),
        ...(password ? { password } : {}),
        ...(tls ? { tls } : {}),
      });
    } else if (rawType === 'anytls') {
      const password = asString(item.password);
      if (!password) {
        warnings.push(`Skipped AnyTLS proxy "${name}": missing password`);
        continue;
      }
      const tls = parseClashTls(item, true);
      nodes.push({
        id: nodeId,
        name,
        protocol: 'anytls',
        server,
        port,
        password,
        ...(udp !== undefined ? { udp } : { udp: true }),
        ...(tfo !== undefined ? { tfo } : {}),
        ...(tls ? { tls } : {}),
      });
    } else {
      warnings.push(`Skipped unsupported Clash proxy type "${rawType}" ("${name}")`);
    }
  }

  return { nodes, warnings };
}
