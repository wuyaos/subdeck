import type { ProxyNode, TlsConfig, TransportConfig } from '@subdeck/shared';
import { decodeBase64Bytes, decodeBase64Utf8, encodeBase64Utf8 } from './base64';

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

function safeDecodeStrict(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parseBoolParam(val: string | undefined): boolean | undefined {
  if (val === undefined) return undefined;
  const lower = val.trim().toLowerCase();
  if (lower === '1' || lower === 'true' || lower === 'yes') return true;
  if (lower === '0' || lower === 'false' || lower === 'no') return false;
  return undefined;
}

function parseBandwidthMbps(val: string | undefined): number | undefined {
  if (!val) return undefined;
  const match = val.trim().match(/^(\d+(?:\.\d+)?)\s*(mbps|kbps|gbps)?$/i);
  if (!match) return undefined;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  const unit = match[2]?.toLowerCase();
  if (unit === 'gbps') return num * 1000;
  if (unit === 'kbps') return Math.max(1, Math.round(num / 1000));
  return num;
}

function parseHostPort(authorityRest: string): { server: string; port: number } | null {
  const trimmed = authorityRest.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('[')) {
    const endBracket = trimmed.indexOf(']');
    if (endBracket <= 1) return null;
    const server = trimmed.slice(1, endBracket);
    const portPart = trimmed.slice(endBracket + 1);
    if (!portPart.startsWith(':')) return null;
    const port = Number(portPart.slice(1));
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    return { server, port };
  }

  const lastColon = trimmed.lastIndexOf(':');
  if (lastColon <= 0) return null;
  const server = trimmed.slice(0, lastColon);
  const port = Number(trimmed.slice(lastColon + 1));
  if (!server || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { server, port };
}

interface ParsedUrlParts {
  scheme: string;
  userinfo: string;
  server: string;
  port: number;
  params: URLSearchParams;
  name: string;
}

function splitStandardUri(rawLine: string): ParsedUrlParts | null {
  const schemeIdx = rawLine.indexOf('://');
  if (schemeIdx <= 0) return null;
  const scheme = rawLine.slice(0, schemeIdx).toLowerCase();
  let rest = rawLine.slice(schemeIdx + 3);

  let name = '';
  const hashIdx = rest.indexOf('#');
  if (hashIdx >= 0) {
    name = safeDecodeStrict(rest.slice(hashIdx + 1)).trim();
    rest = rest.slice(0, hashIdx);
  }

  let queryStr = '';
  const qIdx = rest.indexOf('?');
  if (qIdx >= 0) {
    queryStr = rest.slice(qIdx + 1);
    rest = rest.slice(0, qIdx);
  }

  // Strip optional trailing slash before query (e.g., ss://...@host:port/?plugin=...)
  if (rest.endsWith('/')) {
    rest = rest.slice(0, -1);
  }

  const atIdx = rest.lastIndexOf('@');
  let userinfo = '';
  let hostPortPart = rest;
  if (atIdx >= 0) {
    userinfo = rest.slice(0, atIdx);
    hostPortPart = rest.slice(atIdx + 1);
  }

  const hp = parseHostPort(hostPortPart);
  if (!hp) return null;

  return {
    scheme,
    userinfo,
    server: hp.server,
    port: hp.port,
    params: new URLSearchParams(queryStr),
    name: name || `${hp.server}:${hp.port}`,
  };
}

function parseTransportFromParams(params: URLSearchParams): TransportConfig | undefined {
  const rawType = (params.get('type') || params.get('net') || 'tcp').trim().toLowerCase();
  const hostParam = params.get('host') ?? undefined;
  const pathParam = params.get('path') ?? undefined;

  if (rawType === 'ws' || rawType === 'websocket') {
    const headers: Record<string, string> | undefined = hostParam ? { Host: hostParam } : undefined;
    return {
      type: 'ws',
      ...(pathParam ? { path: pathParam } : {}),
      ...(headers ? { headers } : {}),
    };
  }
  if (rawType === 'grpc') {
    const serviceName = params.get('serviceName') || params.get('servicename') || pathParam || '';
    return {
      type: 'grpc',
      serviceName,
    };
  }
  if (rawType === 'http' || rawType === 'h2') {
    const hosts = hostParam
      ? hostParam
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;
    return {
      type: 'http',
      ...(hosts && hosts.length > 0 ? { host: hosts } : {}),
      ...(pathParam ? { path: pathParam } : {}),
    };
  }
  if (rawType === 'httpupgrade') {
    return {
      type: 'httpupgrade',
      ...(hostParam ? { host: hostParam } : {}),
      ...(pathParam ? { path: pathParam } : {}),
    };
  }
  if (rawType === 'xhttp' || rawType === 'splithttp') {
    const rawMode = params.get('mode')?.trim();
    const mode =
      rawMode === 'auto' ||
      rawMode === 'packet-up' ||
      rawMode === 'stream-up' ||
      rawMode === 'stream-one'
        ? rawMode
        : undefined;
    let extra: Record<string, unknown> | undefined;
    const rawExtra = params.get('extra');
    if (rawExtra) {
      try {
        const parsed = JSON.parse(rawExtra) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          extra = parsed as Record<string, unknown>;
        }
      } catch {
        // Ignore malformed xhttp extra JSON
      }
    }
    return {
      type: 'xhttp',
      ...(hostParam ? { host: hostParam } : {}),
      ...(pathParam ? { path: pathParam } : {}),
      ...(mode ? { mode } : {}),
      ...(extra ? { extra } : {}),
    };
  }
  return { type: 'tcp' };
}

