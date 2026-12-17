import type { ResolvedCompilePlan, ResolvedProxyNode } from '../graph/types';
import { sanitizeP1NodeName } from '../pipeline/rename';
import {
  expandCustomRuleValuesForPlatform,
  ruleAppliesToPlatform,
  ruleAppliesToPort,
} from '../rules/custom-rules';
import {
  parseExcludedItem,
  resolveEffectiveRulePipeline,
  resolveExcludeBypassTarget,
} from '../rules/pipeline-order';
import { resolveTargetName } from './mihomo/proxies-groups';
import { rewriteRuleSourceUrl } from './mirror';
import {
  formatSurgeProxyLine,
  maybePortBindingDiagnostics,
  SHADOWROCKET_PROTOCOLS,
} from './p1-targets';
import type { CompileOutput, CompilerPlugin } from './types';

function formatShadowrocketProxyLine(node: ResolvedProxyNode): string {
  const safeName = sanitizeP1NodeName(node.name);
  if (node.protocol === 'vless') {
    const tlsPart = node.tls?.enabled
      ? `, tls=true${node.tls.serverName ? `, sni=${node.tls.serverName}` : ''}${node.tls.skipCertVerify ? ', skip-cert-verify=true' : ''}`
      : '';
    const flowPart = node.flow ? `, flow=${node.flow}` : '';
    return `${safeName} = vless, ${node.server}, ${node.port}, uuid=${node.uuid ?? ''}${flowPart}${tlsPart}`;
  }
  if (node.protocol === 'wireguard') {
    return `${safeName} = wireguard, ${node.server}, ${node.port}, private-key=${node.wg?.privateKey ?? ''}, public-key=${node.wg?.publicKey ?? ''}`;
  }
  return formatSurgeProxyLine(node);
}

/**
 * Full Shadowrocket `.conf` compiler (`[General]`, `[Proxy]`, `[Proxy Group]`, `[Rule]`).
 * Added as a distinct target (`shadowrocket-conf`) in V3 so legacy `?target=shadowrocket`
 * pure-URI subscriptions remain 100% unchanged.
 */
