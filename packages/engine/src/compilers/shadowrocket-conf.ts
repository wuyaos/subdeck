import type { Diagnostic } from '@subdeck/shared';
import type { ResolvedCompilePlan, ResolvedProxyNode } from '../graph/types';
import { sanitizeP1NodeName } from '../pipeline/rename';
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
    const parts: string[] = [
      `${safeName} = vless`,
      node.server,
      String(node.port),
      `uuid=${node.uuid ?? ''}`,
    ];
    if (node.flow) {
      parts.push(`flow=${node.flow}`);
      if (node.flow.includes('vision')) parts.push('xtls=2');
    }
    if (node.tls?.enabled) {
      parts.push('tls=true');
      if (node.tls.serverName) {
        parts.push(`sni=${node.tls.serverName}`);
        if (node.tls.reality) parts.push(`peer=${node.tls.serverName}`);
      }
      if (node.tls.skipCertVerify) parts.push('skip-cert-verify=true');
      if (node.tls.reality) {
        parts.push(`pbk=${node.tls.reality.publicKey}`);
        if (node.tls.reality.shortId) parts.push(`sid=${node.tls.reality.shortId}`);
      }
    }
    if (node.transport?.type === 'ws' || node.transport?.type === 'httpupgrade') {
      parts.push('obfs=websocket');
      if (node.transport.path) parts.push(`path=${node.transport.path}`);
      const host =
        node.transport.headers?.Host ??
        node.transport.headers?.host ??
        (node.transport.type === 'httpupgrade' ? node.transport.host : undefined);
      if (host) parts.push(`obfsParam=${host}`);
    } else if (node.transport?.type === 'grpc') {
      parts.push('obfs=grpc');
      if (node.transport.serviceName) parts.push(`path=${node.transport.serviceName}`);
    }
    return parts.join(', ');
  }

  if (node.protocol === 'wireguard') {
    const parts: string[] = [
      `${safeName} = wireguard`,
      node.server,
      String(node.port),
      `private-key=${node.wg?.privateKey ?? ''}`,
      `public-key=${node.wg?.publicKey ?? ''}`,
    ];
    if (node.wg?.ip) parts.push(`self-ip=${node.wg.ip}`);
    if (node.wg?.ipv6) parts.push(`self-ip-v6=${node.wg.ipv6}`);
    if (node.wg?.preSharedKey) parts.push(`preshared-key=${node.wg.preSharedKey}`);
    if (node.wg?.mtu) parts.push(`mtu=${node.wg.mtu}`);
    if (node.wg?.reserved && node.wg.reserved.length === 3) {
      parts.push(`reserved=${node.wg.reserved.join(',')}`);
    }
    return parts.join(', ');
  }

  if (node.protocol === 'hysteria2') {
    const parts: string[] = [
      `${safeName} = hysteria2`,
      node.server,
      String(node.port),
      `password=${node.password ?? ''}`,
    ];
    if (node.obfs?.type) parts.push(`obfs=${node.obfs.type}`);
    if (node.obfs?.password) parts.push(`obfs-password=${node.obfs.password}`);
    if (node.tls?.serverName) parts.push(`sni=${node.tls.serverName}`);
    if (node.tls?.skipCertVerify) parts.push('skip-cert-verify=true');
    return parts.join(', ');
  }

  return formatSurgeProxyLine(node);
}

/** Map known MetaCubeX binary `.mrs` geoip rulesets to native Shadowrocket `GEOIP` directives. */
function mapKnownMrsToGeoIp(rsId: string): string | null {
  switch (rsId) {
    case 'mcx-cn-ip':
      return 'CN';
    case 'mcx-private-ip':
      return 'LAN';
    default:
      return null;
  }
}