function parseTlsFromParams(
  params: URLSearchParams,
  defaultEnabled: boolean,
): TlsConfig | undefined {
  const security = params.get('security')?.trim().toLowerCase();
  const enabled =
    security === 'none'
      ? false
      : security === 'tls' || security === 'reality'
        ? true
        : defaultEnabled;

  const serverName = params.get('sni') || params.get('peer') || undefined;
  const alpnRaw = params.get('alpn');
  const alpn = alpnRaw
    ? alpnRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;
  const fingerprint = params.get('fp') || params.get('fingerprint') || undefined;
  const skipCertVerify =
    parseBoolParam(params.get('allowInsecure') ?? undefined) ??
    parseBoolParam(params.get('insecure') ?? undefined) ??
    parseBoolParam(params.get('allow_insecure') ?? undefined);

  const pbk = params.get('pbk') || undefined;
  const sid = params.get('sid') || undefined;
  const reality =
    security === 'reality' || pbk
      ? { publicKey: pbk ?? '', ...(sid ? { shortId: sid } : {}) }
      : undefined;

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
    enabled,
    ...(serverName ? { serverName } : {}),
    ...(alpn && alpn.length > 0 ? { alpn } : {}),
    ...(fingerprint ? { fingerprint } : {}),
    ...(skipCertVerify !== undefined ? { skipCertVerify } : {}),
    ...(reality ? { reality } : {}),
  };
}

function parsePluginString(rawPlugin: string): {
  plugin: string;
  pluginOpts?: Record<string, unknown>;
} {
  const parts = rawPlugin
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  const plugin = parts[0] ?? rawPlugin;
  const pluginOpts: Record<string, unknown> = {};
  for (let i = 1; i < parts.length; i += 1) {
    const part = parts[i]!;
    const eqIdx = part.indexOf('=');
    if (eqIdx > 0) {
      const k = part.slice(0, eqIdx).trim();
      const v = part.slice(eqIdx + 1).trim();
      pluginOpts[k] = v;
    } else if (part) {
      pluginOpts[part] = true;
    }
  }
  return {
    plugin,
    ...(Object.keys(pluginOpts).length > 0 ? { pluginOpts } : {}),
  };
}

