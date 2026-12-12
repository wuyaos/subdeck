import yaml from 'yaml';
import type { ResolvedCompilePlan } from '../graph/types';
import { mihomoCompiler } from './mihomo';
import type { CompilerPlugin, CompileOutput } from './types';

function buildDynamicProxyGroups(plan: ResolvedCompilePlan): Record<string, unknown>[] {
  const { ir, groups, groupById } = plan;
  const out: Record<string, unknown>[] = [];

  for (const group of groups) {
    const spec = group.spec;
    const entry: Record<string, unknown> = {
      name: group.displayName,
      type: spec.type,
    };
    if (spec.icon) entry.icon = spec.icon;
    if (spec.hidden) entry.hidden = true;

    const staticProxies: string[] = [];
    let hasNodeMembers = false;
    for (const m of group.members) {
      if (m.kind === 'builtin') {
        staticProxies.push(m.target === 'REJECT_DROP' ? 'REJECT-DROP' : m.target);
      } else if (m.kind === 'group') {
        const ref = groupById.get(m.groupId);
        if (ref) staticProxies.push(ref.displayName);
      } else if (m.kind === 'node') {
        hasNodeMembers = true;
      }
    }

    if (staticProxies.length > 0) {
      entry.proxies = staticProxies;
    }

    const dynamicMember = spec.members.find((m) => m.kind === 'dynamic');
    if (dynamicMember && dynamicMember.kind === 'dynamic') {
      const matcher = dynamicMember.matcher;
      entry['include-all'] = true;
      const includeParts: string[] = [];
      if (matcher.rawRegex) includeParts.push(matcher.rawRegex);
      if (matcher.regions.length > 0) includeParts.push(matcher.regions.join('|'));
      if (matcher.keywords.length > 0) includeParts.push(matcher.keywords.join('|'));
      entry.filter = includeParts.length > 0 ? includeParts.join('|') : '.*';

      const excludeParts: string[] = [];
      if (matcher.rawExcludeRegex) excludeParts.push(matcher.rawExcludeRegex);
      if (matcher.excludeRegions.length > 0) excludeParts.push(matcher.excludeRegions.join('|'));
      if (matcher.excludeKeywords.length > 0) excludeParts.push(matcher.excludeKeywords.join('|'));
      if (excludeParts.length > 0) {
        entry['exclude-filter'] = excludeParts.join('|');
      }
    } else if (hasNodeMembers && staticProxies.length === 0) {
      entry['include-all'] = true;
      entry.filter = '.*';
    } else if (!entry.proxies) {
      entry.proxies = ['DIRECT'];
    }

    if (spec.type === 'load-balance') {
      entry.strategy = spec.strategy ?? 'consistent-hashing';
    }

    if (spec.type === 'url-test' || spec.type === 'fallback' || spec.type === 'load-balance') {
      const hc = spec.healthCheck;
      entry.url = hc?.url ?? ir.groupDefaults.testUrl;
      entry.interval = hc?.intervalSec ?? ir.groupDefaults.intervalSec;
      entry.tolerance = hc?.toleranceMs ?? ir.groupDefaults.toleranceMs;
      entry.timeout = hc?.timeoutMs ?? ir.groupDefaults.timeoutMs;
      entry.lazy = hc?.lazy ?? ir.groupDefaults.lazy;
      entry['max-failed-times'] = hc?.maxFailedTimes ?? ir.groupDefaults.maxFailedTimes;
      entry['expected-status'] = hc?.expectedStatus ?? ir.groupDefaults.expectedStatus;
    }

    out.push(entry);
  }

  return out;
}

