import type { Diagnostic } from '@subdeck/shared';
import yaml from 'yaml';
import type { ResolvedCompilePlan } from '../../graph/types';
import {
  expandCustomRuleValuesForPlatform,
  ruleAppliesToPlatform,
  ruleAppliesToPort,
} from '../../rules/custom-rules';
import {
  LEADING_LAN_RULESET_IDS,
  parseExcludedItem,
  resolveEffectiveRulePipeline,
  resolveExcludeBypassTarget,
} from '../../rules/pipeline-order';
import { rewriteRuleSourceUrl } from '../mirror';
import { extractHostFromDnsUrl, isIpv4, isIpv6 } from './dns-listeners';
import { resolveTargetName } from './proxies-groups';

export function buildRuleProviders(plan: ResolvedCompilePlan): Record<string, unknown> {
  const { ruleSets } = plan;

  // 5. Rule providers (skip disabled, builtin-final & builtin-geoip-cn)
  const ruleProviders: Record<string, unknown> = {};
  for (const rs of ruleSets) {
    if (!rs.enabled) continue;
    if (rs.catalogId === 'builtin-final' || rs.id === 'builtin-final') continue;
    if (rs.catalogId === 'builtin-geoip-cn' || rs.id === 'builtin-geoip-cn') continue;
    const m = rs.sources.mihomo;
    if (!m) continue;
    const ext = m.format === 'yaml' ? 'yaml' : m.format === 'mrs' ? 'mrs' : 'list';
    ruleProviders[rs.id] = {
      type: 'http',
      behavior: m.behavior,
      format: m.format,
      url: rewriteRuleSourceUrl(m.url, plan.ruleMirror, plan.ruleMirrorProxyPrefix),
      path: `./ruleset/${rs.id}.${ext}`,
      interval: m.intervalSec,
    };
  }
  return ruleProviders;
}

function emitMihomoRuleSet(
  rs: ResolvedCompilePlan['ruleSets'][number],
  plan: ResolvedCompilePlan,
  rules: string[],
): void {
  const { groupById, finalTarget } = plan;
  if (!rs.enabled) return;
  if (rs.catalogId === 'builtin-final' || rs.id === 'builtin-final') return;

  // Emit excludedItems bypass lines immediately BEFORE this rule-set
  if (rs.excludedItems && rs.excludedItems.length > 0) {
    const bypassTarget = resolveTargetName(resolveExcludeBypassTarget(rs, finalTarget), groupById);
    for (const rawItem of rs.excludedItems) {
      const parsed = parseExcludedItem(rawItem);
      if (!parsed) continue;
      const suffix = parsed.needsNoResolve ? ',no-resolve' : '';
      rules.push(`${parsed.type},${parsed.value},${bypassTarget}${suffix}`);
    }
  }

  const target = resolveTargetName(rs.target, groupById);
  if (rs.catalogId === 'builtin-geoip-cn' || rs.id === 'builtin-geoip-cn') {
    const code = rs.sources.builtinGeo?.code ?? 'CN';
    rules.push(`GEOIP,${code},${target}${rs.noResolve ? ',no-resolve' : ''}`);
  } else if (rs.sources.mihomo) {
    rules.push(`RULE-SET,${rs.id},${target}${rs.noResolve ? ',no-resolve' : ''}`);
  } else if (rs.sources.builtinGeo) {
    const kind = rs.sources.builtinGeo.kind === 'geoip' ? 'GEOIP' : 'GEOSITE';
    const suffix = kind === 'GEOIP' && rs.noResolve ? ',no-resolve' : '';
    rules.push(`${kind},${rs.sources.builtinGeo.code},${target}${suffix}`);
  } else if (rs.sources.inlineRules) {
    for (const inline of rs.sources.inlineRules) {
      const hasNoResolve = /,\s*no-resolve\s*$/i.test(inline);
      const cleanInline = hasNoResolve ? inline.replace(/,\s*no-resolve\s*$/i, '') : inline;
      rules.push(`${cleanInline},${target}${hasNoResolve ? ',no-resolve' : ''}`);
    }
  }
}



