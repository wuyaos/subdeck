import {
  type CustomRule,
  type Diagnostic,
  type PlatformFilter,
  RULESET_CATALOG_BY_ID,
  type RuleSetBinding,
  type TargetRef,
} from '@subdeck/shared';
import { convertClashRulesetToSingbox } from '../../converters/clash-ruleset-to-singbox';
import type { ResolvedCompilePlan, ResolvedGroup } from '../../graph/types';
import { expandCustomRuleValuesForPlatform } from '../../rules/custom-rules';
import { parseExcludedItem, resolveExcludeBypassTarget } from '../../rules/pipeline-order';

export const MCX_SING_BASE = 'https://github.com/MetaCubeX/meta-rules-dat/raw/refs/heads/sing/geo';
const ANDROID_PKG_RE =
  /^(?:com|cn|org|net|io|me|tv|app|im|edu|gov|mil|biz|info|xyz|top)\.[a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+$/i;
const EXECUTABLE_EXT_RE = /\.(?:exe|dll|so|bin|dmg|msi|bat|cmd|ps1|sh)$/i;

export function isRejectGroup(group: ResolvedGroup | undefined): boolean {
  if (!group) return false;
  if (group.spec.id === 'ad-block') return true;
  const nonDirectBuiltins = group.members.filter(
    (m) => !(m.kind === 'builtin' && (m.target === 'REJECT' || m.target === 'REJECT_DROP')),
  );
  return nonDirectBuiltins.length === 0;
}

export function buildActionForTarget(
  target: TargetRef,
  groupById: ReadonlyMap<string, ResolvedGroup>,
): Record<string, unknown> {
  if (target.kind === 'builtin') {
    if (target.target === 'REJECT') return { action: 'reject' };
    if (target.target === 'REJECT_DROP') return { action: 'reject', method: 'drop' };
    return { action: 'route', outbound: 'direct' };
  }
  const grp = groupById.get(target.groupId);
  if (isRejectGroup(grp)) {
    return { action: 'reject' };
  }
  return {
    action: 'route',
    outbound: grp?.displayName ?? 'direct',
  };
}

export function compileCustomRuleToSingbox(
  rule: CustomRule,
  groupById: ReadonlyMap<string, ResolvedGroup>,
  ensureRuleSet: (tag: string, url: string, format: 'binary' | 'source') => void,
  diagnostics: Diagnostic[],
  platform: PlatformFilter | undefined,
  targetOverride?: TargetRef,
  inboundTag?: string,
): Record<string, unknown> | null {
  const actionFields = buildActionForTarget(targetOverride ?? rule.target, groupById);
  const inboundField = inboundTag ? { inbound: [inboundTag] } : {};
  const vals = expandCustomRuleValuesForPlatform(rule, platform);
  if (vals.length === 0) return null;

  switch (rule.type) {
    case 'DOMAIN':
      return { ...inboundField, domain: vals, ...actionFields };
    case 'DOMAIN-SUFFIX':
      return { ...inboundField, domain_suffix: vals, ...actionFields };
    case 'DOMAIN-KEYWORD':
      return { ...inboundField, domain_keyword: vals, ...actionFields };
    case 'DOMAIN-REGEX':
      return { ...inboundField, domain_regex: vals, ...actionFields };
    case 'IP-CIDR':
    case 'IP-CIDR6':
      return { ...inboundField, ip_cidr: vals, ...actionFields };
    case 'SRC-IP-CIDR':
      return { ...inboundField, source_ip_cidr: vals, ...actionFields };
    case 'DST-PORT': {
      const ports: number[] = [];
      const ranges: string[] = [];
      for (const v of vals) {
        const p = Number(v);
        if (Number.isInteger(p)) ports.push(p);
        else ranges.push(v.replace('-', ':'));
      }
      return {
        ...inboundField,
        ...(ports.length > 0 ? { port: ports } : {}),
        ...(ranges.length > 0 ? { port_range: ranges } : {}),
        ...actionFields,
      };
    }
    case 'SRC-PORT': {
      const ports: number[] = [];
      const ranges: string[] = [];
      for (const v of vals) {
        const p = Number(v);
        if (Number.isInteger(p)) ports.push(p);
        else ranges.push(v.replace('-', ':'));
      }
      return {
        ...inboundField,
        ...(ports.length > 0 ? { source_port: ports } : {}),
        ...(ranges.length > 0 ? { source_port_range: ranges } : {}),
        ...actionFields,
      };
    }
    case 'PROCESS-NAME': {
      const pkgs: string[] = [];
      const procs: string[] = [];
      for (const raw of vals) {
        const val = raw.trim();
        const isAndroidPkg = ANDROID_PKG_RE.test(val) && !EXECUTABLE_EXT_RE.test(val);
        if (isAndroidPkg) pkgs.push(val);
        else procs.push(val);
      }
      return {
        ...inboundField,
        ...(pkgs.length > 0 ? { package_name: pkgs } : {}),
        ...(procs.length > 0 ? { process_name: procs } : {}),
        ...actionFields,
      };
    }
    case 'PROCESS-PATH':
      return { ...inboundField, process_path: vals, ...actionFields };
    case 'PROCESS-PATH-REGEX':
      return { ...inboundField, process_path_regex: vals, ...actionFields };
    case 'GEOIP': {
      const code = (vals[0] ?? '').trim().toLowerCase();
      if (code === 'lan' || code === 'private') {
        return { ...inboundField, ip_is_private: true, ...actionFields };
      }
      const tag = `geoip-${code}`;
      ensureRuleSet(tag, `${MCX_SING_BASE}/geoip/${code}.srs`, 'binary');
      return { ...inboundField, rule_set: [tag], ...actionFields };
    }
    case 'GEOSITE': {
      const code = (vals[0] ?? '').trim().toLowerCase();
      const tag = `geosite-${code}`;
      ensureRuleSet(tag, `${MCX_SING_BASE}/geosite/${code}.srs`, 'binary');
      return { ...inboundField, rule_set: [tag], ...actionFields };
    }
    case 'URL-REGEX':
    case 'IP-ASN': {
      diagnostics.push({
        code: 'SINGBOX_RULE_UNSUPPORTED',
        severity: 'warn',
        stage: 'compile',
        entityType: 'rule',
        entityId: rule.id,
        message: `Skipped ${rule.type} rule "${rule.value}" (unsupported in Sing-box 1.12+ route rules).`,
      });
      return null;
    }
  }
}

export type EnsureFn = (
  tag: string,
  url: string,
  format: 'binary' | 'source',
  updateInterval?: string,
  downloadDetour?: string,
) => void;

export function compileExcludedItemToSingbox(
  rawItem: string,
  actionFields: Record<string, unknown>,
): Record<string, unknown> | null {
  const parsed = parseExcludedItem(rawItem);
  if (!parsed) return null;
  switch (parsed.type) {
    case 'DOMAIN':
      return { domain: [parsed.value], ...actionFields };
    case 'DOMAIN-SUFFIX':
      return { domain_suffix: [parsed.value], ...actionFields };
    case 'DOMAIN-KEYWORD':
      return { domain_keyword: [parsed.value], ...actionFields };
    case 'DOMAIN-REGEX':
      return { domain_regex: [parsed.value], ...actionFields };
    case 'IP-CIDR':
    case 'IP-CIDR6':
      return { ip_cidr: [parsed.value], ...actionFields };
  }
}

export function compileSingleSingboxRuleSet(
  rs: RuleSetBinding,
  plan: ResolvedCompilePlan,
  diagnostics: Diagnostic[],
  routeRules: Record<string, unknown>[],
  routeRuleSetsMap: Map<string, Record<string, unknown>>,
  ensureRemoteRuleSet: EnsureFn,
): void {
  const { groupById, publicBaseUrl, finalTarget } = plan;
  const cleanBaseUrl = publicBaseUrl ? publicBaseUrl.replace(/\/$/, '') : undefined;

  if (!rs.enabled) return;
  if (rs.catalogId === 'builtin-final' || rs.id === 'builtin-final') return;

  // Emit excludedItems bypass rules immediately BEFORE this rule-set
  if (rs.excludedItems && rs.excludedItems.length > 0) {
    const bypassAction = buildActionForTarget(
      resolveExcludeBypassTarget(rs, finalTarget),
      groupById,
    );
    for (const rawItem of rs.excludedItems) {
      const compiled = compileExcludedItemToSingbox(rawItem, bypassAction);
      if (compiled) routeRules.push(compiled);
    }
  }

  const actionFields =
    rs.category === 'adblock' &&
    rs.target.kind === 'group' &&
    isRejectGroup(groupById.get(rs.target.groupId))
      ? { action: 'reject' }
      : buildActionForTarget(rs.target, groupById);

  if (rs.catalogId === 'builtin-geoip-cn' || rs.id === 'builtin-geoip-cn') {
    const code = (rs.sources.builtinGeo?.code ?? 'CN').toLowerCase();
    const tag = `geoip-${code}`;
    ensureRemoteRuleSet(tag, `${MCX_SING_BASE}/geoip/${code}.srs`, 'binary');
    routeRules.push({ rule_set: [tag], ...actionFields });
    return;
  }

  if (
    rs.catalogId === 'acl-lan' ||
    (rs.sources.builtinGeo?.kind === 'geoip' && rs.sources.builtinGeo.code.toUpperCase() === 'LAN')
  ) {
    routeRules.push({ ip_is_private: true, ...actionFields });
    return;
  }

  if (rs.sources.singbox) {
    const sb = rs.sources.singbox;
    const detourName = sb.downloadDetourGroupId
      ? groupById.get(sb.downloadDetourGroupId)?.displayName
      : undefined;
    ensureRemoteRuleSet(rs.id, sb.url, sb.format, sb.updateInterval, detourName);
    routeRules.push({ rule_set: [rs.id], ...actionFields });
    return;
  }

  if (rs.useLiveConverter && cleanBaseUrl) {
    const slug = rs.catalogId || rs.id;
    ensureRemoteRuleSet(rs.id, `${cleanBaseUrl}/ruleset/${slug}.json`, 'source');
    routeRules.push({ rule_set: [rs.id], ...actionFields });
    return;
  }

  const approx = RULESET_CATALOG_BY_ID.get(rs.catalogId || rs.id)?.singboxApprox;
  if (approx) {
    ensureRemoteRuleSet(
      rs.id,
      approx.url,
      approx.format === 'binary' ? 'binary' : 'source',
      approx.updateInterval,
    );
    routeRules.push({ rule_set: [rs.id], ...actionFields });
    return;
  }

  if (rs.sources.inlineRules && rs.sources.inlineRules.length > 0) {
    const converted = convertClashRulesetToSingbox(rs.sources.inlineRules.join('\n'), 'text');
    if (converted.json.rules.length > 0) {
      routeRuleSetsMap.set(rs.id, {
        tag: rs.id,
        type: 'inline',
        rules: converted.json.rules,
      });
      routeRules.push({ rule_set: [rs.id], ...actionFields });
    }
    return;
  }

  diagnostics.push({
    code: 'SINGBOX_RULESET_MISSING',
    severity: 'warn',
    stage: 'compile',
    entityType: 'ruleset',
    entityId: rs.id,
    message: `Rule-set "${rs.name}" (${rs.id}) lacks a Sing-box source and live converter base URL; skipped.`,
  });
}

export function compileSingboxRuleSetRules(
  plan: ResolvedCompilePlan,
  diagnostics: Diagnostic[],
  routeRules: Record<string, unknown>[],
  routeRuleSetsMap: Map<string, Record<string, unknown>>,
  ensureRemoteRuleSet: EnsureFn,
): void {
  for (const rs of plan.ruleSets) {
    compileSingleSingboxRuleSet(
      rs,
      plan,
      diagnostics,
      routeRules,
      routeRuleSetsMap,
      ensureRemoteRuleSet,
    );
  }
}
