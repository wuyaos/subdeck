import type { CustomRule, RuleOrderEntry, RuleSetBinding, TargetRef } from '@subdeck/shared';

/**
 * Shared leading LAN / private-network rule-set IDs placed ahead of QUIC blocking
 * across Mihomo, Sing-box, Shadowrocket .conf, rules-flat, ClientView, and route simulation.
 */
export const LEADING_LAN_RULESET_CANDIDATES: readonly string[] = [
  'acl-lan',
  'mcx-private',
  'mcx-private-ip',
  'dw-private',
  'dw-privateip',
  'skk-lan-domain',
  'skk-lan-ip',
];

export const LEADING_LAN_RULESET_IDS: ReadonlySet<string> = new Set(LEADING_LAN_RULESET_CANDIDATES);

export interface ParsedExcludedRule {
  type: 'DOMAIN' | 'DOMAIN-SUFFIX' | 'DOMAIN-KEYWORD' | 'DOMAIN-REGEX' | 'IP-CIDR' | 'IP-CIDR6';
  value: string;
  needsNoResolve: boolean;
}

const EXPLICIT_TYPES = new Set<ParsedExcludedRule['type']>([
  'DOMAIN',
  'DOMAIN-SUFFIX',
  'DOMAIN-KEYWORD',
  'DOMAIN-REGEX',
  'IP-CIDR',
  'IP-CIDR6',
]);

const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const IPV4_CIDR_RE = /^\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2}$/;

/**
 * Parse a `RuleSetBinding.excludedItems` entry.
 * Accepts either explicit Clash syntax (`DOMAIN-SUFFIX,example.com`, `IP-CIDR,1.2.3.0/24`)
 * or a bare domain/IP/CIDR string.
 */
export function parseExcludedItem(raw: string): ParsedExcludedRule | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const commaIdx = trimmed.indexOf(',');
  if (commaIdx > 0) {
    const maybeType = trimmed.slice(0, commaIdx).trim().toUpperCase();
    const rest = trimmed.slice(commaIdx + 1).trim();
    const val = rest.split(',')[0]?.trim() ?? '';
    if (val && EXPLICIT_TYPES.has(maybeType as ParsedExcludedRule['type'])) {
      const type = maybeType as ParsedExcludedRule['type'];
      return {
        type,
        value: val,
        needsNoResolve: type === 'IP-CIDR' || type === 'IP-CIDR6',
      };
    }
  }

  if (IPV4_CIDR_RE.test(trimmed)) {
    return { type: 'IP-CIDR', value: trimmed, needsNoResolve: true };
  }
  if (IPV4_RE.test(trimmed)) {
    return { type: 'IP-CIDR', value: `${trimmed}/32`, needsNoResolve: true };
  }
  if (trimmed.includes(':')) {
    const value = trimmed.includes('/') ? trimmed : `${trimmed}/128`;
    return { type: 'IP-CIDR6', value, needsNoResolve: true };
  }

  const normalizedDomain = trimmed.replace(/^\*?\./, '');
  if (!normalizedDomain) return null;
  return {
    type: 'DOMAIN-SUFFIX',
    value: normalizedDomain,
    needsNoResolve: false,
  };
}

/**
 * Resolve the bypass target for `RuleSetBinding.excludedItems`:
 * - Uses explicit `rs.excludeTarget` when set.
 * - Otherwise if the ruleset routes to `DIRECT`, bypass falls back to `finalTarget`.
 * - Otherwise (proxy group or REJECT*), bypass routes to `DIRECT`.
 */
export function resolveExcludeBypassTarget(
  rs: Pick<RuleSetBinding, 'target' | 'excludeTarget'>,
  finalTarget: TargetRef,
): TargetRef {
  if (rs.excludeTarget) return rs.excludeTarget;
  if (rs.target.kind === 'builtin' && rs.target.target === 'DIRECT') {
    return finalTarget;
  }
  return { kind: 'builtin', target: 'DIRECT' };
}