function parseVmessUri(line: string, id: string): ProxyNode | null {
  const body = line.slice('vmess://'.length).trim();
  const hashIdx = body.indexOf('#');
  const beforeHash = hashIdx >= 0 ? body.slice(0, hashIdx) : body;
  const decoded = decodeBase64Utf8(beforeHash);

  if (decoded && decoded.trim().startsWith('{')) {
    try {
      const obj = JSON.parse(decoded) as Record<string, unknown>;
      const server = String(obj.add ?? '').trim();
      const port = Number(obj.port);
      const uuid = String(obj.id ?? '').trim();
      if (!server || !Number.isInteger(port) || port < 1 || port > 65535 || !uuid) {
        return null;
      }
      const name = String(obj.ps ?? '').trim() || `${server}:${port}`;
      const aid = obj.aid !== undefined ? Number(obj.aid) : 0;
      const cipher = typeof obj.scy === 'string' && obj.scy ? obj.scy : 'auto';
      const net = typeof obj.net === 'string' ? obj.net.toLowerCase() : 'tcp';
      const hostStr = typeof obj.host === 'string' && obj.host ? obj.host : undefined;
      const pathStr = typeof obj.path === 'string' && obj.path ? obj.path : undefined;

      let transport: TransportConfig | undefined;
      if (net === 'ws') {
        transport = {
          type: 'ws',
          ...(pathStr ? { path: pathStr } : {}),
          ...(hostStr ? { headers: { Host: hostStr } } : {}),
        };
      } else if (net === 'grpc') {
        transport = { type: 'grpc', serviceName: pathStr ?? '' };
      } else if (net === 'h2' || net === 'http') {
        transport = {
          type: 'http',
          ...(hostStr
            ? {
                host: hostStr
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
              }
            : {}),
          ...(pathStr ? { path: pathStr } : {}),
        };
      } else if (net === 'httpupgrade') {
        transport = {
          type: 'httpupgrade',
          ...(hostStr ? { host: hostStr } : {}),
          ...(pathStr ? { path: pathStr } : {}),
        };
      } else {
        transport = { type: 'tcp' };
      }

      const tlsEnabled = obj.tls === 'tls' || obj.tls === true;
      const sni = typeof obj.sni === 'string' && obj.sni ? obj.sni : hostStr;
      const alpn =
        typeof obj.alpn === 'string' && obj.alpn
          ? obj.alpn
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined;
      const fp = typeof obj.fp === 'string' && obj.fp ? obj.fp : undefined;
      const skipCertVerify =
        typeof obj['skip-cert-verify'] === 'boolean'
          ? obj['skip-cert-verify']
          : typeof obj.allowInsecure === 'boolean'
            ? obj.allowInsecure
            : undefined;

      const tls: TlsConfig | undefined = tlsEnabled
        ? {
            enabled: true,
            ...(sni ? { serverName: sni } : {}),
            ...(alpn && alpn.length > 0 ? { alpn } : {}),
            ...(fp ? { fingerprint: fp } : {}),
            ...(skipCertVerify !== undefined ? { skipCertVerify } : {}),
          }
        : undefined;

      return {
        id,
        name,
        protocol: 'vmess',
        server,
        port,
        uuid,
        alterId: Number.isInteger(aid) ? aid : 0,
        cipher,
        udp: true,
        ...(transport ? { transport } : {}),
        ...(tls ? { tls } : {}),
      };
    } catch {
      return null;
    }
  }

  // Fallback: URI-style vmess://uuid@host:port?params#name
  const parts = splitStandardUri(line);
  if (!parts || !parts.userinfo) return null;
  const uuid = safeDecodeStrict(parts.userinfo);
  const cipher = parts.params.get('encryption') || 'auto';
  const transport = parseTransportFromParams(parts.params);
  const tls = parseTlsFromParams(parts.params, false);
  return {
    id,
    name: parts.name,
    protocol: 'vmess',
    server: parts.server,
    port: parts.port,
    uuid,
    alterId: Number(parts.params.get('alterId') ?? 0) || 0,
    cipher,
    udp: true,
    ...(transport ? { transport } : {}),
    ...(tls ? { tls } : {}),
  };
}

