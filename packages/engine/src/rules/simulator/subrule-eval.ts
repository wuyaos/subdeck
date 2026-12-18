import type { CustomRule, PlatformFilter, ProxyGroupSpec, TargetRef } from '@subdeck/shared';
import {
  expandCustomRuleValuesForPlatform,
  ruleAppliesToPlatform,
  ruleAppliesToPort,
} from '../custom-rules';
import { isPrivateIp, matchCidr, type ParsedQuery } from './matchers';

export function matchSingleRuleLine(type: string, value: string, q: ParsedQuery): boolean {
  const t = type.trim().toUpperCase();
  const v = value.trim();
  const vLower = v.toLowerCase();

  switch (t) {
    case 'DOMAIN':
      return Boolean(q.domain && q.domain === vLower);
    case 'DOMAIN-SUFFIX':
      return Boolean(q.domain && (q.domain === vLower || q.domain.endsWith(`.${vLower}`)));
    case 'DOMAIN-KEYWORD':
      return Boolean(q.domain?.includes(vLower));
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

export function matchRuleSetText(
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
    const [ruleType, ruleValue] = cleaned.split(',').map((p) => p.trim());
    if (ruleType && ruleValue && matchSingleRuleLine(ruleType, ruleValue, q)) {
      return cleaned;
    }
  }
  return null;
}

export function resolveTargetMeta(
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

export function matchCustomRuleList(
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
