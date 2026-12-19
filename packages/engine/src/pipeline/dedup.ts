import type { ProxyNode } from '@subdeck/shared';

function buildTransportIdentity(transport: ProxyNode['transport']): string {
  if (!transport) return 'tcp';
  switch (transport.type) {
    case 'tcp':
      return 'tcp';
    case 'ws':
      return `ws:${transport.path ?? ''}|${transport.headers?.Host ?? transport.headers?.host ?? ''}`;
    case 'grpc':
      return `grpc:${transport.serviceName}`;
    case 'http':
      return `http:${(transport.host ?? []).join(',')}|${transport.path ?? ''}`;
    case 'httpupgrade':
      return `httpupgrade:${transport.host ?? ''}|${transport.path ?? ''}`;
    case 'xhttp':
      return `xhttp:${transport.host ?? ''}|${transport.path ?? ''}|${transport.mode ?? ''}`;
  }
}

function buildDedupKey(
  node: ProxyNode,
  strategy: 'server_port_type' | 'server_port_type_creds' | 'name',
): string {
  if (strategy === 'name') {
    return node.name.trim();
  }
  const base = `${node.server.trim().toLowerCase()}:${node.port}:${node.protocol}`;
  if (strategy === 'server_port_type') {
    return base;
  }
  const cred =
    node.uuid ??
    (node.username || node.password
      ? `${node.username ?? ''}:${node.password ?? ''}`
      : undefined) ??
    node.wg?.publicKey ??
    '';
  const transportId = buildTransportIdentity(node.transport);
  const sni = node.tls?.serverName?.trim().toLowerCase() ?? '';
  const reality = node.tls?.reality
    ? `${node.tls.reality.publicKey}:${node.tls.reality.shortId ?? ''}`
    : '';
  const obfs = `${node.obfs?.type ?? ''}:${node.obfs?.password ?? ''}`;
  const ports = node.ports ?? '';
  const plugin = node.plugin ?? '';
  return [base, transportId, cred, sni, reality, obfs, ports, plugin].join('\0');
}

export function fnv1aHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

/**
 * Deterministic 16-char hex fingerprint of a node's transport + credential identity.
 * Pure synchronous JS (safe across Node, CF Workers, browser, and Mihomo JS sandbox).
 */
export function computeNodeHealthKey(node: ProxyNode): string {
  return fnv1aHex(buildDedupKey(node, 'server_port_type_creds'));
}

export interface UpstreamExtractedQuality {
  ispType?: 'residential' | 'hosting';
  isNativeIp?: boolean;
  fraudScore?: number;
  checks: Record<string, { ok: boolean; badge: string }>;
}

/**
 * Reverse-extract unlock & IP-purity tags already stamped on node names by upstream
 * tools like `subs-check-pro` (e.g. `GPT⁺`, `Claude`, `GM`, `NF`, `D+`, `YT`, `TK`, `家宽`, `原生`, `风险 12%`).
 */
export function extractUpstreamQualityTags(rawName: string): UpstreamExtractedQuality {
  const checks: Record<string, { ok: boolean; badge: string }> = {};
  if (/(?:GPT\+|GPT⁺|ChatGPT)(?!\s*[✗✘×✕!！?？])/i.test(rawName)) {
    checks.openai = { ok: true, badge: 'GPT⁺' };
  } else if (/\bGPT\b(?!\s*[✗✘×✕!！?？])/i.test(rawName)) {
    checks.openai = { ok: true, badge: 'GPT' };
  }
  if (/\bClaude\b(?!\s*[✗✘×✕!！?？])/i.test(rawName)) checks.claude = { ok: true, badge: 'Claude' };
  if (/\b(?:GM|Gemini)\b(?!\s*[✗✘×✕!！?？])/i.test(rawName))
    checks.gemini = { ok: true, badge: 'GM' };
  if (/\b(?:CP|Copilot)\b(?!\s*[✗✘×✕!！?？])/i.test(rawName))
    checks.copilot = { ok: true, badge: 'CP' };
  if (/(?:\bNF\b|Netflix)(?!\s*[✗✘×✕!！?？])/i.test(rawName))
    checks.netflix = { ok: true, badge: 'NF' };
  if (/(?:D\+|Disney)(?!\s*[✗✘×✕!！?？])/i.test(rawName)) checks.disney = { ok: true, badge: 'D+' };
  if (/(?:\bYT\b|YouTube)(?!\s*[✗✘×✕!！?？])/i.test(rawName))
    checks.youtube = { ok: true, badge: 'YT' };
  if (/(?:\bTK\b|TikTok)(?!\s*[✗✘×✕!！?？])/i.test(rawName))
    checks.tiktok = { ok: true, badge: 'TK' };
  if (/(?:\bBili\b|哔哩)(?!\s*[✗✘×✕!！?？])/i.test(rawName))
    checks.bilibili_hmt = { ok: true, badge: 'Bili' };

  const ispType = /家宽|住宅|ISP|Resi/i.test(rawName) ? 'residential' : undefined;
  const isNativeIp = /原生/.test(rawName) ? true : undefined;
  const fraudMatch = rawName.match(/(?:风险|fraud|risk)\s*[:：]?\s*(\d{1,3})%/i);
  const fraudScore = fraudMatch ? Math.min(100, Number(fraudMatch[1])) : undefined;

  return {
    ...(ispType ? { ispType } : {}),
    ...(isNativeIp !== undefined ? { isNativeIp } : {}),
    ...(fraudScore !== undefined ? { fraudScore } : {}),
    checks,
  };
}

export function deduplicateNodes(
  nodes: readonly ProxyNode[],
  options: {
    enabled: boolean;
    strategy: 'server_port_type' | 'server_port_type_creds' | 'name';
    keep: 'first' | 'last';
  },
): { nodes: ProxyNode[]; dedupedCount: number } {
  if (!options.enabled || nodes.length <= 1) {
    return { nodes: [...nodes], dedupedCount: 0 };
  }

  const seen = new Map<string, number>();
  const result: ProxyNode[] = [];

  for (const node of nodes) {
    const key = buildDedupKey(node, options.strategy);
    const existingIdx = seen.get(key);
    if (existingIdx === undefined) {
      seen.set(key, result.length);
      result.push(node);
    } else if (options.keep === 'last') {
      result[existingIdx] = node;
    }
  }

  return {
    nodes: result,
    dedupedCount: nodes.length - result.length,
  };
}
