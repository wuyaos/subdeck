import type {
  PlatformFilter,
  PortBinding,
  SimulateRouteResponse,
  TargetRef,
} from '@subdeck/shared';
import {
  PORT_BYPASS_CN_DOMAIN_RULESET_CANDIDATES,
  PORT_BYPASS_CN_IP_RULESET_CANDIDATES,
} from '../../compilers/port-bypass-rulesets';
import {
  expandCustomRuleValuesForPlatform,
  resolvePortCustomRuleTarget,
  ruleAppliesToPlatform,
  ruleAppliesToPort,
} from '../custom-rules';
import {
  LEADING_LAN_RULESET_CANDIDATES,
  parseExcludedItem,
  resolveEffectiveRulePipeline,
  resolveExcludeBypassTarget,
} from '../pipeline-order';
import { isPrivateIp, parseQuery, type RouteSimulationInput } from './matchers';
import {
  matchCustomRuleList,
  matchRuleSetText,
  matchSingleRuleLine,
  resolveTargetMeta,
} from './subrule-eval';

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
    } else if (binding.routingMode === 'direct-proxy' && !binding.bypassLanAndCn) {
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
        for (const lanId of LEADING_LAN_RULESET_CANDIDATES) {
          const lanRs = ir.ruleSets.find((rs) => rs.id === lanId || rs.catalogId === lanId);
          const lanContent = lanRs ? contents[lanRs.id] : undefined;
          if (lanRs && lanContent) {
            const hit = matchRuleSetText(
              lanContent,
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
      }

      // 2. Top custom rules scoped to this port
      const topHit = matchCustomRuleList(ir.customRules, 'top', binding.id, platform, q);
      if (topHit) {
        const target = resolvePortCustomRuleTarget(topHit.rule, binding, ir.groups);
        return buildResult('custom-rule', target, `${topHit.rule.type},${topHit.matchedValue}`, {
          ruleId: topHit.rule.id,
        });
      }

      // 3. Port ruleMappings (only for sub-rules mode)
      if (binding.routingMode === 'sub-rules') {
        for (const mapping of binding.ruleMappings ?? []) {
          for (const rsId of mapping.ruleSetIds) {
            const rs = ir.ruleSets.find((r) => r.id === rsId || r.catalogId === rsId);
            if (!rs?.enabled) continue;
            if (rs.excludedItems && rs.excludedItems.length > 0) {
              for (const rawItem of rs.excludedItems) {
                const parsed = parseExcludedItem(rawItem);
                if (!parsed) continue;
                if (matchSingleRuleLine(parsed.type, parsed.value, q)) {
                  const bypassTarget = resolveExcludeBypassTarget(rs, ir.finalTarget);
                  notes.push(
                    `Matched excluded bypass item from rule-set "${rs.name}" (${rs.id}) on port ${binding.port}.`,
                  );
                  return buildResult(
                    'ruleset-exclude',
                    bypassTarget,
                    `EXCLUDE(${rs.id}): ${parsed.type},${parsed.value}`,
                    {
                      ruleSetId: rs.id,
                      ruleSetName: rs.name,
                    },
                  );
                }
              }
            }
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
      }

      // 4. CN bypass (same candidate lists as Mihomo / Sing-box compilers)
      if (binding.bypassLanAndCn) {
        const cnCandidateLists = [
          PORT_BYPASS_CN_DOMAIN_RULESET_CANDIDATES,
          PORT_BYPASS_CN_IP_RULESET_CANDIDATES,
        ];
        for (const cnCandidates of cnCandidateLists) {
          // Compilers only ever use the FIRST enabled candidate per list (Mihomo via provider
          // membership, Sing-box via enabled + singbox source); the simulator mirrors that
          // truncation and never falls through to later candidates or disabled rule-sets.
          const cnRs = cnCandidates
            .map((cnId) => ir.ruleSets.find((r) => r.id === cnId || r.catalogId === cnId))
            .find((rs) => rs?.enabled && contents[rs.id]);
          if (!cnRs) continue;
          const cnContent = contents[cnRs.id];
          if (!cnContent) continue;
          const hit = matchRuleSetText(cnContent, cnRs.sources.mihomo?.behavior ?? 'classical', q);
          if (hit) {
            return buildResult(
              'port-bypass',
              { kind: 'builtin', target: 'DIRECT' },
              `RULE-SET,${cnRs.id}: ${hit}`,
              {
                ruleSetId: cnRs.id,
                ruleSetName: cnRs.name,
              },
            );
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

  // Main port simulation (shared evaluation order with Mihomo / Sing-box)
  const pipeline = resolveEffectiveRulePipeline(ir);
  for (const entry of pipeline) {
    if (entry.kind === 'overseas-doh') continue;

    if (entry.kind === 'custom') {
      const rule = entry.rule;
      if (!rule.enabled) continue;
      if (!ruleAppliesToPort(rule, 'main') || !ruleAppliesToPlatform(rule, platform)) continue;
      for (const val of expandCustomRuleValuesForPlatform(rule, platform)) {
        if (matchSingleRuleLine(rule.type, val, q)) {
          return buildResult('custom-rule', rule.target, `${rule.type},${val}`, {
            ruleId: rule.id,
          });
        }
      }
      continue;
    }

    const rs = entry.ruleSet;
    if (!rs.enabled) continue;
    if (rs.catalogId === 'builtin-final' || rs.id === 'builtin-final') continue;

    // Check ruleset excludedItems bypass BEFORE matching the ruleset itself
    if (rs.excludedItems && rs.excludedItems.length > 0) {
      for (const rawItem of rs.excludedItems) {
        const parsed = parseExcludedItem(rawItem);
        if (!parsed) continue;
        if (matchSingleRuleLine(parsed.type, parsed.value, q)) {
          const bypassTarget = resolveExcludeBypassTarget(rs, ir.finalTarget);
          notes.push(`Matched excluded bypass item from rule-set "${rs.name}" (${rs.id}).`);
          return buildResult(
            'ruleset-exclude',
            bypassTarget,
            `EXCLUDE(${rs.id}): ${parsed.type},${parsed.value}`,
            {
              ruleSetId: rs.id,
              ruleSetName: rs.name,
            },
          );
        }
      }
    }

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

  return buildResult('final', ir.finalTarget, 'MATCH (Final)');
}
