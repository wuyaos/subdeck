import type {
  PlatformFilter,
  PortBinding,
  SimulateRouteResponse,
  TargetRef,
} from '@subdeck/shared';
import { resolvePortCustomRuleTarget } from '../custom-rules';
import { isPrivateIp, parseQuery, type RouteSimulationInput } from './matchers';
import { matchCustomRuleList, matchRuleSetText, resolveTargetMeta } from './subrule-eval';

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