function parseSsUri(line: string, id: string): ProxyNode | null {
  let rest = line.slice('ss://'.length).trim();
  let name = '';
  const hashIdx = rest.indexOf('#');
  if (hashIdx >= 0) {
    name = safeDecodeStrict(rest.slice(hashIdx + 1)).trim();
    rest = rest.slice(0, hashIdx);
  }

  let queryStr = '';
  const qIdx = rest.indexOf('?');
  if (qIdx >= 0) {
    queryStr = rest.slice(qIdx + 1);
    rest = rest.slice(0, qIdx);
  }
  if (rest.endsWith('/')) {
    rest = rest.slice(0, -1);
  }
  const params = new URLSearchParams(queryStr);

  let cipher = '';
  let password = '';
  let server = '';
  let port = 0;

  const atIdx = rest.lastIndexOf('@');
  if (atIdx >= 0) {
    // SIP002 or SS2022 plaintext userinfo
    const userPart = rest.slice(0, atIdx);
    const hp = parseHostPort(rest.slice(atIdx + 1));
    if (!hp) return null;
    server = hp.server;
    port = hp.port;

    const decodedUser = userPart.includes(':')
      ? safeDecodeStrict(userPart)
      : decodeBase64Utf8(userPart);
    if (!decodedUser || !decodedUser.includes(':')) return null;
    const colonIdx = decodedUser.indexOf(':');
    cipher = decodedUser.slice(0, colonIdx);
    password = decodedUser.slice(colonIdx + 1);
  } else {
    // Legacy ss://base64(method:password@host:port)
    const decoded = decodeBase64Utf8(rest);
    if (!decoded) return null;
    const decAt = decoded.lastIndexOf('@');
    if (decAt < 0) return null;
    const credPart = decoded.slice(0, decAt);
    const hp = parseHostPort(decoded.slice(decAt + 1));
    if (!hp) return null;
    server = hp.server;
    port = hp.port;
    const colonIdx = credPart.indexOf(':');
    if (colonIdx <= 0) return null;
    cipher = credPart.slice(0, colonIdx);
    password = credPart.slice(colonIdx + 1);
  }

  if (!cipher || !server || !port) return null;

  const rawPlugin = params.get('plugin');
  const pluginParsed = rawPlugin ? parsePluginString(safeDecodeStrict(rawPlugin)) : undefined;

  return {
    id,
    name: name || `${server}:${port}`,
    protocol: 'ss',
    server,
    port,
    cipher,
    password,
    udp: true,
    ...(pluginParsed ? pluginParsed : {}),
  };
}

function parseWireGuardReserved(raw: string | null): [number, number, number] | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (trimmed.includes(',')) {
    const nums = trimmed.split(',').map((s) => Number(s.trim()));
    if (nums.length === 3 && nums.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      return [nums[0]!, nums[1]!, nums[2]!];
    }
  }
  const bytes = decodeBase64Bytes(trimmed);
  if (bytes && bytes.length === 3) {
    return [bytes[0]!, bytes[1]!, bytes[2]!];
  }
  return undefined;
}

/**
 * Parse a single proxy share URI (supporting all 9 SubDeck protocols).
 */
