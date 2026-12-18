import { EXCLUDE_REMARKS, normalizeRenameStyle } from '@subdeck/shared';
import yaml from 'yaml';
import { scoreNodeQuality } from '../graph/matcher';
import type { ResolvedCompilePlan } from '../graph/types';
import { computeNodeHealthKey } from '../pipeline/dedup';
import { extractHealthBadges } from '../pipeline/rename';
import { mihomoCompiler } from './mihomo';
import type { CompileOutput, CompilerPlugin } from './types';

const REGION_MIHOMO_REGEX: Readonly<Record<string, string>> = {
  HK: '🇭🇰|香港|\\bHKG?\\b',
  TW: '🇹🇼|台湾|台灣|\\bTWN?\\b',
  JP: '🇯🇵|日本|东京|大阪|\\bJPN?\\b',
  SG: '🇸🇬|新加坡|狮城|獅城|\\bSGP?\\b',
  US: '🇺🇸|美国|美國|洛杉矶|圣何塞|硅谷|\\bUSA?\\b',
  CN: '🇨🇳|中国|中國|回国|回國|\\bCHN\\b|\\bCN\\b',
  MO: '🇲🇴|澳门|澳門|\\bMAC\\b|\\bMO\\b',
  KR: '🇰🇷|韩国|韓國|首尔|\\bKOR?\\b|\\bKR\\b',
  GB: '🇬🇧|英国|英國|伦敦|\\bGBR?\\b|\\bUK\\b|\\bGB\\b',
  DE: '🇩🇪|德国|德國|法兰克福|\\bDEU?\\b|\\bDE\\b',
  FR: '🇫🇷|法国|法國|巴黎|\\bFRA?\\b|\\bFR\\b',
  CA: '🇨🇦|加拿大|温哥华|多伦多|\\bCAN?\\b|\\bCA\\b',
  AU: '🇦🇺|澳大利亚|澳洲|悉尼|\\bAUS?\\b|\\bAU\\b',
  NL: '🇳🇱|荷兰|荷蘭|阿姆斯特丹|\\bNLD?\\b|\\bNL\\b',
  IN: '🇮🇳|印度|孟买|\\bIND\\b',
  RU: '🇷🇺|俄罗斯|俄羅斯|\\bRUS\\b|\\bRU\\b',
  BY: '🇧🇾|白俄罗斯|白俄羅斯|\\bBLR\\b|\\bBY\\b',
  KP: '🇰🇵|朝鲜|朝鮮|\\bPRK\\b|\\bKP\\b',
  IR: '🇮🇷|伊朗|\\bIRN\\b|\\bIR\\b',
};

const MAJOR_REGION_CODES = ['CN', 'HK', 'MO', 'TW', 'SG', 'JP', 'US'] as const;

