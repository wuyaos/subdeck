import type {
  CustomRule,
  PlatformFilter,
  PortBinding,
  ProxyGroupSpec,
  SimulateRouteResponse,
  TargetRef,
  TemplateIRv1,
} from '@subdeck/shared';
import ipaddr from 'ipaddr.js';
import {
  expandCustomRuleValuesForPlatform,
  resolvePortCustomRuleTarget,
  ruleAppliesToPlatform,
  ruleAppliesToPort,
} from './custom-rules';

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

interface ParsedQuery {
  raw: string;
  domain?: string;
  ip?: ipaddr.IPv4 | ipaddr.IPv6;
  processName?: string;
  srcIp?: ipaddr.IPv4 | ipaddr.IPv6;
  dstPort?: number;
}

function tryParseIp(raw: string): ipaddr.IPv4 | ipaddr.IPv6 | undefined {
  const clean = raw.trim().replace(/^\[|\]$/g, '');
  if (!ipaddr.isValid(clean)) return undefined;
  try {
    return ipaddr.parse(clean);
  } catch {
    return undefined;
  }
}

function parseQuery(req: RouteSimulationInput): ParsedQuery {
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

function matchCidr(ip: ipaddr.IPv4 | ipaddr.IPv6 | undefined, cidrStr: string): boolean {
  if (!ip) return false;
  try {
    const parsed = ipaddr.parseCIDR(cidrStr.trim());
    if (ip.kind() !== parsed[0].kind()) return false;
    return ip.match(parsed);
  } catch {
    return false;
  }
}

function isPrivateIp(ip: ipaddr.IPv4 | ipaddr.IPv6): boolean {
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

function matchSingleRuleLine(type: string, value: string, q: ParsedQuery): boolean {
  const t = type.trim().toUpperCase();
  const v = value.trim();
  const vLower = v.toLowerCase();

  switch (t) {
    case 'DOMAIN':
      return Boolean(q.domain && q.domain === vLower);
    case 'DOMAIN-SUFFIX':
      return Boolean(q.domain && (q.domain === vLower || q.domain.endsWith(`.${vLower}`)));
    case 'DOMAIN-KEYWORD':
      return Boolean(q.domain && q.domain.includes(vLower));
    case 'DOMAIN-REGEX':
    case 'URL-REGEX':
      if (!q.domain && !q.raw) return false;
      try {
        return new RegExp(v, 'i').test(q.domain ?? q.raw);
      } catch {
        return false;
      }
    case 'IP-CIDR':
    case 'IP-CIDR6':
      return matchCidr(q.ip, v);
    case 'SRC-IP-CIDR':
      return matchCidr(q.srcIp, v);
    case 'DST-PORT':
      return q.dstPort !== undefined && String(q.dstPort) === v;
    case 'PROCESS-NAME': {
      const candidate = q.processName ?? q.raw;
      const base = candidate.split(/[\\/]/).pop() ?? candidate;
      return base.toLowerCase() === vLower;
    }
    case 'PROCESS-PATH': {
      const candidate = q.processName ?? q.raw;
      return candidate.toLowerCase() === vLower;
    }
    case 'PROCESS-PATH-REGEX': {
      const candidate = q.processName ?? q.raw;
      try {
        return new RegExp(v, 'i').test(candidate);
      } catch {
        return false;
      }
    }
    case 'GEOIP':
      if (vLower === 'lan' || vLower === 'private') {
        return Boolean(q.ip && isPrivateIp(q.ip));
      }
      return false;
    default:
      return false;
  }
}

function matchRuleSetText(
  content: string,
  behavior: 'classical' | 'domain' | 'ipcidr',
  q: ParsedQuery,
): string | null {
  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('payload:')) continue;
    const cleaned = trimmed
      .replace(/^-\s*/, '')
      .replace(/^['"]|['"]$/g, '')
      .trim();
    if (!cleaned) continue;

    if (behavior === 'domain') {
      if (!q.domain) continue;
      if (cleaned.startsWith('+.')) {
        const suffix = cleaned.slice(2).toLowerCase();
        if (q.domain === suffix || q.domain.endsWith(`.${suffix}`)) return cleaned;
      } else if (cleaned.startsWith('.')) {
        const suffix = cleaned.slice(1).toLowerCase();
        if (q.domain.endsWith(`.${suffix}`)) return cleaned;
      } else if (q.domain === cleaned.toLowerCase()) {
        return cleaned;
      }
      continue;
    }

    if (behavior === 'ipcidr') {
      if (matchCidr(q.ip, cleaned)) return cleaned;
      continue;
    }

    // classical
    const parts = cleaned.split(',').map((p) => p.trim());
    if (parts.length >= 2 && matchSingleRuleLine(parts[0]!, parts[1]!, q)) {
      return cleaned;
    }
  }
  return null;
}

function resolveTargetMeta(
  target: TargetRef,
  groups: readonly ProxyGroupSpec[],
): { targetKind: 'builtin' | 'group'; targetId: string; targetName: string } {
  if (target.kind === 'builtin') {
    return { targetKind: 'builtin', targetId: target.target, targetName: target.target };
  }
  const g = groups.find((x) => x.id === target.groupId);
  return {
    targetKind: 'group',
    targetId: target.groupId,
    targetName: g?.name ?? target.groupId,
  };
}

function matchCustomRuleList(
  rules: readonly CustomRule[],
  position: 'top' | 'before-final',
  portId: string,
  platform: PlatformFilter,
  q: ParsedQuery,
): { rule: CustomRule; matchedValue: string } | null {
  for (const rule of rules) {
    if (!rule.enabled || rule.position !== position) continue;
    if (!ruleAppliesToPort(rule, portId)) continue;
    if (!ruleAppliesToPlatform(rule, platform)) continue;
    for (const val of expandCustomRuleValuesForPlatform(rule, platform)) {
      if (matchSingleRuleLine(rule.type, val, q)) {
        return { rule, matchedValue: val };
      }
    }
  }
  return null;
}

/**
 * Pure-function route simulator supporting main port (`main`) and secondary `PortBinding` ports,
 * custom rules, cached text rule-sets, and IPv4/IPv6 CIDR matching via `ipaddr.js`.
 */
export function simulateRoute(req: RouteSimulationInput): SimulateRouteResponse {
  const portId = req.portId?.trim() || 'main';
  const platform: PlatformFilter = req.platform ?? 'all';
  const q = parseQuery(req);
  const { ir } = req;
  const contents = req.ruleSetContents ?? {};
  const notes: string[] = [];

  const buildResult = (
    matchSource: SimulateRouteResponse['matchSource'],
    target: TargetRef,
    matchedLine: string,
    extra: Partial<SimulateRouteResponse> = {},
  ): SimulateRouteResponse => ({
    matched: true,
    portId,
    platform,
    matchSource,
    matchedLine,
    ...resolveTargetMeta(target, ir.groups),
    notes,
    ...extra,
  });

  // Secondary port simulation
  if (portId !== 'main') {
    const binding: PortBinding | undefined = (ir.portBindings ?? []).find(
      (b) => b.enabled && (b.id === portId || String(b.port) === portId),
    );
    if (!binding) {
      notes.push(`Port binding "${portId}" not found or disabled; falling back to main port.`);
    } else if (binding.routingMode === 'direct-proxy') {
      return buildResult(
        'port-direct-proxy',
        binding.target,
        `LISTENER:${binding.port} (${binding.name}) -> direct-proxy`,
      );
    } else {
      // 1. LAN bypass
      if (binding.bypassLanAndCn) {
        if (q.ip && isPrivateIp(q.ip)) {
          return buildResult(
            'port-bypass',
            { kind: 'builtin', target: 'DIRECT' },
            'GEOIP,LAN,DIRECT',
          );
        }
        const lanRs = ir.ruleSets.find((rs) => rs.id === 'acl-lan' || rs.catalogId === 'acl-lan');
        if (lanRs && contents[lanRs.id]) {
          const hit = matchRuleSetText(
            contents[lanRs.id]!,
            lanRs.sources.mihomo?.behavior ?? 'classical',
            q,
          );
          if (hit) {
            return buildResult(
              'port-bypass',
              { kind: 'builtin', target: 'DIRECT' },
              `RULE-SET,${lanRs.id}: ${hit}`,
              {
                ruleSetId: lanRs.id,
                ruleSetName: lanRs.name,
              },
            );
          }
        }
      }

      // 2. Top custom rules scoped to this port
      const topHit = matchCustomRuleList(ir.customRules, 'top', binding.id, platform, q);
      if (topHit) {
        const target = resolvePortCustomRuleTarget(topHit.rule, binding, ir.groups);
        return buildResult('custom-rule', target, `${topHit.rule.type},${topHit.matchedValue}`, {
          ruleId: topHit.rule.id,
        });
      }

      // 3. Port ruleMappings
      for (const mapping of binding.ruleMappings ?? []) {
        for (const rsId of mapping.ruleSetIds) {
          const rs = ir.ruleSets.find((r) => r.id === rsId || r.catalogId === rsId);
          if (!rs) continue;
          const text =
            contents[rs.id] ??
            (rs.sources.inlineRules ? rs.sources.inlineRules.join('\n') : undefined);
          if (!text) continue;
          const hit = matchRuleSetText(text, rs.sources.mihomo?.behavior ?? 'classical', q);
          if (hit) {
            return buildResult('ruleset', mapping.target, `RULE-SET,${rs.id}: ${hit}`, {
              ruleSetId: rs.id,
              ruleSetName: rs.name,
            });
          }
        }
      }

      // 4. CN bypass
      if (binding.bypassLanAndCn) {
        for (const cnId of ['acl-china-domain', 'acl-china-ip']) {
          const rs = ir.ruleSets.find((r) => r.id === cnId || r.catalogId === cnId);
          if (rs && contents[rs.id]) {
            const hit = matchRuleSetText(
              contents[rs.id]!,
              rs.sources.mihomo?.behavior ?? 'classical',
              q,
            );
            if (hit) {
              return buildResult(
                'port-bypass',
                { kind: 'builtin', target: 'DIRECT' },
                `RULE-SET,${rs.id}: ${hit}`,
                {
                  ruleSetId: rs.id,
                  ruleSetName: rs.name,
                },
              );
            }
          }
        }
      }

      // 5. Before-final custom rules scoped to this port
      const bfHit = matchCustomRuleList(ir.customRules, 'before-final', binding.id, platform, q);
      if (bfHit) {
        const target = resolvePortCustomRuleTarget(bfHit.rule, binding, ir.groups);
        return buildResult('custom-rule', target, `${bfHit.rule.type},${bfHit.matchedValue}`, {
          ruleId: bfHit.rule.id,
        });
      }

      // 6. Port fallback
      return buildResult('final', binding.target, `MATCH (port ${binding.port})`);
    }
  }

  // Main port simulation
  const topHit = matchCustomRuleList(ir.customRules, 'top', 'main', platform, q);
  if (topHit) {
    return buildResult(
      'custom-rule',
      topHit.rule.target,
      `${topHit.rule.type},${topHit.matchedValue}`,
      { ruleId: topHit.rule.id },
    );
  }

  for (const rs of ir.ruleSets) {
    if (!rs.enabled) continue;
    if (rs.catalogId === 'builtin-final' || rs.id === 'builtin-final') continue;
    if (
      rs.sources.builtinGeo?.kind === 'geoip' &&
      rs.sources.builtinGeo.code.toUpperCase() === 'LAN'
    ) {
      if (q.ip && isPrivateIp(q.ip)) {
        return buildResult('ruleset', rs.target, 'GEOIP,LAN', {
          ruleSetId: rs.id,
          ruleSetName: rs.name,
        });
      }
      continue;
    }
    const text =
      contents[rs.id] ?? (rs.sources.inlineRules ? rs.sources.inlineRules.join('\n') : undefined);
    if (!text) continue;
    const hit = matchRuleSetText(text, rs.sources.mihomo?.behavior ?? 'classical', q);
    if (hit) {
      return buildResult('ruleset', rs.target, `RULE-SET,${rs.id}: ${hit}`, {
        ruleSetId: rs.id,
        ruleSetName: rs.name,
      });
    }
  }

  const bfHit = matchCustomRuleList(ir.customRules, 'before-final', 'main', platform, q);
  if (bfHit) {
    return buildResult(
      'custom-rule',
      bfHit.rule.target,
      `${bfHit.rule.type},${bfHit.matchedValue}`,
      { ruleId: bfHit.rule.id },
    );
  }

  return buildResult('final', ir.finalTarget, 'MATCH (Final)');
}