export const mihomoJsCompiler: CompilerPlugin = {
  id: 'mihomo-js',
  displayName: 'Mihomo JS Override',
  capabilityLevel: 'full',
  contentType: 'application/javascript; charset=utf-8',
  fileExtension: 'js',
  supportedProtocols: mihomoCompiler.supportedProtocols,

  compile(plan: ResolvedCompilePlan): CompileOutput {
    const baseCompiled = mihomoCompiler.compile(plan);
    const parsedDoc = (yaml.parse(baseCompiled.content) ?? {}) as Record<string, unknown>;

    const proxyGroups = buildDynamicProxyGroups(plan);
    const ruleProviders = (parsedDoc['rule-providers'] as Record<string, unknown> | undefined) ?? undefined;
    const rules = (parsedDoc.rules as string[] | undefined) ?? [];
    const listeners = (parsedDoc.listeners as Record<string, unknown>[] | undefined) ?? undefined;
    const subRules = (parsedDoc['sub-rules'] as Record<string, string[]> | undefined) ?? undefined;
    const dns = (parsedDoc.dns as Record<string, unknown> | undefined) ?? undefined;
    const sniffer = (parsedDoc.sniffer as Record<string, unknown> | undefined) ?? undefined;

    const baseFields: Record<string, unknown> = {};
    for (const key of [
      'mixed-port',
      'allow-lan',
      'bind-address',
      'mode',
      'unified-delay',
      'tcp-concurrent',
      'ipv6',
      'hosts',
    ]) {
      if (parsedDoc[key] !== undefined) {
        baseFields[key] = parsedDoc[key];
      }
    }

    const templateName = plan.ir.meta.name.replace(/\*\//g, '* /');
    const payload = {
      baseFields,
      dns,
      sniffer,
      proxyGroups,
      ruleProviders,
      rules,
      listeners,
      subRules,
    };

    const script = `/**
 * SubDeck Mihomo JS Override Script
 * Template: ${templateName}
 * Compatible with: Mihomo Party / Clash Verge Rev / OpenClash
 * Note: Reuses your client subscription's existing config.proxies without embedding node credentials.
 */

const SUBDECK_OVERRIDE = ${JSON.stringify(payload, null, 2)};

function main(config) {
  if (!config || typeof config !== 'object') return config;

  // 1. Base & DNS / Sniffer overrides (when enabled in template)
  for (const [k, v] of Object.entries(SUBDECK_OVERRIDE.baseFields || {})) {
    if (config[k] === undefined) {
      config[k] = v;
    }
  }
  if (SUBDECK_OVERRIDE.dns) {
    config.dns = SUBDECK_OVERRIDE.dns;
  }
  if (SUBDECK_OVERRIDE.sniffer) {
    config.sniffer = SUBDECK_OVERRIDE.sniffer;
  }

  // 2. Proxy groups, rule-providers, and rules
  config['proxy-groups'] = SUBDECK_OVERRIDE.proxyGroups;
  if (SUBDECK_OVERRIDE.ruleProviders) {
    config['rule-providers'] = SUBDECK_OVERRIDE.ruleProviders;
  }
  config.rules = SUBDECK_OVERRIDE.rules;

  // 3. Multi-port listeners & sub-rules (skip conflicting ports)
  if (Array.isArray(SUBDECK_OVERRIDE.listeners) && SUBDECK_OVERRIDE.listeners.length > 0) {
    config.listeners = Array.isArray(config.listeners) ? config.listeners : [];
    const usedPorts = new Set();
    for (const key of ['mixed-port', 'port', 'socks-port', 'redir-port', 'tproxy-port']) {
      if (typeof config[key] === 'number') usedPorts.add(config[key]);
    }
    for (const item of config.listeners) {
      if (item && typeof item.port === 'number') usedPorts.add(item.port);
    }
    for (const listener of SUBDECK_OVERRIDE.listeners) {
      if (!listener || typeof listener.port !== 'number' || usedPorts.has(listener.port)) continue;
      usedPorts.add(listener.port);
      config.listeners.push(listener);
    }
  }

  if (SUBDECK_OVERRIDE.subRules && Object.keys(SUBDECK_OVERRIDE.subRules).length > 0) {
    config['sub-rules'] = Object.assign({}, config['sub-rules'] || {}, SUBDECK_OVERRIDE.subRules);
  }

  return config;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { main };
}
`;

    return {
      content: script,
      diagnostics: baseCompiled.diagnostics,
    };
  },
};