export function parseProxyUri(rawLine: string, nodeId: string): ProxyNode | null {
  const line = rawLine.trim();
  if (!line || line.startsWith('#') || !line.includes('://')) return null;

  const scheme = line.slice(0, line.indexOf('://')).toLowerCase();

  if (scheme === 'vmess') {
    return parseVmessUri(line, nodeId);
  }

  if (scheme === 'ss') {
    return parseSsUri(line, nodeId);
  }

  const parts = splitStandardUri(line);
  if (!parts) return null;

  if (scheme === 'vless') {
    const uuid = safeDecodeStrict(parts.userinfo);
    if (!uuid) return null;
    const transport = parseTransportFromParams(parts.params);
    const tls = parseTlsFromParams(parts.params, false);
    const flow = parts.params.get('flow') || undefined;
    const encryption = parts.params.get('encryption') || 'none';
    return {
      id: nodeId,
      name: parts.name,
      protocol: 'vless',
      server: parts.server,
      port: parts.port,
      uuid,
      encryption,
      ...(flow ? { flow } : {}),
      udp: true,
      ...(transport ? { transport } : {}),
      ...(tls ? { tls } : {}),
    };
  }

  if (scheme === 'trojan') {
    const password = safeDecodeStrict(parts.userinfo);
    if (!password) return null;
    const transport = parseTransportFromParams(parts.params);
    const tls = parseTlsFromParams(parts.params, true);
    return {
      id: nodeId,
      name: parts.name,
      protocol: 'trojan',
      server: parts.server,
      port: parts.port,
      password,
      udp: true,
      ...(transport ? { transport } : {}),
      ...(tls ? { tls } : {}),
    };
  }

  if (scheme === 'hysteria2' || scheme === 'hy2') {
    const password = safeDecodeStrict(parts.userinfo);
    const obfsType = parts.params.get('obfs');
    const obfsPass = parts.params.get('obfs-password') ?? undefined;
    const upMbps = parseBandwidthMbps(
      parts.params.get('upmbps') ?? parts.params.get('up') ?? undefined,
    );
    const downMbps = parseBandwidthMbps(
      parts.params.get('downmbps') ?? parts.params.get('down') ?? undefined,
    );
    const ports = parts.params.get('mport') || parts.params.get('ports') || undefined;
    const tls = parseTlsFromParams(parts.params, true);

    return {
      id: nodeId,
      name: parts.name,
      protocol: 'hysteria2',
      server: parts.server,
      port: parts.port,
      password,
      udp: true,
      ...(obfsType && obfsType !== 'none'
        ? { obfs: { type: obfsType, ...(obfsPass ? { password: obfsPass } : {}) } }
        : {}),
      ...(upMbps !== undefined ? { upMbps } : {}),
      ...(downMbps !== undefined ? { downMbps } : {}),
      ...(ports ? { ports } : {}),
      ...(tls ? { tls } : {}),
    };
  }

  if (scheme === 'tuic') {
    const rawUser = safeDecodeStrict(parts.userinfo);
    const colonIdx = rawUser.indexOf(':');
    const uuid = colonIdx >= 0 ? rawUser.slice(0, colonIdx) : rawUser;
    const password = colonIdx >= 0 ? rawUser.slice(colonIdx + 1) : '';
    if (!uuid) return null;
    const ccRaw = (
      parts.params.get('congestion_control') ||
      parts.params.get('congestion-controller') ||
      'bbr'
    ).toLowerCase();
    const congestionControl =
      ccRaw === 'cubic' || ccRaw === 'new_reno' || ccRaw === 'bbr' ? ccRaw : 'bbr';
    const udpRelayRaw = (
      parts.params.get('udp_relay_mode') ||
      parts.params.get('udp-relay-mode') ||
      'native'
    ).toLowerCase();
    const udpRelayMode = udpRelayRaw === 'quic' ? 'quic' : 'native';
    const tls = parseTlsFromParams(parts.params, true);

    return {
      id: nodeId,
      name: parts.name,
      protocol: 'tuic',
      server: parts.server,
      port: parts.port,
      uuid,
      ...(password ? { password } : {}),
      congestionControl,
      udpRelayMode,
      udp: true,
      ...(tls ? { tls } : {}),
    };
  }

  if (scheme === 'wireguard' || scheme === 'wg') {
    const privateKey = safeDecodeStrict(parts.userinfo);
    const publicKey = parts.params.get('publickey') || parts.params.get('publicKey') || '';
    const preSharedKey = parts.params.get('presharedkey') || parts.params.get('psk') || undefined;
    const rawAddress = parts.params.get('address') || parts.params.get('ip') || '10.0.0.2/32';
    const addresses = rawAddress
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const ip = addresses.find((a) => !a.includes(':')) ?? addresses[0] ?? '10.0.0.2/32';
    const ipv6 = addresses.find((a) => a.includes(':'));
    const reserved = parseWireGuardReserved(parts.params.get('reserved'));
    const mtuRaw = parts.params.get('mtu');
    const mtu = mtuRaw ? Number(mtuRaw) : undefined;
    if (!privateKey || !publicKey) return null;

    return {
      id: nodeId,
      name: parts.name,
      protocol: 'wireguard',
      server: parts.server,
      port: parts.port,
      udp: true,
      wg: {
        privateKey,
        publicKey,
        ...(preSharedKey ? { preSharedKey } : {}),
        ip,
        ...(ipv6 ? { ipv6 } : {}),
        ...(reserved ? { reserved } : {}),
        ...(mtu && Number.isInteger(mtu) && mtu > 0 ? { mtu } : {}),
      },
    };
  }

  if (scheme === 'socks5' || scheme === 'socks') {
    let username: string | undefined;
    let password: string | undefined;
    if (parts.userinfo) {
      const decodedUser = parts.userinfo.includes(':')
        ? safeDecodeStrict(parts.userinfo)
        : (decodeBase64Utf8(parts.userinfo) ?? safeDecodeStrict(parts.userinfo));
      const colonIdx = decodedUser.indexOf(':');
      if (colonIdx >= 0) {
        username = decodedUser.slice(0, colonIdx);
        password = decodedUser.slice(colonIdx + 1);
      } else {
        username = decodedUser;
      }
    }
    return {
      id: nodeId,
      name: parts.name,
      protocol: 'socks5',
      server: parts.server,
      port: parts.port,
      ...(username ? { username } : {}),
      ...(password ? { password } : {}),
      udp: true,
    };
  }

  if (scheme === 'http' || scheme === 'https') {
    let username: string | undefined;
    let password: string | undefined;
    if (parts.userinfo) {
      const decodedUser = safeDecodeStrict(parts.userinfo);
      const colonIdx = decodedUser.indexOf(':');
      if (colonIdx >= 0) {
        username = decodedUser.slice(0, colonIdx);
        password = decodedUser.slice(colonIdx + 1);
      } else {
        username = decodedUser;
      }
    }
    const tls =
      scheme === 'https'
        ? parseTlsFromParams(parts.params, true)
        : parseTlsFromParams(parts.params, false);
    return {
      id: nodeId,
      name: parts.name,
      protocol: 'http',
      server: parts.server,
      port: parts.port,
      ...(username ? { username } : {}),
      ...(password ? { password } : {}),
      ...(tls ? { tls } : {}),
    };
  }

  if (scheme === 'anytls') {
    const password = safeDecodeStrict(parts.userinfo);
    if (!password) return null;
    const tls = parseTlsFromParams(parts.params, true);
    const udpParam = parseBoolParam(parts.params.get('udp') ?? undefined);
    return {
      id: nodeId,
      name: parts.name,
      protocol: 'anytls',
      server: parts.server,
      port: parts.port,
      password,
      udp: udpParam ?? true,
      ...(tls ? { tls } : {}),
    };
  }

  return null;
}

