import type { ProxyNode, RawFormat } from '@subdeck/shared';
import { decodeBase64Utf8 } from './base64';
import { parseClashYamlProxies } from './clash-yaml';
import { parseSingboxJsonOutbounds } from './singbox-json';
import { parseProxyUri } from './uri';

export { decodeBase64Utf8, encodeBase64Utf8 } from './base64';
export { detectTargetFromUserAgent, normalizeTargetAlias } from './detect';
export { encodeProxyUri, parseProxyUri } from './uri';
export {
  parseSubscriptionName,
  parseUpdateIntervalHeader,
  parseUserinfoHeader,
} from './userinfo';

export interface ParsedSubscription {
  format: RawFormat;
  nodes: ProxyNode[];
  warnings: string[];
}

export interface ParseSourceMeta {
  sourceId: string;
  sourceName: string;
  prefixTag?: string | null;
  isManual?: boolean;
}

function attachMeta(nodes: ProxyNode[], sourceMeta?: ParseSourceMeta): ProxyNode[] {
  if (!sourceMeta) return nodes;
  return nodes.map((node) => ({
    ...node,
    meta: {
      ...node.meta,
      sourceId: sourceMeta.sourceId,
      sourceName: sourceMeta.sourceName,
      ...(sourceMeta.prefixTag ? { prefixTag: sourceMeta.prefixTag } : {}),
      isManual: Boolean(sourceMeta.isManual),
    },
  }));
}

function parseUriLines(text: string, idPrefix: string): { nodes: ProxyNode[]; warnings: string[] } {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#') && !l.startsWith('//'));

  const nodes: ProxyNode[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === undefined) continue;
    const parsed = parseProxyUri(line, `${idPrefix}:${i}`);
    if (parsed) {
      nodes.push(parsed);
    } else {
      warnings.push(`Skipped unrecognized or malformed URI at line ${i + 1}`);
    }
  }

  return { nodes, warnings };
}

function isValidIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return false;
    const n = Number(part);
    if (n < 0 || n > 255) return false;
  }
  return true;
}

function isValidIpv6Bracketed(host: string): boolean {
  if (!host || !/^[0-9a-fA-F:]+$/.test(host) || !host.includes(':')) return false;
  if (!/[0-9a-fA-F]/.test(host)) return false;
  const doubleColonCount = (host.match(/::/g) ?? []).length;
  if (doubleColonCount > 1 || host.includes(':::')) return false;
  const groups = host.split(':').filter((g) => g.length > 0);
  if (doubleColonCount === 0 && groups.length !== 8) return false;
  if (doubleColonCount === 1 && groups.length > 7) return false;
  return groups.every((g) => /^[0-9a-fA-F]{1,4}$/.test(g));
}

function parsePlainProxyLine(rawLine: string, nodeId: string): ProxyNode | null {
  const line = rawLine.trim();
  if (!line || line.startsWith('#') || line.startsWith('//') || line.includes('://')) return null;

  let server: string;
  let rest: string;
  if (line.startsWith('[')) {
    const closeIdx = line.indexOf(']');
    if (closeIdx <= 1 || line[closeIdx + 1] !== ':') return null;
    server = line.slice(1, closeIdx);
    if (!isValidIpv6Bracketed(server)) return null;
    rest = line.slice(closeIdx + 2);
  } else {
    const firstColon = line.indexOf(':');
    if (firstColon <= 0) return null;
    server = line.slice(0, firstColon);
    if (!isValidIpv4(server)) return null;
    rest = line.slice(firstColon + 1);
  }

  let portStr: string;
  let username: string | undefined;
  let password: string | undefined;

  const restFirstColon = rest.indexOf(':');
  if (restFirstColon < 0) {
    portStr = rest;
  } else {
    portStr = rest.slice(0, restFirstColon);
    const credPart = rest.slice(restFirstColon + 1);
    const credColon = credPart.indexOf(':');
    if (credColon < 0) return null;
    username = credPart.slice(0, credColon);
    password = credPart.slice(credColon + 1);
    if (!username || !password) return null;
  }

  if (!/^\d{1,5}$/.test(portStr)) return null;
  const port = Number(portStr);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;

  return {
    id: nodeId,
    name: `${server}:${port}`,
    protocol: 'http',
    server,
    port,
    ...(username ? { username } : {}),
    ...(password ? { password } : {}),
  };
}

