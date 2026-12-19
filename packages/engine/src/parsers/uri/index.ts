import type { ProxyNode, TlsConfig, TransportConfig } from '@subdeck/shared';
import { encodeBase64Utf8 } from '../base64';
import { parseHysteria2Node, parseTuicNode } from './hysteria-tuic';
import { splitStandardUri } from './shared';
import { parseSsUri, parseTrojanNode } from './trojan-ss';
import { parseVlessNode, parseVmessUri } from './vmess-vless';
import {
  parseAnytlsNode,
  parseHttpNode,
  parseSocksNode,
  parseWireGuardNode,
} from './wireguard-socks';

export { safeDecodeURIComponent } from './shared';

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
    return parseVlessNode(parts, nodeId);
  }

  if (scheme === 'trojan') {
    return parseTrojanNode(parts, nodeId);
  }

  if (scheme === 'hysteria2' || scheme === 'hy2') {
    return parseHysteria2Node(parts, nodeId);
  }

  if (scheme === 'tuic') {
    return parseTuicNode(parts, nodeId);
  }

  if (scheme === 'wireguard' || scheme === 'wg') {
    return parseWireGuardNode(parts, nodeId);
  }

  if (scheme === 'socks5' || scheme === 'socks' || scheme === 'socks5h') {
    return parseSocksNode(parts, nodeId);
  }

  if (scheme === 'http' || scheme === 'https') {
    return parseHttpNode(parts, nodeId, scheme);
  }

  if (scheme === 'anytls') {
    return parseAnytlsNode(parts, nodeId);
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
  if (tls.certFingerprint) params.set('pinSHA256', tls.certFingerprint);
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
      if (node.hopInterval !== undefined) params.set('hop-interval', String(node.hopInterval));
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
