import type { ProxyNode } from '@subdeck/shared';
import { decodeBase64Utf8 } from '../base64';
import {
  type ParsedUrlParts,
  parseHostPort,
  parseTlsFromParams,
  parseTransportFromParams,
  safeDecodeStrict,
} from './shared';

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

export function parseSsUri(line: string, id: string): ProxyNode | null {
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

export function parseTrojanNode(parts: ParsedUrlParts, nodeId: string): ProxyNode | null {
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
