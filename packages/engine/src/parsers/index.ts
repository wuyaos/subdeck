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
