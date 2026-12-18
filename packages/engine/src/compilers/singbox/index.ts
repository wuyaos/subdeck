const SINGBOX_PROTOCOLS: ReadonlySet<ProxyProtocol> = new Set([
  'vless',
  'vmess',
  'trojan',
  'ss',
  'hysteria2',
  'tuic',
  'wireguard',
  'socks5',
  'http',
  'anytls',
]);

import type { Diagnostic, ProxyProtocol } from '@subdeck/shared';
import type { ResolvedCompilePlan } from '../../graph/types';
import { ruleAppliesToPlatform, ruleAppliesToPort } from '../../rules/custom-rules';
import {
  LEADING_LAN_RULESET_IDS,
  resolveEffectiveRulePipeline,
} from '../../rules/pipeline-order';
import { rewriteRuleSourceUrl } from '../mirror';
import type { CompileOutput, CompilerPlugin } from '../types';
import { compileSingboxDns } from './dns';
import { compilePortBindingSubRules, compileSingboxInbounds } from './inbounds';
import { compileSingboxOutbounds } from './outbounds';
import {
  buildActionForTarget,
  compileCustomRuleToSingbox,
  compileSingleSingboxRuleSet,
  isRejectGroup,
} from './route-rules';

function deepMergeObjects(
  base: Record<string, unknown>,
  override: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(override)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    const existing = result[k];
    if (
      v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      existing &&
      typeof existing === 'object' &&
      !Array.isArray(existing)
    ) {
      result[k] = deepMergeObjects(
        existing as Record<string, unknown>,
        v as Record<string, unknown>,
      );
    } else {
      result[k] = v;
    }
  }
  return result;
}

