import type { ResolvedCompilePlan } from '../graph/types';
import {
  expandCustomRuleValuesForPlatform,
  ruleAppliesToPlatform,
  ruleAppliesToPort,
} from '../rules/custom-rules';
import {
  LEADING_LAN_RULESET_IDS,
  parseExcludedItem,
  resolveEffectiveRulePipeline,
  resolveExcludeBypassTarget,
} from '../rules/pipeline-order';
import { extractHostFromDnsUrl, isIpv4, isIpv6 } from './mihomo/dns-listeners';
import { resolveTargetName } from './mihomo/proxies-groups';

export interface FlatRuleEntry {
  order: number;
  source: 'custom' | 'ruleset' | 'ruleset-exclude' | 'overseas-doh' | 'quic-block' | 'final';
  sourceId?: string;
  sourceName?: string;
  line: string;
  target: string;
}

export interface RulesFlatResult {
  entries: FlatRuleEntry[];
  text: string;
}

/**
 * Compile the resolved plan into an ordered, human-readable flat rule table (`rules-flat`)
 * sharing the exact evaluation order of Mihomo, Sing-box, Shadowrocket `.conf`, and `simulateRoute`.
 */
export function compileRulesFlat(plan: ResolvedCompilePlan): RulesFlatResult {
  const { ir, groups, groupById, ruleSets, customRules, finalTarget, dnsProxyGroupId } = plan;
  const entries: FlatRuleEntry[] = [];
  const push = (entry: Omit<FlatRuleEntry, 'order'>) => {
    entries.push({ order: entries.length + 1, ...entry });
  };

  const shouldBlockQuic = ir.clientBase.blockQuic !== false;
  let quicPendingAfterDoh = false;
  let quicEmitted = false;
  const flushPendingQuic = () => {
    if (shouldBlockQuic && quicPendingAfterDoh && !quicEmitted) {
      push({
        source: 'quic-block',
        sourceName: '阻断 QUIC (防 AI 断流)',
        line: 'AND,((NETWORK,UDP),(DST-PORT,443)),REJECT-DROP',
        target: 'REJECT-DROP',
      });
      quicEmitted = true;
      quicPendingAfterDoh = false;
    }
  };

  const pipeline = resolveEffectiveRulePipeline({
    ruleSets,
    customRules,
    ruleOrder: ir.ruleOrder,
  });

  for (const item of pipeline) {
    if (item.kind === 'custom') {
      const rule = item.rule;
      if (!rule.enabled) continue;
      if (rule.position !== 'top') {
        flushPendingQuic();
      }
      if (!ruleAppliesToPort(rule, 'main') || !ruleAppliesToPlatform(rule, plan.platform)) continue;
      const target = resolveTargetName(rule.target, groupById);
      const suffix = rule.noResolve ? ',no-resolve' : '';
      for (const val of expandCustomRuleValuesForPlatform(rule, plan.platform)) {
        push({
          source: 'custom',
          sourceId: rule.id,
          sourceName: rule.comment || rule.groupTitle || rule.type,
          line: `${rule.type},${val},${target}${suffix}`,
          target,
        });
      }
      continue;
    }

    if (item.kind === 'overseas-doh') {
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
            const line = isIpv4(host)
              ? `IP-CIDR,${host}/32,${dnsProxyName},no-resolve`
              : isIpv6(host)
                ? `IP-CIDR6,${host}/128,${dnsProxyName},no-resolve`
                : `DOMAIN,${host},${dnsProxyName}`;
            push({
              source: 'overseas-doh',
              sourceName: 'Anti-Leak DoH',
              line,
              target: dnsProxyName,
            });
          }
        }
      }
      quicPendingAfterDoh = true;
      continue;
    }

    const rs = item.ruleSet;
    if (!rs.enabled) continue;
    if (rs.catalogId === 'builtin-final' || rs.id === 'builtin-final') continue;

    const isLeadingLan =
      LEADING_LAN_RULESET_IDS.has(rs.id) ||
      (rs.catalogId ? LEADING_LAN_RULESET_IDS.has(rs.catalogId) : false);
    if (quicPendingAfterDoh && !isLeadingLan) {
      flushPendingQuic();
    }

    if (rs.excludedItems && rs.excludedItems.length > 0) {
      const bypassTarget = resolveTargetName(
        resolveExcludeBypassTarget(rs, finalTarget),
        groupById,
      );
      for (const rawItem of rs.excludedItems) {
        const parsed = parseExcludedItem(rawItem);
        if (!parsed) continue;
        const suffix = parsed.needsNoResolve ? ',no-resolve' : '';
        push({
          source: 'ruleset-exclude',
          sourceId: rs.id,
          sourceName: `${rs.name} (排除旁路)`,
          line: `${parsed.type},${parsed.value},${bypassTarget}${suffix}`,
          target: bypassTarget,
        });
      }
    }

    const target = resolveTargetName(rs.target, groupById);
    if (rs.catalogId === 'builtin-geoip-cn' || rs.id === 'builtin-geoip-cn') {
      const code = rs.sources.builtinGeo?.code ?? 'CN';
      push({
        source: 'ruleset',
        sourceId: rs.id,
        sourceName: rs.name,
        line: `GEOIP,${code},${target}${rs.noResolve ? ',no-resolve' : ''}`,
        target,
      });
    } else if (rs.sources.mihomo) {
      push({
        source: 'ruleset',
        sourceId: rs.id,
        sourceName: rs.name,
        line: `RULE-SET,${rs.id},${target}${rs.noResolve ? ',no-resolve' : ''}`,
        target,
      });
    } else if (rs.sources.builtinGeo) {
      const kind = rs.sources.builtinGeo.kind === 'geoip' ? 'GEOIP' : 'GEOSITE';
      const suffix = kind === 'GEOIP' && rs.noResolve ? ',no-resolve' : '';
      push({
        source: 'ruleset',
        sourceId: rs.id,
        sourceName: rs.name,
        line: `${kind},${rs.sources.builtinGeo.code},${target}${suffix}`,
        target,
      });
    } else if (rs.sources.inlineRules) {
      for (const inline of rs.sources.inlineRules) {
        const hasNoResolve = /,\s*no-resolve\s*$/i.test(inline);
        const cleanInline = hasNoResolve ? inline.replace(/,\s*no-resolve\s*$/i, '') : inline;
        push({
          source: 'ruleset',
          sourceId: rs.id,
          sourceName: rs.name,
          line: `${cleanInline},${target}${hasNoResolve ? ',no-resolve' : ''}`,
          target,
        });
      }
    }
  }

  flushPendingQuic();

  const finalTargetName = resolveTargetName(finalTarget, groupById);
  push({
    source: 'final',
    sourceName: 'Final Fallback',
    line: `MATCH,${finalTargetName}`,
    target: finalTargetName,
  });

  const header = `# SubDeck Rules Flat (${entries.length} rules, cleaning=${plan.cleaningSource})`;
  const text = [
    header,
    ...entries.map((e) => `${String(e.order).padStart(3, ' ')}. ${e.line}`),
  ].join('\n');
  return { entries, text };
}
