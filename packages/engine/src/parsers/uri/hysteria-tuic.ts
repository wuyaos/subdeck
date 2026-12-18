import type { ProxyNode } from '@subdeck/shared';
import {
  getParamCI,
  type ParsedUrlParts,
  parseBandwidthMbps,
  parseTlsFromParams,
  safeDecodeStrict,
} from './shared';

export function parseHysteria2Node(parts: ParsedUrlParts, nodeId: string): ProxyNode | null {
  const password = safeDecodeStrict(parts.userinfo);
  const obfsType = getParamCI(parts.params, 'obfs');
  const obfsPass = getParamCI(parts.params, 'obfs-password');
  const upMbps = parseBandwidthMbps(getParamCI(parts.params, 'upmbps', 'up'));
  const downMbps = parseBandwidthMbps(getParamCI(parts.params, 'downmbps', 'down'));
  const ports = getParamCI(parts.params, 'mport', 'ports') || undefined;
  const rawHop = getParamCI(parts.params, 'hop-interval', 'hopInterval');
  const hopInterval =
    rawHop && /^\d+$/.test(rawHop.trim()) && Number(rawHop.trim()) > 0
      ? Number(rawHop.trim())
      : undefined;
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
    ...(hopInterval !== undefined ? { hopInterval } : {}),
    ...(tls ? { tls } : {}),
  };
}

export function parseTuicNode(parts: ParsedUrlParts, nodeId: string): ProxyNode | null {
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
