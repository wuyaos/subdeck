import { type Diagnostic, RULESET_CATALOG_BY_ID, type TemplateIRv1 } from '@subdeck/shared';
import { convertClashRulesetToSingbox } from '../../converters/clash-ruleset-to-singbox';
import type { ResolvedCompilePlan } from '../../graph/types';
import {
  resolvePortCustomRuleTarget,
  ruleAppliesToPlatform,
  ruleAppliesToPort,
} from '../../rules/custom-rules';
import { resolveExcludeBypassTarget } from '../../rules/pipeline-order';
import type { EnsureFn } from './route-rules';
import {
  buildActionForTarget,
  compileCustomRuleToSingbox,
  compileExcludedItemToSingbox,
  MCX_SING_BASE,
} from './route-rules';
import {
  PORT_BYPASS_CN_DOMAIN_RULESET_CANDIDATES,
  PORT_BYPASS_CN_IP_RULESET_CANDIDATES,
} from '../port-bypass-rulesets';

export function compileSingboxInbounds(
  ir: TemplateIRv1,
  activePortBindings: NonNullable<TemplateIRv1['portBindings']>,
  validPortBindings: NonNullable<TemplateIRv1['portBindings']>,
  diagnostics: Diagnostic[],
): Record<string, unknown>[] {
  const inbounds: Record<string, unknown>[] = [];
  const usedPorts = new Set<number>();

  if (ir.clientBase.fullConfig) {
    if (ir.clientBase.singboxTun) {
      inbounds.push({
        type: 'tun',
        tag: 'tun-in',
        address: ['172.19.0.1/30', ...(ir.dns.ipv6 ? ['fdfe:dcba:9876::1/126'] : [])],
        auto_route: true,
        strict_route: true,
        stack: 'mixed',
      });
    }
    inbounds.push({
      type: 'mixed',
      tag: 'mixed-in',
      listen: ir.clientBase.allowLan ? '::' : '127.0.0.1',
      listen_port: ir.clientBase.mixedPort,
    });
    usedPorts.add(ir.clientBase.mixedPort);
  }

  for (const binding of activePortBindings) {
    if (usedPorts.has(binding.port)) {
      diagnostics.push({
        code: 'PORT_BINDING_CONFLICT',
        severity: 'warn',
        stage: 'compile',
        entityId: binding.id,
        message: `Port binding "${binding.name}" (${binding.port}) conflicts with an existing port and was skipped.`,
      });
      continue;
    }
    usedPorts.add(binding.port);
    validPortBindings.push(binding);
    inbounds.push({
      type: binding.protocol,
      tag: `in-port-${binding.id}`,
      listen: binding.listen?.trim() || (ir.clientBase.allowLan ? '::' : '127.0.0.1'),
      listen_port: binding.port,
    });
  }
  return inbounds;
}

