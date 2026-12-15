import type { Diagnostic, TemplateIRv1 } from '@subdeck/shared';
import type { ResolvedCompilePlan } from '../../graph/types';
import {
  resolvePortCustomRuleTarget,
  ruleAppliesToPlatform,
  ruleAppliesToPort,
} from '../../rules/custom-rules';
import type { EnsureFn } from './route-rules';
import { buildActionForTarget, compileCustomRuleToSingbox, MCX_SING_BASE } from './route-rules';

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
  routeRules: Record<string, unknown>[],
): void {
  const { ir, groupById, ruleSets, customRules } = plan;

  // 4.0b Sub-rules port bindings
  for (const binding of validPortBindings) {
    if (binding.routingMode !== 'sub-rules') continue;
    const tag = `in-port-${binding.id}`;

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

    for (const mapping of binding.ruleMappings ?? []) {
      const actionFields = buildActionForTarget(mapping.target, groupById);
      const mappedTags: string[] = [];
      for (const rsId of mapping.ruleSetIds) {
        const rs = ruleSets.find((item) => item.id === rsId || item.catalogId === rsId);
        if (!rs?.sources.singbox) continue;
        const sb = rs.sources.singbox;
        ensureRemoteRuleSet(rs.id, sb.url, sb.format === 'binary' ? 'binary' : 'source');
        mappedTags.push(rs.id);
      }
      if (mappedTags.length > 0) {
        routeRules.push({
          inbound: [tag],
          rule_set: mappedTags,
          ...actionFields,
        });
      }
    }

    if (binding.bypassLanAndCn) {
      ensureRemoteRuleSet('geosite-cn', `${MCX_SING_BASE}/geosite/cn.srs`, 'binary');
      ensureRemoteRuleSet('geoip-cn', `${MCX_SING_BASE}/geoip/cn.srs`, 'binary');
      routeRules.push({
        inbound: [tag],
        rule_set: ['geosite-cn', 'geoip-cn'],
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