export const shadowrocketConfCompiler: CompilerPlugin = {
  id: 'shadowrocket-conf',
  displayName: 'Shadowrocket (.conf)',
  capabilityLevel: 'nodes-and-basic',
  contentType: 'text/plain; charset=utf-8',
  fileExtension: 'conf',
  supportedProtocols: SHADOWROCKET_PROTOCOLS,

  compile(plan: ResolvedCompilePlan): CompileOutput {
    const { ir, groups, groupById, ruleSets, customRules, finalTarget } = plan;
    const cleanNodes = plan.nodes.filter((n) => !n.isChainedClone);

    const generalSection = [
      '[General]',
      'bypass-system = true',
      'skip-proxy = 192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12, localhost, *.local, captive.apple.com',
      'bypass-tun = 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16, 224.0.0.0/4',
      'dns-server = system, 223.5.5.5, 119.29.29.29',
      `ipv6 = ${ir.dns.ipv6 ? 'true' : 'false'}`,
      'prefer-ipv6 = false',
    ];

    const proxyLines = cleanNodes.map(formatShadowrocketProxyLine);

    const groupLines = groups.map((g) => {
      const type =
        g.spec.type === 'select'
          ? 'select'
          : g.spec.type === 'fallback'
            ? 'fallback'
            : g.spec.type === 'load-balance'
              ? 'load-balance'
              : 'url-test';
      const members = g.members
        .map((m) => {
          if (m.kind === 'builtin') {
            return m.target === 'REJECT_DROP' ? 'REJECT' : m.target;
          }
          if (m.kind === 'group') {
            return plan.groupById.get(m.groupId)?.displayName;
          }
          const node = plan.nodeById.get(m.nodeId);
          return node ? sanitizeP1NodeName(node.name) : undefined;
        })
        .filter((x): x is string => Boolean(x));
      const memberStr = (members.length > 0 ? members : ['DIRECT']).join(', ');
      if (type === 'select') {
        return `${g.displayName} = select, ${memberStr}`;
      }
      return `${g.displayName} = ${type}, ${memberStr}, url=${ir.groupDefaults.testUrl}, interval=${ir.groupDefaults.intervalSec}, tolerance=${ir.groupDefaults.toleranceMs}`;
    });

    const ruleLines: string[] = [];
    const pipeline = resolveEffectiveRulePipeline({
      ruleSets,
      customRules,
      ruleOrder: ir.ruleOrder,
    });

    for (const entry of pipeline) {
      if (entry.kind === 'overseas-doh') continue;
      if (entry.kind === 'custom') {
        const rule = entry.rule;
        if (!rule.enabled) continue;
        if (!ruleAppliesToPort(rule, 'main') || !ruleAppliesToPlatform(rule, plan.platform)) continue;
        if (
          rule.type === 'PROCESS-NAME' ||
          rule.type === 'PROCESS-PATH' ||
          rule.type === 'PROCESS-PATH-REGEX'
        ) {
          continue;
        }
        const target = resolveTargetName(rule.target, groupById);
        const suffix = rule.noResolve ? ',no-resolve' : '';
        for (const val of expandCustomRuleValuesForPlatform(rule, plan.platform)) {
          ruleLines.push(`${rule.type},${val},${target}${suffix}`);
        }
        continue;
      }

      const rs = entry.ruleSet;
      if (!rs.enabled) continue;
      if (rs.catalogId === 'builtin-final' || rs.id === 'builtin-final') continue;

      if (rs.excludedItems && rs.excludedItems.length > 0) {
        const bypassTarget = resolveTargetName(
          resolveExcludeBypassTarget(rs, finalTarget),
          groupById,
        );
        for (const rawItem of rs.excludedItems) {
          const parsed = parseExcludedItem(rawItem);
          if (!parsed) continue;
          const suffix = parsed.needsNoResolve ? ',no-resolve' : '';
          ruleLines.push(`${parsed.type},${parsed.value},${bypassTarget}${suffix}`);
        }
      }

      const target = resolveTargetName(rs.target, groupById);
      if (rs.catalogId === 'builtin-geoip-cn' || rs.id === 'builtin-geoip-cn') {
        const code = rs.sources.builtinGeo?.code ?? 'CN';
        ruleLines.push(`GEOIP,${code},${target}${rs.noResolve ? ',no-resolve' : ''}`);
      } else if (rs.sources.mihomo) {
        const url = rewriteRuleSourceUrl(
          rs.sources.mihomo.url,
          plan.ruleMirror,
          plan.ruleMirrorProxyPrefix,
        );
        ruleLines.push(`RULE-SET,${url},${target}`);
      } else if (rs.sources.builtinGeo) {
        const kind = rs.sources.builtinGeo.kind === 'geoip' ? 'GEOIP' : 'GEOSITE';
        const suffix = kind === 'GEOIP' && rs.noResolve ? ',no-resolve' : '';
        ruleLines.push(`${kind},${rs.sources.builtinGeo.code},${target}${suffix}`);
      } else if (rs.sources.inlineRules) {
        for (const inline of rs.sources.inlineRules) {
          ruleLines.push(`${inline},${target}`);
        }
      }
    }

    const finalName = resolveTargetName(finalTarget, groupById);
    ruleLines.push(`FINAL,${finalName}`);

    const lines = [
      ...generalSection,
      '',
      '[Proxy]',
      ...proxyLines,
      '',
      '[Proxy Group]',
      ...groupLines,
      '',
      '[Rule]',
      ...ruleLines,
    ];

    return {
      content: lines.join('\n'),
      diagnostics: [...maybePortBindingDiagnostics(plan, 'Shadowrocket (.conf)')],
    };
  },
};
