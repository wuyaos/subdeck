import type { Diagnostic } from '@subdeck/shared';
import yaml from 'yaml';
import type { ResolvedCompilePlan } from '../../graph/types';
import {
  expandCustomRuleValuesForPlatform,
  ruleAppliesToPlatform,
  ruleAppliesToPort,
} from '../../rules/custom-rules';
import { rewriteRuleSourceUrl } from '../mirror';
import { extractHostFromDnsUrl, isIpv4, isIpv6 } from './dns-listeners';
import { resolveTargetName } from './proxies-groups';

export function buildRuleProviders(plan: ResolvedCompilePlan): Record<string, unknown> {
  const { ruleSets } = plan;

  // 5. Rule providers (skip builtin-final & builtin-geoip-cn)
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

export function buildRules(plan: ResolvedCompilePlan): string[] {
  const { ir, groups, groupById, ruleSets, customRules, finalTarget, dnsProxyGroupId } = plan;
  // 6. Rules in exact OpenClash-Rules precedence order
  const rules: string[] = [];

  // 6.1 Custom rules (position: top, scoped to main port & platform)
  for (const rule of customRules) {
    if (!rule.enabled || rule.position !== 'top') continue;
    if (!ruleAppliesToPort(rule, 'main') || !ruleAppliesToPlatform(rule, plan.platform)) continue;
    const target = resolveTargetName(rule.target, groupById);
    const suffix = rule.noResolve ? ',no-resolve' : '';
    for (const val of expandCustomRuleValuesForPlatform(rule, plan.platform)) {
      rules.push(`${rule.type},${val},${target}${suffix}`);
    }
  }

  // 6.2 Ad-block ruleSets
  for (const rs of ruleSets) {
    if (!rs.enabled || rs.category !== 'adblock') continue;
    if (rs.catalogId === 'builtin-final' || rs.id === 'builtin-final') continue;
    const target = resolveTargetName(rs.target, groupById);
    if (rs.sources.mihomo) {
      rules.push(`RULE-SET,${rs.id},${target}${rs.noResolve ? ',no-resolve' : ''}`);
    } else if (rs.sources.inlineRules) {
      for (const inline of rs.sources.inlineRules) {
        rules.push(`${inline},${target}`);
      }
    }
  }

  // 6.3 Overseas DoH explicit proxy rules (AFTER adblock, BEFORE pt.list / oc-pt!)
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

  // 6.4 Remaining enabled ruleSets
  for (const rs of ruleSets) {
    if (!rs.enabled || rs.category === 'adblock') continue;
    if (rs.catalogId === 'builtin-final' || rs.id === 'builtin-final') continue;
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
        rules.push(`${inline},${target}`);
      }
    }
  }

  // 6.5 Custom rules (position: before-final, scoped to main port & platform)
  for (const rule of customRules) {
    if (!rule.enabled || rule.position !== 'before-final') continue;
    if (!ruleAppliesToPort(rule, 'main') || !ruleAppliesToPlatform(rule, plan.platform)) continue;
    const target = resolveTargetName(rule.target, groupById);
    const suffix = rule.noResolve ? ',no-resolve' : '';
    for (const val of expandCustomRuleValuesForPlatform(rule, plan.platform)) {
      rules.push(`${rule.type},${val},${target}${suffix}`);
    }
  }

  // 6.6 MATCH final fallback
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