function appendTransportParams(params: URLSearchParams, transport?: TransportConfig): void {
  if (!transport || transport.type === 'tcp') {
    params.set('type', 'tcp');
    return;
  }
  params.set('type', transport.type);
  if (transport.type === 'ws') {
    if (transport.path) params.set('path', transport.path);
    const host = transport.headers?.Host ?? transport.headers?.host;
    if (host) params.set('host', host);
  } else if (transport.type === 'grpc') {
    if (transport.serviceName) params.set('serviceName', transport.serviceName);
  } else if (transport.type === 'http') {
    if (transport.host?.length) params.set('host', transport.host.join(','));
    if (transport.path) params.set('path', transport.path);
  } else if (transport.type === 'httpupgrade') {
    if (transport.host) params.set('host', transport.host);
    if (transport.path) params.set('path', transport.path);
  } else if (transport.type === 'xhttp') {
    if (transport.host) params.set('host', transport.host);
    if (transport.path) params.set('path', transport.path);
    if (transport.mode) params.set('mode', transport.mode);
    if (transport.extra) params.set('extra', JSON.stringify(transport.extra));
  }
}

function appendTlsParams(params: URLSearchParams, tls?: TlsConfig): void {
  if (!tls) return;
  if (tls.reality) {
    params.set('security', 'reality');
    params.set('pbk', tls.reality.publicKey);
    if (tls.reality.shortId) params.set('sid', tls.reality.shortId);
  } else if (tls.enabled) {
    params.set('security', 'tls');
  } else {
    params.set('security', 'none');
  }
  if (tls.serverName) params.set('sni', tls.serverName);
  if (tls.alpn?.length) params.set('alpn', tls.alpn.join(','));
  if (tls.fingerprint) params.set('fp', tls.fingerprint);
  if (tls.skipCertVerify) params.set('allowInsecure', '1');
}

