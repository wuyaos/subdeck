import type { ProxyNode, TlsConfig, TransportConfig } from '@subdeck/shared';
import { decodeBase64Utf8 } from '../base64';
import {
  type ParsedUrlParts,
  parseTlsFromParams,
  parseTransportFromParams,
  safeDecodeStrict,
  splitStandardUri,
} from './shared';

export function parseVmessUri(line: string, id: string): ProxyNode | null {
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

export function parseVlessNode(parts: ParsedUrlParts, nodeId: string): ProxyNode | null {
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
