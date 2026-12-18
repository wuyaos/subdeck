import type { ProxyNode } from '@subdeck/shared';
import { decodeBase64Bytes, decodeBase64Utf8 } from '../base64';
import {
  type ParsedUrlParts,
  parseBoolParam,
  parseTlsFromParams,
  safeDecodeStrict,
} from './shared';

export function parseWireGuardReserved(raw: string | null): [number, number, number] | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (trimmed.includes(',')) {
    const nums = trimmed.split(',').map((s) => Number(s.trim()));
    if (nums.length === 3 && nums.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      const [a, b, c] = nums;
      if (a !== undefined && b !== undefined && c !== undefined) {
        return [a, b, c];
      }
    }
  }
  const bytes = decodeBase64Bytes(trimmed);
  if (bytes && bytes.length === 3) {
    const [a, b, c] = bytes;
    if (a !== undefined && b !== undefined && c !== undefined) {
      return [a, b, c];
    }
  }
  return undefined;
}

export function parseWireGuardNode(parts: ParsedUrlParts, nodeId: string): ProxyNode | null {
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

export function parseSocksNode(parts: ParsedUrlParts, nodeId: string): ProxyNode | null {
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

export function parseHttpNode(
  parts: ParsedUrlParts,
  nodeId: string,
  scheme: string,
): ProxyNode | null {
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

export function parseAnytlsNode(parts: ParsedUrlParts, nodeId: string): ProxyNode | null {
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