export type EffectiveRuleEntry =
  | { kind: 'custom'; rule: CustomRule }
  | { kind: 'ruleset'; ruleSet: RuleSetBinding }
  | { kind: 'overseas-doh' };

/**
 * Resolve the unified evaluation order shared by Mihomo, Sing-box, Shadowrocket `.conf`,
 * `rules-flat`, and `simulateRoute`.
 * - When `ruleOrder` is absent or empty, emits the exact V2 legacy sequence so existing
 *   templates compile byte-for-byte identically.
 * - When `ruleOrder` is present, emits entries in exact `ruleOrder` order and appends any
 *   unlisted items cleanly in their legacy buckets.
 */
export function resolveEffectiveRulePipeline(ir: {
  ruleSets: readonly RuleSetBinding[];
  customRules: readonly CustomRule[];
  ruleOrder?: readonly RuleOrderEntry[];
}): EffectiveRuleEntry[] {
  const { ruleSets, customRules, ruleOrder } = ir;

  if (!ruleOrder || ruleOrder.length === 0) {
    const entries: EffectiveRuleEntry[] = [];
    for (const rule of customRules) {
      if (rule.position === 'top') entries.push({ kind: 'custom', rule });
    }
    for (const rs of ruleSets) {
      if (rs.category === 'adblock') entries.push({ kind: 'ruleset', ruleSet: rs });
    }
    entries.push({ kind: 'overseas-doh' });
    for (const rs of ruleSets) {
      if (rs.category !== 'adblock') entries.push({ kind: 'ruleset', ruleSet: rs });
    }
    for (const rule of customRules) {
      if (rule.position === 'before-final') entries.push({ kind: 'custom', rule });
    }
    return entries;
  }

  const ruleSetById = new Map(ruleSets.map((rs) => [rs.id, rs]));
  const customById = new Map(customRules.map((r) => [r.id, r]));
  const seenRuleSets = new Set<string>();
  const seenCustoms = new Set<string>();
  const ordered: EffectiveRuleEntry[] = [];

  for (const item of ruleOrder) {
    if (item.kind === 'ruleset') {
      if (seenRuleSets.has(item.id)) continue;
      const rs = ruleSetById.get(item.id);
      if (!rs) continue;
      seenRuleSets.add(item.id);
      ordered.push({ kind: 'ruleset', ruleSet: rs });
    } else {
      if (seenCustoms.has(item.id)) continue;
      const rule = customById.get(item.id);
      if (!rule) continue;
      seenCustoms.add(item.id);
      ordered.push({ kind: 'custom', rule });
    }
  }

  // Append any unlisted items deterministically (preserving original order for unlisted top rules)
  const unlistedTop: EffectiveRuleEntry[] = [];
  for (const rule of customRules) {
    if (!seenCustoms.has(rule.id) && rule.position === 'top') {
      unlistedTop.push({ kind: 'custom', rule });
      seenCustoms.add(rule.id);
    }
  }
  if (unlistedTop.length > 0) {
    ordered.unshift(...unlistedTop);
  }
  for (const rs of ruleSets) {
    if (!seenRuleSets.has(rs.id)) {
      ordered.push({ kind: 'ruleset', ruleSet: rs });
      seenRuleSets.add(rs.id);
    }
  }
  for (const rule of customRules) {
    if (!seenCustoms.has(rule.id)) {
      ordered.push({ kind: 'custom', rule });
      seenCustoms.add(rule.id);
    }
  }

  // Insert overseas-doh marker after leading top custom rules and adblock rulesets
  let insertIdx = 0;
  for (let i = 0; i < ordered.length; i++) {
    const cur = ordered[i];
    if (cur?.kind === 'custom' && cur.rule.position === 'top' && i === insertIdx) {
      insertIdx = i + 1;
    } else if (cur?.kind === 'ruleset' && cur.ruleSet.category === 'adblock') {
      insertIdx = i + 1;
    }
  }
  ordered.splice(insertIdx, 0, { kind: 'overseas-doh' });
  return ordered;
}
