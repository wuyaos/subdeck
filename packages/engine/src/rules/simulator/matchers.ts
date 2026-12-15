import type { PlatformFilter, TemplateIRv1 } from '@subdeck/shared';
import ipaddr from 'ipaddr.js';

export interface RouteSimulationInput {
  ir: TemplateIRv1;
  input: string;
  portId?: string;
  platform?: PlatformFilter;
  processName?: string;
  srcIp?: string;
  dstPort?: number;
  /** Optional map of ruleSetId -> raw text content (Clash classical/domain/ipcidr list) */
  ruleSetContents?: Record<string, string>;
}

export interface ParsedQuery {
  raw: string;
  domain?: string;
  ip?: ipaddr.IPv4 | ipaddr.IPv6;
  processName?: string;
  srcIp?: ipaddr.IPv4 | ipaddr.IPv6;
  dstPort?: number;
}

export function tryParseIp(raw: string): ipaddr.IPv4 | ipaddr.IPv6 | undefined {
  const clean = raw.trim().replace(/^\[|\]$/g, '');
  if (!ipaddr.isValid(clean)) return undefined;
  try {
    return ipaddr.parse(clean);
  } catch {
    return undefined;
  }
}

export function parseQuery(req: RouteSimulationInput): ParsedQuery {
  let raw = req.input.trim();
  let dstPort = req.dstPort;
  let processName = req.processName?.trim() || undefined;

  // Allow URL input like https://open.bigmodel.cn:443/api
  if (/^https?:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      raw = u.hostname;
      if (!dstPort && u.port) dstPort = Number(u.port);
    } catch {
      // Keep raw
    }
  }

  // Detect process-like input if no explicit processName provided
  if (!processName && (/(\.exe|\.dll)$/i.test(raw) || raw.includes('\\') || raw.includes('/'))) {
    processName = raw;
  }

  const ip = tryParseIp(raw);
  const srcIp = req.srcIp ? tryParseIp(req.srcIp) : undefined;
  const domain = !ip && !processName ? raw.toLowerCase().replace(/\.$/, '') : undefined;

  return { raw, domain, ip, processName, srcIp, dstPort };
}

export function matchCidr(ip: ipaddr.IPv4 | ipaddr.IPv6 | undefined, cidrStr: string): boolean {
  if (!ip) return false;
  try {
    const parsed = ipaddr.parseCIDR(cidrStr.trim());
    if (ip.kind() !== parsed[0].kind()) return false;
    return ip.match(parsed);
  } catch {
    return false;
  }
}

export function isPrivateIp(ip: ipaddr.IPv4 | ipaddr.IPv6): boolean {
  return ip.range() !== 'unicast';
}

/**
 * SSRF guard for remote rule-set fetching: allow only public http(s) URLs,
 * rejecting localhost, .local/.internal domains, and any non-unicast IPv4/IPv6 addresses.
 */
export function isSafePublicHttpUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return false;
  }
  const hostname = parsed.hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (!hostname) return false;
  if (
    hostname === 'localhost' ||
    hostname === '0.0.0.0' ||
    hostname === '::1' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    return false;
  }
  if (ipaddr.isValid(hostname)) {
    try {
      const addr = ipaddr.parse(hostname);
      if (addr.kind() === 'ipv6' && (addr as ipaddr.IPv6).isIPv4MappedAddress()) {
        if ((addr as ipaddr.IPv6).toIPv4Address().range() !== 'unicast') return false;
      }
      if (addr.range() !== 'unicast') return false;
    } catch {
      return false;
    }
  }
  return true;
}