function parsePlainProxyLines(
  text: string,
  idPrefix: string,
): { nodes: ProxyNode[]; warnings: string[] } | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#') && !l.startsWith('//'));

  if (lines.length === 0) return null;

  const nodes: ProxyNode[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === undefined) continue;
    const parsed = parsePlainProxyLine(line, `${idPrefix}:${i}`);
    if (parsed) {
      nodes.push(parsed);
    } else {
      warnings.push(`Skipped unrecognized plain proxy line at line ${i + 1}`);
    }
  }

  // Avoid misclassifying arbitrary text containing a stray IP:PORT line.
  if (nodes.length === 0 || nodes.length < Math.ceil(lines.length / 2)) return null;
  return { nodes, warnings };
}

/**
 * Parse a raw subscription payload (Clash YAML, Sing-box JSON, Base64 URI list, or raw URI list)
 * into canonical `ProxyNode[]`.
 */
export function parseSubscription(input: string, sourceMeta?: ParseSourceMeta): ParsedSubscription {
  const trimmed = input.trim();
  const idPrefix = sourceMeta?.sourceId ?? 'sub';

  if (!trimmed) {
    return { format: 'uri-list', nodes: [], warnings: ['Empty subscription payload'] };
  }

  // 1. Sing-box JSON
  if (trimmed.startsWith('{')) {
    const sb = parseSingboxJsonOutbounds(trimmed, idPrefix);
    if (sb) {
      return {
        format: 'singbox-json',
        nodes: attachMeta(sb.nodes, sourceMeta),
        warnings: sb.warnings,
      };
    }
  }

  // 2. Clash YAML
  if (/(?:^|\n)\s*proxies\s*:/m.test(trimmed)) {
    const clash = parseClashYamlProxies(trimmed, idPrefix);
    if (clash) {
      return {
        format: 'clash-yaml',
        nodes: attachMeta(clash.nodes, sourceMeta),
        warnings: clash.warnings,
      };
    }
  }

  // 3. Raw URI list
  if (/:\/\//.test(trimmed)) {
    const uriRes = parseUriLines(trimmed, idPrefix);
    return {
      format: 'uri-list',
      nodes: attachMeta(uriRes.nodes, sourceMeta),
      warnings: uriRes.warnings,
    };
  }

  // 4. Base64-encoded payload (URI list, Clash YAML, or Sing-box JSON)
  const decoded = decodeBase64Utf8(trimmed);
  if (decoded) {
    const decTrimmed = decoded.trim();
    if (decTrimmed.startsWith('{')) {
      const sb = parseSingboxJsonOutbounds(decTrimmed, idPrefix);
      if (sb) {
        return {
          format: 'singbox-json',
          nodes: attachMeta(sb.nodes, sourceMeta),
          warnings: sb.warnings,
        };
      }
    }
    if (/(?:^|\n)\s*proxies\s*:/m.test(decTrimmed)) {
      const clash = parseClashYamlProxies(decTrimmed, idPrefix);
      if (clash) {
        return {
          format: 'clash-yaml',
          nodes: attachMeta(clash.nodes, sourceMeta),
          warnings: clash.warnings,
        };
      }
    }
    if (/:\/\//.test(decTrimmed)) {
      const uriRes = parseUriLines(decTrimmed, idPrefix);
      return {
        format: 'base64-uri',
        nodes: attachMeta(uriRes.nodes, sourceMeta),
        warnings: uriRes.warnings,
      };
    }
    const decPlain = parsePlainProxyLines(decTrimmed, idPrefix);
    if (decPlain) {
      return {
        format: 'base64-uri',
        nodes: attachMeta(decPlain.nodes, sourceMeta),
        warnings: decPlain.warnings,
      };
    }
  }

  // 5. Plain-text static proxy list (IP:PORT or IP:PORT:USER:PASS, IPv4 / [IPv6])
  const plainRes = parsePlainProxyLines(trimmed, idPrefix);
  if (plainRes) {
    return {
      format: 'uri-list',
      nodes: attachMeta(plainRes.nodes, sourceMeta),
      warnings: plainRes.warnings,
    };
  }

  // Fallback Clash YAML attempt (e.g. if comments preceded `proxies:`)
  const clashFallback = parseClashYamlProxies(trimmed, idPrefix);
  if (clashFallback) {
    return {
      format: 'clash-yaml',
      nodes: attachMeta(clashFallback.nodes, sourceMeta),
      warnings: clashFallback.warnings,
    };
  }

  return {
    format: 'uri-list',
    nodes: [],
    warnings: ['Unable to detect valid subscription format'],
  };
}