export function compilePortBindingSubRules(
  plan: ResolvedCompilePlan,
  diagnostics: Diagnostic[],
  validPortBindings: NonNullable<TemplateIRv1['portBindings']>,
  ensureRemoteRuleSet: EnsureFn,
  routeRuleSetsMap: Map<string, Record<string, unknown>>,
  routeRules: Record<string, unknown>[],
): void {
  const { ir, groupById, ruleSets, customRules, publicBaseUrl } = plan;
  const cleanBaseUrl = publicBaseUrl ? publicBaseUrl.replace(/\/$/, '') : undefined;

  // 4.0b Sub-rules port bindings (plus direct-proxy bindings that request LAN/CN bypass)
  for (const binding of validPortBindings) {
    if (
      binding.routingMode !== 'sub-rules' &&
      !(binding.routingMode === 'direct-proxy' && binding.bypassLanAndCn)
    ) {
      continue;
    }
    const tag = `in-port-${binding.id}`;

    if (binding.bypassLanAndCn) {
      routeRules.push({
        inbound: [tag],
        ip_is_private: true,
        action: 'route',
        outbound: 'direct',
      });
    }

    if (ir.clientBase.blockQuic !== false) {
      routeRules.push({
        inbound: [tag],
        protocol: 'quic',
        action: 'reject',
        method: 'drop',
      });
    }

    // Top custom rules scoped to this secondary port
    for (const rule of customRules) {
      if (!rule.enabled || rule.position !== 'top') continue;
      if (!ruleAppliesToPort(rule, binding.id) || !ruleAppliesToPlatform(rule, plan.platform))
        continue;
      const resolvedPortTarget = resolvePortCustomRuleTarget(rule, binding, ir.groups);
      const compiled = compileCustomRuleToSingbox(
        rule,
        groupById,
        ensureRemoteRuleSet,
        diagnostics,
        plan.platform,
        resolvedPortTarget,
        tag,
      );
      if (compiled) routeRules.push(compiled);
    }

    if (binding.routingMode === 'sub-rules') {
      for (const mapping of binding.ruleMappings ?? []) {
        const actionFields = buildActionForTarget(mapping.target, groupById);
        const mappedTags: string[] = [];
        const seenMappedTags = new Set<string>();
        const pushTag = (t: string) => {
          if (!seenMappedTags.has(t)) {
            seenMappedTags.add(t);
            mappedTags.push(t);
          }
        };

        for (const rsId of mapping.ruleSetIds) {
          const rs = ruleSets.find((item) => item.id === rsId || item.catalogId === rsId);
          if (!rs?.enabled) continue;

          if (rs.excludedItems && rs.excludedItems.length > 0) {
            const bypassAction = buildActionForTarget(
              resolveExcludeBypassTarget(rs, plan.finalTarget),
              groupById,
            );
            for (const rawItem of rs.excludedItems) {
              const compiled = compileExcludedItemToSingbox(rawItem, bypassAction);
              if (compiled) routeRules.push({ inbound: [tag], ...compiled });
            }
          }

          if (rs.sources.singbox) {
            const sb = rs.sources.singbox;
            const detourName = sb.downloadDetourGroupId
              ? groupById.get(sb.downloadDetourGroupId)?.displayName
              : undefined;
            ensureRemoteRuleSet(
              rs.id,
              sb.url,
              sb.format === 'binary' ? 'binary' : 'source',
              sb.updateInterval,
              detourName,
            );
            pushTag(rs.id);
            continue;
          }

          if (rs.useLiveConverter && cleanBaseUrl) {
            const slug = rs.catalogId || rs.id;
            ensureRemoteRuleSet(rs.id, `${cleanBaseUrl}/ruleset/${slug}.json`, 'source');
            pushTag(rs.id);
            continue;
          }

          const approx = RULESET_CATALOG_BY_ID.get(rs.catalogId || rs.id)?.singboxApprox;
          if (approx) {
            ensureRemoteRuleSet(
              rs.id,
              approx.url,
              approx.format === 'binary' ? 'binary' : 'source',
              approx.updateInterval,
            );
            pushTag(rs.id);
            continue;
          }

          if (rs.sources.inlineRules && rs.sources.inlineRules.length > 0) {
            if (!routeRuleSetsMap.has(rs.id)) {
              const converted = convertClashRulesetToSingbox(
                rs.sources.inlineRules.join('\n'),
                'text',
              );
              if (converted.json.rules.length > 0) {
                routeRuleSetsMap.set(rs.id, {
                  tag: rs.id,
                  type: 'inline',
                  rules: converted.json.rules,
                });
              }
            }
            if (routeRuleSetsMap.has(rs.id)) {
              pushTag(rs.id);
            }
          }
        }

        if (mappedTags.length > 0) {
          routeRules.push({
            inbound: [tag],
            rule_set: mappedTags,
            ...actionFields,
          });
        }
      }
    }

    if (binding.bypassLanAndCn) {
      const cnRuleSets: string[] = [];
      // Align with Mihomo: only the FIRST enabled candidate with a singbox source is used
      const cnDomainRs = PORT_BYPASS_CN_DOMAIN_RULESET_CANDIDATES.map((id) =>
        ruleSets.find((item) => item.id === id || item.catalogId === id),
      ).find((rs) => rs?.enabled && rs.sources.singbox);
      const cnIpRs = PORT_BYPASS_CN_IP_RULESET_CANDIDATES.map((id) =>
        ruleSets.find((item) => item.id === id || item.catalogId === id),
      ).find((rs) => rs?.enabled && rs.sources.singbox);

      if (cnDomainRs?.sources.singbox) {
        ensureRemoteRuleSet(
          cnDomainRs.id,
          cnDomainRs.sources.singbox.url,
          cnDomainRs.sources.singbox.format === 'binary' ? 'binary' : 'source',
          cnDomainRs.sources.singbox.updateInterval,
        );
        cnRuleSets.push(cnDomainRs.id);
      } else {
        ensureRemoteRuleSet('geosite-cn', `${MCX_SING_BASE}/geosite/cn.srs`, 'binary');
        cnRuleSets.push('geosite-cn');
      }

      if (cnIpRs?.sources.singbox) {
        ensureRemoteRuleSet(
          cnIpRs.id,
          cnIpRs.sources.singbox.url,
          cnIpRs.sources.singbox.format === 'binary' ? 'binary' : 'source',
          cnIpRs.sources.singbox.updateInterval,
        );
        cnRuleSets.push(cnIpRs.id);
      } else {
        ensureRemoteRuleSet('geoip-cn', `${MCX_SING_BASE}/geoip/cn.srs`, 'binary');
        cnRuleSets.push('geoip-cn');
      }

      routeRules.push({
        inbound: [tag],
        rule_set: cnRuleSets,
        action: 'route',
        outbound: 'direct',
      });
    }

    // Before-final custom rules scoped to this secondary port
    for (const rule of customRules) {
      if (!rule.enabled || rule.position !== 'before-final') continue;
      if (!ruleAppliesToPort(rule, binding.id) || !ruleAppliesToPlatform(rule, plan.platform))
        continue;
      const resolvedPortTarget = resolvePortCustomRuleTarget(rule, binding, ir.groups);
      const compiled = compileCustomRuleToSingbox(
        rule,
        groupById,
        ensureRemoteRuleSet,
        diagnostics,
        plan.platform,
        resolvedPortTarget,
        tag,
      );
      if (compiled) routeRules.push(compiled);
    }

    routeRules.push({
      inbound: [tag],
      ...buildActionForTarget(binding.target, groupById),
    });
  }
}