function escapeRegexLiteral(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function expandRegionCodesToRegex(codes: readonly string[]): string[] {
  const parts: string[] = [];
  for (const raw of codes) {
    const code = raw.trim().toUpperCase();
    if (!code || code === 'OTHER') continue;
    parts.push(REGION_MIHOMO_REGEX[code] ?? `\\b${escapeRegexLiteral(code)}\\b`);
  }
  return parts;
}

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
      const includeFacets: string[] = [];
      const hasOtherRegion = matcher.regions.some((r) => r.trim().toUpperCase() === 'OTHER');
      const regionPatterns = expandRegionCodesToRegex(matcher.regions);
      if (matcher.rawRegex) includeFacets.push(matcher.rawRegex);
      if (regionPatterns.length > 0 && !hasOtherRegion) {
        includeFacets.push(regionPatterns.join('|'));
      }
      const kwPatterns = matcher.keywords
        .map((k) => k.trim())
        .filter(Boolean)
        .map(escapeRegexLiteral);
      if (kwPatterns.length > 0) includeFacets.push(kwPatterns.join('|'));

      entry.filter =
        includeFacets.length === 0
          ? '.*'
          : includeFacets.length === 1
            ? includeFacets[0]
            : includeFacets.map((f) => `(?=.*(?:${f}))`).join('') + '.*';

      const excludeParts: string[] = [];
      if (matcher.rawExcludeRegex) excludeParts.push(matcher.rawExcludeRegex);
      if (hasOtherRegion && regionPatterns.length === 0) {
        excludeParts.push(...expandRegionCodesToRegex(MAJOR_REGION_CODES));
      }
      if (matcher.excludeRegions.length > 0) {
        excludeParts.push(...expandRegionCodesToRegex(matcher.excludeRegions));
      }
      const exKwPatterns = matcher.excludeKeywords
        .map((k) => k.trim())
        .filter(Boolean)
        .map(escapeRegexLiteral);
      if (exKwPatterns.length > 0) excludeParts.push(exKwPatterns.join('|'));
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
    // Index both inputNodes (including probed dead/deduped nodes) and resolved plan.nodes so client-side
    // global cleaning can enforce stripDeadNodes and exit-IP dedup faithfully.
    const useGlobalCleaning = plan.cleaningSource === 'global' && Boolean(plan.cleaningConfig);
    const canonicalStyle = plan.cleaningConfig
      ? normalizeRenameStyle(plan.cleaningConfig.renameStyle)
      : undefined;

    let healthIndex:
      | Record<string, [number, number, string[], string | null, string | null]>
      | undefined;
    if (plan.nodeHealthMap && plan.nodeHealthMap.size > 0) {
      const idx: Record<string, [number, number, string[], string | null, string | null]> = {};
      const sourceNodes =
        plan.inputNodes && plan.inputNodes.length > 0 ? plan.inputNodes : plan.nodes;
      for (const node of sourceNodes) {
        const h = plan.nodeHealthMap.get(computeNodeHealthKey(node));
        if (!h) continue;
        const key = `${node.server.trim().toLowerCase()}:${node.port}:${node.protocol}`;
        const score = scoreNodeQuality(h, {
          enabled: true,
          prioritizeResidential: true,
          preferredChecks: [],
        });
        const badgeMode = useGlobalCleaning ? (canonicalStyle ?? 'ai_focused') : 'legacy_clean';
        const extracted = extractHealthBadges(h, {
          mode: badgeMode,
          nominalRegion: node.meta?.detectedRegion,
          maxStreamBadges: 4,
        });
        const badges =
          badgeMode === 'ai_focused'
            ? [...extracted.ipAttrTags, ...extracted.aiBadges, ...extracted.riskTags]
            : badgeMode === 'geek_full' || badgeMode === 'legacy_clean'
              ? [
                  ...extracted.ipAttrTags,
                  ...extracted.aiBadges,
                  ...extracted.streamBadges,
                  ...extracted.riskTags,
                  ...extracted.driftTags,
                ]
              : [];
        idx[key] = [
          h.alive ? 1 : 0,
          score,
          badges,
          h.exitIp?.trim().toLowerCase() || null,
          h.exitRegion?.trim().toUpperCase() || null,
        ];
      }
      if (Object.keys(idx).length > 0) {
        healthIndex = idx;
      }
    }

    const templateName = plan.ir.meta.name.replace(/\*\//g, '* /');
    const payload = {
      cleaningSource: plan.cleaningSource,
      ...(useGlobalCleaning
        ? { cleaningConfig: plan.cleaningConfig }
        : { nodePipeline: plan.ir.nodePipeline }),
      baseFields,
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
 * Cleaning Source: ${plan.cleaningSource}
 * Compatible with: Mihomo Party / Clash Verge Rev / OpenClash
 * Note: Reuses your client subscription's existing config.proxies without embedding node credentials.
 */

const SUBDECK_OVERRIDE = ${JSON.stringify(payload, null, 2)};

const INFO_NODE_REGEX = new RegExp(${JSON.stringify(EXCLUDE_REMARKS.pattern)}, ${JSON.stringify(EXCLUDE_REMARKS.flags)});
const MULTIPLIER_SUFFIX_RE = /(?<![a-zA-Z0-9.])(\\d+(?:\\.\\d+)?)\\s*(?:[xX×]|倍)(?![a-zA-Z0-9])/;
const MULTIPLIER_PREFIX_RE = /(?<![a-zA-Z0-9])[xX×]\\s*(\\d+(?:\\.\\d+)?)(?![a-zA-Z0-9.])/;
const FLAG_EMOJI_RE = /[\\u{1F1E6}-\\u{1F1FF}]{2}/u;
const REGION_TOKEN_RULES = [
  ['HK', /香港|\\bHKG?\\b/i],
  ['TW', /台湾|台灣|\\bTWN?\\b/i],
  ['JP', /日本|东京|大阪|\\bJPN?\\b/i],
  ['SG', /新加坡|狮城|獅城|\\bSGP?\\b/i],
  ['US', /美国|美國|洛杉矶|圣何塞|硅谷|\\bUSA?\\b/i],
  ['KR', /韩国|韓國|首尔|\\bKOR?\\b|\\bKR\\b/i],
  ['GB', /英国|英國|伦敦|\\bGBR?\\b|\\bUK\\b|\\bGB\\b/i],
  ['DE', /德国|德國|法兰克福|\\bDEU?\\b|\\bDE\\b/i],
  ['FR', /法国|法國|巴黎|\\bFRA?\\b|\\bFR\\b/i],
  ['CA', /加拿大|温哥华|多伦多|\\bCAN?\\b|\\bCA\\b/i],
  ['AU', /澳大利亚|澳洲|悉尼|\\bAUS?\\b|\\bAU\\b/i],
  ['NL', /荷兰|荷蘭|阿姆斯特丹|\\bNLD?\\b|\\bNL\\b/i],
  ['IN', /印度|孟买|\\bIND\\b/i],
];

function detectMultiplier(name) {
  const m1 = String(name || '').match(MULTIPLIER_SUFFIX_RE);
  if (m1) {
    const val = Number(m1[1]);
    if (Number.isFinite(val) && val > 0) return val;
  }
  const m2 = String(name || '').match(MULTIPLIER_PREFIX_RE);
  if (m2) {
    const val = Number(m2[1]);
    if (Number.isFinite(val) && val > 0) return val;
  }
  return undefined;
}

function detectProxyRegion(name, healthEntry) {
  const text = String(name || '');
  const flagMatch = text.match(FLAG_EMOJI_RE);
  if (flagMatch) {
    const cps = Array.from(flagMatch[0], (ch) => ch.codePointAt(0) - 0x1f1e6 + 65);
    if (cps.length === 2 && cps.every((c) => c >= 65 && c <= 90)) {
      const code = String.fromCharCode(cps[0], cps[1]);
      return code === 'UM' ? 'US' : code;
    }
  }
  for (let i = 0; i < REGION_TOKEN_RULES.length; i += 1) {
    if (REGION_TOKEN_RULES[i][1].test(text)) return REGION_TOKEN_RULES[i][0];
  }
  if (healthEntry && typeof healthEntry[4] === 'string' && healthEntry[4]) {
    return healthEntry[4].toUpperCase();
  }
  return '';
}

function proxyHealthKey(p) {
  return String(p.server || '').trim().toLowerCase() + ':' + p.port + ':' + String(p.type || '').toLowerCase();
}

function disambiguateNames(list) {
  const counts = new Map();
  return list.map((p) => {
    const c = (counts.get(p.name) || 0) + 1;
    counts.set(p.name, c);
    return c === 1 ? p : Object.assign({}, p, { name: p.name + ' #' + c });
  });
}

function cleanClientProxiesGlobal(config, cfg, healthIndex) {
  if (!cfg || !Array.isArray(config.proxies)) return;
  let list = config.proxies.filter((p) => p && typeof p.name === 'string');

  // 1. Strip info / pseudo nodes (preserve canonical SubDeck [sourceLabel] tags on re-override)
  if (cfg.stripInfoNodes) {
    const CANONICAL_SRC_RE = /^([\\u{1F1E6}-\\u{1F1FF}]{2}\\s+\\S+\\s+\\d{2,})\\s+\\[[^\\]]+\\]/u;
    list = list.filter((p) => !INFO_NODE_REGEX.test(String(p.name || '').replace(CANONICAL_SRC_RE, '$1')));
  }

  // 2. Multiplier cap (maxRate > 0; unlabeled nodes default to 1x)
  if (typeof cfg.maxRate === 'number' && cfg.maxRate > 0) {
    list = list.filter((p) => {
      const mult = detectMultiplier(p.name) ?? 1;
      return mult <= cfg.maxRate;
    });
  }

  // 3. Region allowlist
  if (Array.isArray(cfg.regions) && cfg.regions.length > 0) {
    const allow = new Set(cfg.regions.map((r) => String(r).trim().toUpperCase()).filter(Boolean));
    if (allow.size > 0) {
      list = list.filter((p) => {
        const entry = healthIndex ? healthIndex[proxyHealthKey(p)] : undefined;
        const region = detectProxyRegion(p.name, entry);
        return Boolean(region && allow.has(region));
      });
    }
  }

  // 4. Strip confirmed dead nodes (with empty-guard so client never ends up with 0 proxies when healthIndex lags)
  if (cfg.stripDeadNodes && healthIndex) {
    const aliveOnly = list.filter((p) => {
      const entry = healthIndex[proxyHealthKey(p)];
      return !entry || entry[0] === 1;
    });
    if (aliveOnly.length > 0) {
      list = aliveOnly;
    }
  }

  // 5. Sort golden nodes to the top BEFORE exit-IP dedup so higher-quality nodes win collisions
  if (healthIndex && list.length > 1) {
    const scored = list.map((p, idx) => {
      const entry = healthIndex[proxyHealthKey(p)];
      return { p, idx, score: entry ? entry[1] : 10, badges: entry ? entry[2] : [] };
    });
    scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));
    list = scored.map((s) => s.p);
  }

  // 6. Exit-IP deduplication (unprobed / null exitIp falls back to server:port:type and never collides)
  if (cfg.dedupIp && list.length > 1) {
    const seen = new Set();
    const out = [];
    for (const p of list) {
      const entry = healthIndex ? healthIndex[proxyHealthKey(p)] : undefined;
      const exitIp = entry && typeof entry[3] === 'string' && entry[3] ? entry[3] : '';
      const key = exitIp ? 'exit:' + exitIp : 'endpoint:' + proxyHealthKey(p);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(p);
    }
    list = out;
  }

  // 7. Naming style alignment (raw | standard | ai_focused | geek_full; legacy minimal/region_quality normalized)
  const rawStyle = cfg.renameStyle || 'ai_focused';
  const style =
    rawStyle === 'minimal' ? 'standard' : rawStyle === 'region_quality' ? 'ai_focused' : rawStyle;
  if (style !== 'raw') {
    list = list.map((p) => {
      let nextName = String(p.name || '').replace(/\\s+/g, ' ').trim();
      if ((style === 'ai_focused' || style === 'geek_full') && healthIndex) {
        const entry = healthIndex[proxyHealthKey(p)];
        const badges = entry && Array.isArray(entry[2]) ? entry[2] : [];
        const missing = badges.filter((b) => !nextName.includes(b));
        if (missing.length > 0) {
          nextName = nextName + ' | ' + missing.join(' ');
        }
      }
      return nextName === p.name ? p : Object.assign({}, p, { name: nextName });
    });
  }

  config.proxies = disambiguateNames(list);
}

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
        nextName = nextName.replace(/\\s+/g, ' ').trim();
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
    list = disambiguateNames(list);
  }

  config.proxies = list;
}

function applyInlineHealth(config, healthIndex, pipeline) {
  if (!healthIndex || !Array.isArray(config.proxies) || config.proxies.length === 0) return;
  const scored = config.proxies.map((p, idx) => {
    const entry = healthIndex[proxyHealthKey(p)];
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

  // 0. Clean client subscription proxies using global cleaningConfig (V3) or legacy template nodePipeline
  if (SUBDECK_OVERRIDE.cleaningSource === 'global' && SUBDECK_OVERRIDE.cleaningConfig) {
    cleanClientProxiesGlobal(config, SUBDECK_OVERRIDE.cleaningConfig, SUBDECK_OVERRIDE.healthIndex);
  } else {
    cleanClientProxies(config, SUBDECK_OVERRIDE.nodePipeline);
    applyInlineHealth(config, SUBDECK_OVERRIDE.healthIndex, SUBDECK_OVERRIDE.nodePipeline);
  }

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