/** Map known aggregate AI binary `.mrs` rulesets to a clean classical text list (!cn) for Shadowrocket. */
function mapKnownMrsToShadowrocketUrl(rsId: string): string | null {
  switch (rsId) {
    case 'mcx-category-ai-chat-not-cn':
    case 'dw-ai':
      return 'https://ruleset.skk.moe/Clash/non_ip/ai.txt';
    default:
      return null;
  }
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
    const { ir, groups, groupById, ruleSets, customRules, finalTarget, publicBaseUrl } = plan;
    const cleanNodes = plan.nodes.filter((n) => !n.isChainedClone);
    const cleanBaseUrl = publicBaseUrl ? publicBaseUrl.replace(/\/+$/, '') : undefined;
    const diagnostics: Diagnostic[] = [
      ...maybePortBindingDiagnostics(plan, 'Shadowrocket (.conf)'),
    ];
    const skippedMrsNames: string[] = [];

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
      const hc = g.spec.healthCheck;
      const testUrl = hc?.url ?? ir.groupDefaults.testUrl;
      const interval = hc?.intervalSec ?? ir.groupDefaults.intervalSec;
      const tolerance = hc?.toleranceMs ?? ir.groupDefaults.toleranceMs;
      return `${g.displayName} = ${type}, ${memberStr}, url=${testUrl}, interval=${interval}, tolerance=${tolerance}`;
    });

    const ruleLines: string[] = [];
    const shouldBlockQuic = ir.clientBase.blockQuic !== false;
    let quicPendingAfterDoh = false;
    let quicEmitted = false;
    const flushPendingQuic = () => {
      if (shouldBlockQuic && quicPendingAfterDoh && !quicEmitted) {
        ruleLines.push('AND,((PROTOCOL,UDP),(DEST-PORT,443)),REJECT-NO-DROP');
        quicEmitted = true;
        quicPendingAfterDoh = false;
      }
    };

    const pipeline = resolveEffectiveRulePipeline({
      ruleSets,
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
        if (rule.position !== 'top') {
          flushPendingQuic();
        }
        if (!ruleAppliesToPort(rule, 'main') || !ruleAppliesToPlatform(rule, plan.platform))
          continue;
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
          ruleLines.push(`${parsed.type},${parsed.value},${bypassTarget}${suffix}`);
        }
      }

      const target = resolveTargetName(rs.target, groupById);
      if (rs.catalogId === 'builtin-geoip-cn' || rs.id === 'builtin-geoip-cn') {
        const code = rs.sources.builtinGeo?.code ?? 'CN';
        ruleLines.push(`GEOIP,${code},${target}${rs.noResolve ? ',no-resolve' : ''}`);
      } else if (rs.sources.builtinGeo) {
        const kind = rs.sources.builtinGeo.kind === 'geoip' ? 'GEOIP' : 'GEOSITE';
        const suffix = kind === 'GEOIP' && rs.noResolve ? ',no-resolve' : '';
        ruleLines.push(`${kind},${rs.sources.builtinGeo.code},${target}${suffix}`);
      } else if (rs.sources.mihomo) {
        const { format, url: rawUrl } = rs.sources.mihomo;
        if (format === 'mrs') {
          const effectiveId = rs.catalogId ?? rs.id;
          const geoCode = mapKnownMrsToGeoIp(effectiveId);
          const fallbackUrl = mapKnownMrsToShadowrocketUrl(effectiveId);
          if (geoCode) {
            ruleLines.push(`GEOIP,${geoCode},${target}${rs.noResolve ? ',no-resolve' : ''}`);
          } else if (fallbackUrl) {
            const url = rewriteRuleSourceUrl(
              fallbackUrl,
              plan.ruleMirror,
              plan.ruleMirrorProxyPrefix,
            );
            ruleLines.push(`RULE-SET,${url},${target}`);
          } else {
            skippedMrsNames.push(rs.name);
          }
        } else if (format === 'yaml' && cleanBaseUrl && rs.catalogId) {
          ruleLines.push(`RULE-SET,${cleanBaseUrl}/ruleset/${rs.catalogId}.list,${target}`);
        } else {
          const url = rewriteRuleSourceUrl(rawUrl, plan.ruleMirror, plan.ruleMirrorProxyPrefix);
          ruleLines.push(`RULE-SET,${url},${target}`);
        }
      } else if (rs.sources.inlineRules) {
        for (const inline of rs.sources.inlineRules) {
          const hasNoResolve = /,\s*no-resolve\s*$/i.test(inline);
          const cleanInline = hasNoResolve
            ? inline.replace(/,\s*no-resolve\s*$/i, '')
            : inline;
          ruleLines.push(`${cleanInline},${target}${hasNoResolve ? ',no-resolve' : ''}`);
        }
      }
    }

    if (skippedMrsNames.length > 0) {
      diagnostics.push({
        code: 'CAPABILITY_DOWNGRADE',
        severity: 'warn',
        stage: 'compile',
        message: `Shadowrocket (.conf) does not support Mihomo binary .mrs rule-sets; omitted ${skippedMrsNames.length} rule-set(s): ${skippedMrsNames.slice(0, 4).join(', ')}${skippedMrsNames.length > 4 ? '…' : ''}.`,
        hint: 'Use text/list rule-sets (e.g. OpenClash/ACL4SSR) or Mihomo/Sing-box targets for full MetaCubeX .mrs rule coverage.',
      });
    }

    flushPendingQuic();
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
      diagnostics,
    };
  },
};