export function buildRules(plan: ResolvedCompilePlan): string[] {
  const { ir, groups, groupById, ruleSets, customRules, finalTarget, dnsProxyGroupId } = plan;
  const rules: string[] = [];
  const shouldBlockQuic = ir.clientBase.blockQuic !== false;
  let quicPendingAfterDoh = false;
  let quicEmitted = false;

  const pipeline = resolveEffectiveRulePipeline({
    ruleSets,
    customRules,
    ruleOrder: ir.ruleOrder,
  });

  const flushPendingQuic = () => {
    if (shouldBlockQuic && quicPendingAfterDoh && !quicEmitted) {
      rules.push('AND,((NETWORK,UDP),(DST-PORT,443)),REJECT-DROP');
      quicEmitted = true;
      quicPendingAfterDoh = false;
    }
  };

  for (const entry of pipeline) {
    if (entry.kind === 'custom') {
      const rule = entry.rule;
      if (!rule.enabled) continue;
      if (rule.position !== 'top') {
        flushPendingQuic();
      }
      if (!ruleAppliesToPort(rule, 'main') || !ruleAppliesToPlatform(rule, plan.platform)) continue;
      const target = resolveTargetName(rule.target, groupById);
      const suffix = rule.noResolve ? ',no-resolve' : '';
      for (const val of expandCustomRuleValuesForPlatform(rule, plan.platform)) {
        rules.push(`${rule.type},${val},${target}${suffix}`);
      }
      continue;
    }

    if (entry.kind === 'overseas-doh') {
      if (ir.dns.enabled && ir.dns.respectRules) {
        const dnsProxyName = dnsProxyGroupId
          ? (groupById.get(dnsProxyGroupId)?.displayName ?? groups[0]?.displayName)
          : groups[0]?.displayName;
        if (dnsProxyName) {
          const seenHosts = new Set<string>();
          for (const rawUrl of ir.dns.overseasDns) {
            const host = extractHostFromDnsUrl(rawUrl);
            if (!host || seenHosts.has(host)) continue;
            seenHosts.add(host);
            if (isIpv4(host)) {
              rules.push(`IP-CIDR,${host}/32,${dnsProxyName},no-resolve`);
            } else if (isIpv6(host)) {
              rules.push(`IP-CIDR6,${host}/128,${dnsProxyName},no-resolve`);
            } else {
              rules.push(`DOMAIN,${host},${dnsProxyName}`);
            }
          }
        }
      }
      quicPendingAfterDoh = true;
      continue;
    }

    const rs = entry.ruleSet;
    const isLeadingLan =
      rs.enabled &&
      (LEADING_LAN_RULESET_IDS.has(rs.id) ||
        (rs.catalogId ? LEADING_LAN_RULESET_IDS.has(rs.catalogId) : false));
    if (quicPendingAfterDoh && !isLeadingLan) {
      flushPendingQuic();
    }
    emitMihomoRuleSet(rs, plan, rules);
  }

  flushPendingQuic();

  // Final MATCH fallback
  const finalTargetName = resolveTargetName(finalTarget, groupById);
  rules.push(`MATCH,${finalTargetName}`);
  return rules;
}

function deepMergeObjects(
  base: Record<string, unknown>,
  override: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...base };
  for (const [rawKey, v] of Object.entries(override)) {
    if (rawKey === '__proto__' || rawKey === 'constructor' || rawKey === 'prototype') {
      continue;
    }
    // Mihomo Party `+key` prepend syntax (e.g., `+rules:`, `sub-rules: { +sub-port-ai: [...] }`)
    if (rawKey.startsWith('+') && Array.isArray(v)) {
      const targetKey = rawKey.slice(1);
      const existing = result[targetKey];
      result[targetKey] = Array.isArray(existing) ? [...v, ...existing] : [...v];
      continue;
    }
    const existing = result[rawKey];
    if (
      v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      existing &&
      typeof existing === 'object' &&
      !Array.isArray(existing)
    ) {
      result[rawKey] = deepMergeObjects(
        existing as Record<string, unknown>,
        v as Record<string, unknown>,
      );
    } else {
      result[rawKey] = v;
    }
  }
  return result;
}

export function applyOverride(
  doc: Record<string, unknown>,
  plan: ResolvedCompilePlan,
  diagnostics: Diagnostic[],
): Record<string, unknown> {
  const { ir } = plan;
  // 7. Advanced YAML Override
  const overrideYaml = ir.advancedOverrides.mihomoYaml?.trim();
  if (overrideYaml) {
    try {
      const parsed = yaml.parse(overrideYaml) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        diagnostics.push({
          code: 'OVERRIDE_PARSE_ERROR',
          severity: 'error',
          stage: 'override',
          entityType: 'override',
          message: 'Mihomo YAML override must evaluate to a YAML mapping/object.',
        });
      } else {
        const overrideRec = parsed as Record<string, unknown>;
        doc =
          ir.advancedOverrides.mergeMode === 'shallow'
            ? { ...doc, ...overrideRec }
            : deepMergeObjects(doc, overrideRec);
      }
    } catch (err) {
      diagnostics.push({
        code: 'OVERRIDE_PARSE_ERROR',
        severity: 'error',
        stage: 'override',
        entityType: 'override',
        message: `Failed to parse Mihomo YAML override: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }
  return doc;
}