function formatHost(server: string): string {
  return server.includes(':') && !server.startsWith('[') ? `[${server}]` : server;
}

/**
 * Serialize a canonical `ProxyNode` back to a standard proxy share URI.
 */
export function encodeProxyUri(node: ProxyNode): string | null {
  const host = formatHost(node.server);
  const tag = encodeURIComponent(node.name);

  switch (node.protocol) {
    case 'vless': {
      const params = new URLSearchParams();
      params.set('encryption', node.encryption || 'none');
      if (node.flow) params.set('flow', node.flow);
      appendTransportParams(params, node.transport);
      appendTlsParams(params, node.tls);
      return `vless://${encodeURIComponent(node.uuid ?? '')}@${host}:${node.port}?${params.toString()}#${tag}`;
    }
    case 'vmess': {
      const payload: Record<string, unknown> = {
        v: '2',
        ps: node.name,
        add: node.server,
        port: String(node.port),
        id: node.uuid ?? '',
        aid: String(node.alterId ?? 0),
        scy: node.cipher || 'auto',
        net: node.transport?.type === 'http' ? 'h2' : (node.transport?.type ?? 'tcp'),
        type: 'none',
        tls: node.tls?.enabled ? 'tls' : '',
      };
      if (node.transport?.type === 'ws') {
        if (node.transport.path) payload.path = node.transport.path;
        const h = node.transport.headers?.Host ?? node.transport.headers?.host;
        if (h) payload.host = h;
      } else if (node.transport?.type === 'grpc') {
        payload.path = node.transport.serviceName;
      } else if (node.transport?.type === 'http') {
        if (node.transport.host?.length) payload.host = node.transport.host.join(',');
        if (node.transport.path) payload.path = node.transport.path;
      } else if (node.transport?.type === 'httpupgrade') {
        if (node.transport.host) payload.host = node.transport.host;
        if (node.transport.path) payload.path = node.transport.path;
      }
      if (node.tls?.serverName) payload.sni = node.tls.serverName;
      if (node.tls?.alpn?.length) payload.alpn = node.tls.alpn.join(',');
      if (node.tls?.fingerprint) payload.fp = node.tls.fingerprint;
      if (node.tls?.skipCertVerify) payload['skip-cert-verify'] = true;
      return `vmess://${encodeBase64Utf8(JSON.stringify(payload))}`;
    }
    case 'trojan': {
      const params = new URLSearchParams();
      appendTransportParams(params, node.transport);
      appendTlsParams(params, node.tls);
      const q = params.toString();
      return `trojan://${encodeURIComponent(node.password ?? '')}@${host}:${node.port}${q ? `?${q}` : ''}#${tag}`;
    }
    case 'ss': {
      const cipher = node.cipher ?? 'aes-256-gcm';
      const userinfo = cipher.startsWith('2022-')
        ? `${encodeURIComponent(cipher)}:${encodeURIComponent(node.password ?? '')}`
        : encodeBase64Utf8(`${cipher}:${node.password ?? ''}`);
      const params = new URLSearchParams();
      if (node.plugin) {
        const opts = node.pluginOpts
          ? Object.entries(node.pluginOpts)
              .map(([k, v]) => (v === true ? k : `${k}=${String(v)}`))
              .join(';')
          : '';
        params.set('plugin', opts ? `${node.plugin};${opts}` : node.plugin);
      }
      const q = params.toString();
      return `ss://${userinfo}@${host}:${node.port}${q ? `/?${q}` : ''}#${tag}`;
    }
    case 'hysteria2': {
      const params = new URLSearchParams();
      if (node.obfs) {
        params.set('obfs', node.obfs.type);
        if (node.obfs.password) params.set('obfs-password', node.obfs.password);
      }
      if (node.upMbps !== undefined) params.set('upmbps', String(node.upMbps));
      if (node.downMbps !== undefined) params.set('downmbps', String(node.downMbps));
      if (node.ports) params.set('mport', node.ports);
      appendTlsParams(params, node.tls);
      const q = params.toString();
      return `hysteria2://${encodeURIComponent(node.password ?? '')}@${host}:${node.port}${q ? `?${q}` : ''}#${tag}`;
    }
    case 'tuic': {
      const params = new URLSearchParams();
      if (node.congestionControl) params.set('congestion_control', node.congestionControl);
      if (node.udpRelayMode) params.set('udp_relay_mode', node.udpRelayMode);
      appendTlsParams(params, node.tls);
      const auth = `${encodeURIComponent(node.uuid ?? '')}:${encodeURIComponent(node.password ?? '')}`;
      const q = params.toString();
      return `tuic://${auth}@${host}:${node.port}${q ? `?${q}` : ''}#${tag}`;
    }
    case 'wireguard': {
      if (!node.wg) return null;
      const params = new URLSearchParams();
      params.set('publickey', node.wg.publicKey);
      if (node.wg.preSharedKey) params.set('presharedkey', node.wg.preSharedKey);
      const addrs = [node.wg.ip, ...(node.wg.ipv6 ? [node.wg.ipv6] : [])].join(',');
      params.set('address', addrs);
      if (node.wg.reserved) params.set('reserved', node.wg.reserved.join(','));
      if (node.wg.mtu) params.set('mtu', String(node.wg.mtu));
      return `wireguard://${encodeURIComponent(node.wg.privateKey)}@${host}:${node.port}?${params.toString()}#${tag}`;
    }
    case 'socks5': {
      const auth = node.username
        ? `${encodeURIComponent(node.username)}:${encodeURIComponent(node.password ?? '')}@`
        : '';
      return `socks5://${auth}${host}:${node.port}#${tag}`;
    }
    case 'http': {
      const scheme = node.tls?.enabled ? 'https' : 'http';
      const auth = node.username
        ? `${encodeURIComponent(node.username)}:${encodeURIComponent(node.password ?? '')}@`
        : '';
      return `${scheme}://${auth}${host}:${node.port}#${tag}`;
    }
    case 'anytls': {
      const params = new URLSearchParams();
      appendTlsParams(params, node.tls);
      if (node.udp !== undefined) params.set('udp', node.udp ? '1' : '0');
      const q = params.toString();
      return `anytls://${encodeURIComponent(node.password ?? '')}@${host}:${node.port}${q ? `?${q}` : ''}#${tag}`;
    }
  }
}

export { safeDecodeURIComponent };
