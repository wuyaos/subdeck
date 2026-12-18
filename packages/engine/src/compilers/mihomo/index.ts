import type { Diagnostic } from '@subdeck/shared';
import yaml from 'yaml';
import type { ResolvedCompilePlan } from '../../graph/types';
import type { CompileOutput, CompilerPlugin } from '../types';
import { applyClientBase, applyDns, applyPortBindings, applySniffer } from './dns-listeners';
import { buildProxyGroups, MIHOMO_PROTOCOLS, serializeMihomoProxy } from './proxies-groups';
import { applyOverride, buildRuleProviders, buildRules } from './rules-subrules';

export const mihomoCompiler: CompilerPlugin = {
  id: 'mihomo',
  displayName: 'Mihomo (Clash Meta)',
  capabilityLevel: 'full',
  contentType: 'text/yaml; charset=utf-8',
  fileExtension: 'yaml',
  supportedProtocols: MIHOMO_PROTOCOLS,

  compile(plan: ResolvedCompilePlan): CompileOutput {
    const diagnostics: Diagnostic[] = [];
    let doc: Record<string, unknown> = {};

    // 1. Client base
    applyClientBase(doc, plan);

    // 2. Anti-leak DNS (OpenClash-Rules clash/config.yaml) & SNI/HTTP sniffer
    applyDns(doc, plan);
    applySniffer(doc, plan);

    // 3. Proxies (concrete + chained virtual clones)
    doc.proxies = plan.nodes.map(serializeMihomoProxy);

    // 4. Proxy groups
    doc['proxy-groups'] = buildProxyGroups(plan);

    // 5. Rule providers (skip builtin-final & builtin-geoip-cn)
    const ruleProviders = buildRuleProviders(plan);
    if (Object.keys(ruleProviders).length > 0) {
      doc['rule-providers'] = ruleProviders;
    }

    // 6. Rules in exact OpenClash-Rules precedence order
    doc.rules = buildRules(plan);

    // 6.7 Multi-port listeners & sub-rules (Port Bindings)
    applyPortBindings(doc, plan, diagnostics);

    // 7. Advanced YAML Override
    doc = applyOverride(doc, plan, diagnostics);

    return {
      // YAML 1.1: quote `on`/`off`/`yes`/`no` string values so OpenClash's Ruby Psych 4
      // (YAML 1.1 schema) does not parse them as booleans
      content: yaml.stringify(doc, {
        lineWidth: 0,
        aliasDuplicateObjects: false,
        version: '1.1',
      }),
      diagnostics,
    };
  },
};
