import yaml from 'yaml';
import { scoreNodeQuality } from '../graph/matcher';
import type { ResolvedCompilePlan } from '../graph/types';
import { computeNodeHealthKey } from '../pipeline/dedup';
import { mihomoCompiler } from './mihomo';
import type { CompileOutput, CompilerPlugin } from './types';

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
    const ruleProviders =
      (parsedDoc['rule-providers'] as Record<string, unknown> | undefined) ?? undefined;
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

    // Build compact inline quality dictionary keyed by server:port:protocol (pure sync JS, zero crypto)
    let healthIndex: Record<string, [number, number, string[]]> | undefined;
    if (plan.nodeHealthMap && plan.nodeHealthMap.size > 0) {
      const idx: Record<string, [number, number, string[]]> = {};
      for (const node of plan.nodes) {
        const h = plan.nodeHealthMap.get(computeNodeHealthKey(node));
        if (!h) continue;
        const key = `${node.server.trim().toLowerCase()}:${node.port}:${node.protocol}`;
        const score = scoreNodeQuality(h, {
          enabled: true,
          prioritizeResidential: true,
          preferredChecks: [],
        });
        const badges: string[] = [];
        if (h.ispType === 'residential') badges.push('家宽');
        if (h.isNativeIp) badges.push('原生');
        for (const id of ['openai', 'claude', 'gemini', 'netflix', 'disney', 'youtube']) {
          const c = h.checks[id];
          if (c?.ok && c.badge && !badges.includes(c.badge)) badges.push(c.badge);
        }
        idx[key] = [h.alive ? 1 : 0, score, badges.slice(0, 4)];
      }
      if (Object.keys(idx).length > 0) {
        healthIndex = idx;
      }
    }

    const templateName = plan.ir.meta.name.replace(/\*\//g, '* /');
    const payload = {
      baseFields,
      nodePipeline: plan.ir.nodePipeline,
      dns,
      sniffer,
      proxyGroups,
      ruleProviders,
      rules,
      listeners,
      subRules,
      ...(healthIndex ? { healthIndex } : {}),
    };

    const script = `/**
 * SubDeck Mihomo JS Override Script
 * Template: ${templateName}
 * Compatible with: Mihomo Party / Clash Verge Rev / OpenClash
 * Note: Reuses your client subscription's existing config.proxies without embedding node credentials.
 */

const SUBDECK_OVERRIDE = ${JSON.stringify(payload, null, 2)};

const INFO_NODE_REGEX = /剩余|流量|到期|过期|重置|官网|网址|订阅|套餐|Expire|Traffic|Reset|Data Left|Remain:/i;

function cleanClientProxies(config, pipeline) {
  if (!pipeline || !Array.isArray(config.proxies)) return;
  const filters = pipeline.filters || {};
  const rename = pipeline.rename || {};
  const dedup = pipeline.dedup || {};

  let list = config.proxies.filter((p) => p && typeof p.name === 'string');

  if (filters.excludeInfoNodes) {
    list = list.filter((p) => !INFO_NODE_REGEX.test(p.name));
  }
  if (Array.isArray(filters.excludeKeywords) && filters.excludeKeywords.length > 0) {
    const kws = filters.excludeKeywords.map((k) => String(k).toLowerCase()).filter(Boolean);
    list = list.filter((p) => !kws.some((k) => p.name.toLowerCase().includes(k)));
  }
  if (Array.isArray(filters.includeKeywords) && filters.includeKeywords.length > 0) {
    const kws = filters.includeKeywords.map((k) => String(k).toLowerCase()).filter(Boolean);
    list = list.filter((p) => kws.some((k) => p.name.toLowerCase().includes(k)));
  }
  if (Array.isArray(filters.protocolAllowlist) && filters.protocolAllowlist.length > 0) {
    const allow = new Set(filters.protocolAllowlist.map((t) => String(t).toLowerCase()));
    list = list.filter((p) => allow.has(String(p.type || '').toLowerCase()));
  }
  if (filters.advancedExcludeRegex) {
    try {
      const re = new RegExp(filters.advancedExcludeRegex, 'i');
      list = list.filter((p) => !re.test(p.name));
    } catch {}
  }
  if (filters.advancedIncludeRegex) {
    try {
      const re = new RegExp(filters.advancedIncludeRegex, 'i');
      list = list.filter((p) => re.test(p.name));
    } catch {}
  }

  // Rename replacements & whitespace normalization
  const replacements = Array.isArray(rename.replacements) ? rename.replacements : [];
  if (replacements.length > 0 || rename.normalizeWhitespace) {
    list = list.map((p) => {
      let nextName = p.name;
      for (const rep of replacements) {
        if (!rep || !rep.find) continue;
        if (rep.isRegex) {
          try {
            nextName = nextName.replace(new RegExp(rep.find, rep.caseInsensitive ? 'gi' : 'g'), rep.replace || '');
          } catch {}
        } else {
          nextName = nextName.split(rep.find).join(rep.replace || '');
        }
      }
      if (rename.normalizeWhitespace) {
        nextName = nextName.replace(/\s+/g, ' ').trim();
      }
      return nextName === p.name ? p : Object.assign({}, p, { name: nextName });
    });
  }

  // Node dedup
  if (dedup.enabled) {
    const seen = new Set();
    const out = [];
    const items = dedup.keep === 'last' ? [...list].reverse() : list;
    for (const p of items) {
      const key =
        dedup.strategy === 'name'
          ? p.name
          : dedup.strategy === 'server_port_type'
            ? p.server + ':' + p.port + ':' + p.type
            : p.server + ':' + p.port + ':' + p.type + ':' + (p.uuid || p.password || '');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(p);
    }
    list = dedup.keep === 'last' ? out.reverse() : out;
  }

  // Deduplicate duplicate display names
  if (rename.dedupNodeNames) {
    const counts = new Map();
    list = list.map((p) => {
      const c = (counts.get(p.name) || 0) + 1;
      counts.set(p.name, c);
      return c === 1 ? p : Object.assign({}, p, { name: p.name + ' #' + c });
    });
  }

  config.proxies = list;
}

function applyInlineHealth(config, healthIndex, pipeline) {
  if (!healthIndex || !Array.isArray(config.proxies) || config.proxies.length === 0) return;
  const keyOf = (p) => String(p.server || '').trim().toLowerCase() + ':' + p.port + ':' + String(p.type || '').toLowerCase();
  const scored = config.proxies.map((p, idx) => {
    const entry = healthIndex[keyOf(p)];
    return { p, idx, alive: entry ? entry[0] : 1, score: entry ? entry[1] : 10, badges: entry ? entry[2] : [] };
  });

  // Sort golden nodes to the top (stable tie-break by original index)
  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));

  // Only drop confirmed-dead nodes if >= 2 alive nodes remain (empty-guard)
  const aliveList = scored.filter((s) => s.alive === 1);
  const kept = aliveList.length >= 2 ? aliveList : scored;
  const appendBadges = pipeline && pipeline.rename && (pipeline.rename.preset === 'clean_badges' || pipeline.rename.preset === 'custom');

  config.proxies = kept.map((s) => {
    if (!appendBadges || !s.badges || s.badges.length === 0) return s.p;
    const missing = s.badges.filter((b) => !String(s.p.name || '').includes(b));
    if (missing.length === 0) return s.p;
    return Object.assign({}, s.p, { name: String(s.p.name) + ' · ' + missing.join(' ') });
  });
}

function main(config) {
  if (!config || typeof config !== 'object') return config;

  // 0. Clean client subscription proxies using template nodePipeline + inline quality dict
  cleanClientProxies(config, SUBDECK_OVERRIDE.nodePipeline);
  applyInlineHealth(config, SUBDECK_OVERRIDE.healthIndex, SUBDECK_OVERRIDE.nodePipeline);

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