export const singboxCompiler: CompilerPlugin = {
  id: 'singbox',
  displayName: 'Sing-box (1.12+)',
  capabilityLevel: 'full',
  contentType: 'application/json; charset=utf-8',
  fileExtension: 'json',
  supportedProtocols: SINGBOX_PROTOCOLS,
  unsupportedTransports: new Set(['xhttp']),
  compile(plan: ResolvedCompilePlan): CompileOutput {
    const { ir, groups, groupById, customRules, finalTarget, dnsProxyGroupId } = plan;
    const diagnostics: Diagnostic[] = [];

    // Resolve DNS proxy tag (default to first non-reject group or 'direct')
    const nonRejectGroups = groups.filter((g) => !isRejectGroup(g));
    const dnsProxyTag =
      (dnsProxyGroupId ? groupById.get(dnsProxyGroupId)?.displayName : undefined) ??
      nonRejectGroups[0]?.displayName ??
      'direct';

    const routeRuleSetsMap = new Map<string, Record<string, unknown>>();
    const ensureRemoteRuleSet = (
      tag: string,
      url: string,
      format: 'binary' | 'source',
      updateInterval = '24h',
      downloadDetour?: string,
    ): void => {
      if (routeRuleSetsMap.has(tag)) return;
      const finalUrl = rewriteRuleSourceUrl(url, plan.ruleMirror, plan.ruleMirrorProxyPrefix);
      const wasRewritten = finalUrl !== url;
      const resolvedDetour = wasRewritten
        ? 'direct'
        : (downloadDetour ?? (dnsProxyTag !== 'direct' ? dnsProxyTag : undefined));
      routeRuleSetsMap.set(tag, {
        tag,
        type: 'remote',
        format,
        url: finalUrl,
        ...(resolvedDetour ? { download_detour: resolvedDetour } : {}),
        update_interval: updateInterval,
      });
    };

    let config: Record<string, unknown> = {};

    if (ir.clientBase.fullConfig) {
      config.log = { level: 'info', timestamp: true };
    }

    // 1. Sing-box 1.12+ typed DNS
    if (ir.dns.enabled) {
      compileSingboxDns(ir, dnsProxyTag, config, ensureRemoteRuleSet);
    }

    // 2. Inbounds (including multi-port bindings)
    const activePortBindings = (ir.portBindings ?? []).filter((b) => b.enabled);
    const validPortBindings: typeof activePortBindings = [];
    const inbounds = compileSingboxInbounds(ir, activePortBindings, validPortBindings, diagnostics);
    if (inbounds.length > 0) {
      config.inbounds = inbounds;
    }

    config.outbounds = compileSingboxOutbounds(plan, diagnostics);

    // 4. Route (1.12+ actions)
    const routeRules: Record<string, unknown>[] = [
      { action: 'sniff' },
      { protocol: 'dns', action: 'hijack-dns' },
    ];
    // 4.0 Direct-proxy port bindings without LAN/CN bypass (bypass all rules including ip_is_private)
    for (const binding of validPortBindings) {
      if (binding.routingMode === 'direct-proxy' && !binding.bypassLanAndCn) {
        routeRules.push({
          inbound: [`in-port-${binding.id}`],
          ...buildActionForTarget(binding.target, groupById),
        });
      }
    }

    // 4.0b Sub-rules & LAN/CN-bypass port bindings (each manages its own LAN/CN bypass)
    compilePortBindingSubRules(
      plan,
      diagnostics,
      validPortBindings,
      ensureRemoteRuleSet,
      routeRuleSetsMap,
      routeRules,
    );

    routeRules.push({ ip_is_private: true, action: 'route', outbound: 'direct' });

    const shouldBlockQuic = ir.clientBase.blockQuic !== false;
    let quicPendingAfterDoh = false;
    let quicEmitted = false;
    const flushPendingQuic = () => {
      if (shouldBlockQuic && quicPendingAfterDoh && !quicEmitted) {
        routeRules.push({ protocol: 'quic', action: 'reject', method: 'drop' });
        quicEmitted = true;
        quicPendingAfterDoh = false;
      }
    };

    // Unified main rule pipeline (preserves legacy order when `ir.ruleOrder` is absent)
    const pipeline = resolveEffectiveRulePipeline({
      ruleSets: plan.ruleSets,
      customRules,
      ruleOrder: ir.ruleOrder,
    });
    for (const entry of pipeline) {
      if (entry.kind === 'overseas-doh') {
        quicPendingAfterDoh = true;
        continue;
      }
      if (entry.kind === 'custom') {
        const rule = entry.rule;
        if (!rule.enabled) continue;
        if (!ruleAppliesToPort(rule, 'main') || !ruleAppliesToPlatform(rule, plan.platform))
          continue;
        if (rule.position !== 'top') {
          flushPendingQuic();
        }
        const compiled = compileCustomRuleToSingbox(
          rule,
          groupById,
          ensureRemoteRuleSet,
          diagnostics,
          plan.platform,
        );
        if (compiled) routeRules.push(compiled);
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
      compileSingleSingboxRuleSet(
        rs,
        plan,
        diagnostics,
        routeRules,
        routeRuleSetsMap,
        ensureRemoteRuleSet,
      );
    }
    flushPendingQuic();

    const finalTag =
      finalTarget.kind === 'builtin'
        ? 'direct'
        : isRejectGroup(groupById.get(finalTarget.groupId))
          ? 'direct'
          : (groupById.get(finalTarget.groupId)?.displayName ?? 'direct');

    const routeObj: Record<string, unknown> = {
      auto_detect_interface: true,
      ...(ir.dns.enabled ? { default_domain_resolver: 'dns-local' } : {}),
      rules: routeRules,
      final: finalTag,
    };
    if (routeRuleSetsMap.size > 0) {
      routeObj.rule_set = Array.from(routeRuleSetsMap.values());
    }
    config.route = routeObj;

    // 5. Experimental
    if (ir.clientBase.fullConfig) {
      config.experimental = {
        cache_file: {
          enabled: true,
          store_fakeip: ir.dns.enabled && ir.dns.mode === 'fake-ip',
          store_rdrc: true,
        },
        ...(ir.clientBase.singboxClashApi
          ? { clash_api: { external_controller: '127.0.0.1:9090' } }
          : {}),
      };
    }

    // 6. Advanced JSON Override
    const overrideJson = ir.advancedOverrides.singboxJson?.trim();
    if (overrideJson) {
      try {
        const parsed = JSON.parse(overrideJson) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          diagnostics.push({
            code: 'OVERRIDE_PARSE_ERROR',
            severity: 'error',
            stage: 'override',
            entityType: 'override',
            message: 'Sing-box JSON override must evaluate to a JSON object.',
          });
        } else {
          const overrideRec = parsed as Record<string, unknown>;
          config =
            ir.advancedOverrides.mergeMode === 'shallow'
              ? { ...config, ...overrideRec }
              : deepMergeObjects(config, overrideRec);
        }
      } catch (err) {
        diagnostics.push({
          code: 'OVERRIDE_PARSE_ERROR',
          severity: 'error',
          stage: 'override',
          entityType: 'override',
          message: `Failed to parse Sing-box JSON override: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    return {
      content: JSON.stringify(config, null, 2),
      diagnostics,
    };
  },
};
