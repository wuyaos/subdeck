import type {
  CustomRule,
  CustomRuleType,
  DevicePlatform,
  PlatformFilter,
  PortBinding,
  ProxyGroupSpec,
  TargetRef,
} from '@subdeck/shared';

export const ANDROID_PKG_RE = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+){2,}$/i;
const WINDOWS_EXE_OR_PATH_RE = /(\.(exe|dll)$|^[a-zA-Z]:[\\/])/i;
const PROCESS_RULE_TYPES = new Set<CustomRuleType>([
  'PROCESS-NAME',
  'PROCESS-PATH',
  'PROCESS-PATH-REGEX',
]);

export function isProcessRuleType(type: CustomRuleType): boolean {
  return PROCESS_RULE_TYPES.has(type);
}

export function isAndroidPackageName(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || WINDOWS_EXE_OR_PATH_RE.test(trimmed)) return false;
  if (trimmed.includes('/') || trimmed.includes('\\')) return false;
  return ANDROID_PKG_RE.test(trimmed);
}

/**
 * Infer safe default `platforms` for a custom rule according to Section 4.1.B:
 * - Windows `.exe`/`.dll` or drive path -> `['desktop']`
 * - Android package name (`com.tencent.mm`) -> `['mobile']`
 * - Other process rules (`node`, `tailscaled`) -> `['desktop']` (never auto-enable router)
 * - Non-process rules -> `undefined` (all platforms)
 */
export function inferDefaultPlatforms(
  type: CustomRuleType,
  value: string,
): DevicePlatform[] | undefined {
  if (!isProcessRuleType(type)) return undefined;
  const trimmed = value.trim();
  if (WINDOWS_EXE_OR_PATH_RE.test(trimmed)) return ['desktop'];
  if (type === 'PROCESS-NAME' && isAndroidPackageName(trimmed)) return ['mobile'];
  return ['desktop'];
}

/**
 * Expand a `CustomRule`'s `value` and optional `values[]` into a deduplicated list of match values.
 */
export function expandCustomRuleValues(rule: CustomRule): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (v: string | undefined) => {
    const t = v?.trim();
    if (!t || seen.has(t)) return;
    seen.add(t);
    out.push(t);
  };
  if (rule.values && rule.values.length > 0) {
    for (const v of rule.values) push(v);
  }
  push(rule.value);
  return out;
}

export function getCustomRulePorts(rule: CustomRule): string[] {
  if (!rule.ports || rule.ports.length === 0) return ['main'];
  return rule.ports;
}

export function ruleAppliesToPort(rule: CustomRule, portId: string): boolean {
  return getCustomRulePorts(rule).includes(portId);
}

export function ruleValueAppliesToPlatform(
  rule: CustomRule,
  value: string,
  platform: PlatformFilter | undefined,
): boolean {
  if (!platform || platform === 'all' || platform === 'auto') return true;
  const effectivePlatforms =
    rule.platforms && rule.platforms.length > 0
      ? rule.platforms
      : inferDefaultPlatforms(rule.type, value);
  if (!effectivePlatforms || effectivePlatforms.length === 0) return true;
  return effectivePlatforms.includes(platform);
}

export function expandCustomRuleValuesForPlatform(
  rule: CustomRule,
  platform: PlatformFilter | undefined,
): string[] {
  return expandCustomRuleValues(rule).filter((val) =>
    ruleValueAppliesToPlatform(rule, val, platform),
  );
}

export function ruleAppliesToPlatform(
  rule: CustomRule,
  platform: PlatformFilter | undefined,
): boolean {
  if (!platform || platform === 'all' || platform === 'auto') return true;
  if (rule.platforms && rule.platforms.length > 0) {
    return rule.platforms.includes(platform);
  }
  const values = expandCustomRuleValues(rule);
  if (values.length === 0) {
    const effective = inferDefaultPlatforms(rule.type, rule.value);
    return !effective || effective.length === 0 || effective.includes(platform);
  }
  return values.some((val) => ruleValueAppliesToPlatform(rule, val, platform));
}

/**
 * Detect device platform from HTTP `User-Agent` when `platform=auto`.
 */
export function detectPlatformFromUserAgent(ua: string | null | undefined): PlatformFilter {
  if (!ua) return 'all';
  const lower = ua.toLowerCase();
  if (
    lower.includes('openclash') ||
    lower.includes('nikki') ||
    lower.includes('shellclash') ||
    lower.includes('shellcrash')
  ) {
    return 'router';
  }
  if (
    lower.includes('clashmetaforandroid') ||
    lower.includes('cmfa') ||
    lower.includes('sfa') ||
    lower.includes('shadowrocket') ||
    lower.includes('quantumult') ||
    lower.includes('loon') ||
    lower.includes('stash') ||
    lower.includes('sing-box-android') ||
    lower.includes('android') ||
    lower.includes('iphone') ||
    lower.includes('ipad')
  ) {
    return 'mobile';
  }
  if (
    lower.includes('mihomo-party') ||
    lower.includes('mihomo party') ||
    lower.includes('clash-party') ||
    lower.includes('clash party') ||
    lower.includes('clash-verge') ||
    lower.includes('clash verge') ||
    lower.includes('nyanpasu') ||
    lower.includes('flclash') ||
    lower.includes('mihomo')
  ) {
    return 'desktop';
  }
  return 'all';
}

export function resolveEffectivePlatform(
  platform: PlatformFilter | undefined,
  userAgent?: string | null,
): PlatformFilter {
  if (!platform || platform === 'all') return 'all';
  if (platform === 'auto') return detectPlatformFromUserAgent(userAgent);
  return platform;
}

/**
 * Resolve the target for a `CustomRule` when compiled into a secondary port (`PortBinding`).
 * Implements Section 4.1.C convention-over-configuration auto-routing:
 * 1. Explicit `rule.portTargets[binding.id]` wins.
 * 2. Builtin targets (`DIRECT` / `REJECT` / `REJECT_DROP`) pass through directly.
 * 3. Group targets try to find a matching port-scoped group (e.g. `ai` -> `port-17890-ai` / `17890-AI`),
 *    otherwise fall back to `binding.target` (e.g. `🎯 17890-代理`).
 */
export function resolvePortCustomRuleTarget(
  rule: CustomRule,
  binding: PortBinding,
  groups: readonly ProxyGroupSpec[],
): TargetRef {
  const explicit = rule.portTargets?.[binding.id];
  if (explicit) return explicit;
  if (rule.target.kind === 'builtin') return rule.target;

  const portStr = String(binding.port);
  const targetGroupId = rule.target.groupId;
  const srcGroup = groups.find((g) => g.id === targetGroupId);
  const srcIdLower = targetGroupId.toLowerCase();
  const srcNameLower = (srcGroup?.plainName ?? srcGroup?.name ?? srcIdLower).toLowerCase();

  // Direct port-scoped group match (e.g. port-17890-ai for ai, port-17890-scraper-jp for scraper-jp)
  const portScoped = groups.filter((g) => g.id.includes(portStr) || g.name.includes(portStr));

  if (portScoped.length > 0) {
    const exactIdMatch = portScoped.find(
      (g) => g.id.toLowerCase().endsWith(`-${srcIdLower}`) || g.id.toLowerCase() === srcIdLower,
    );
    if (exactIdMatch) return { kind: 'group', groupId: exactIdMatch.id };

    const roleKeywords: Array<{ match: RegExp; groupPattern: RegExp }> = [
      { match: /\bai\b/i, groupPattern: /\bai\b/i },
      { match: /刮削.*(日本|jp)/i, groupPattern: /刮削(?!nojp)|scraper-jp/i },
      { match: /刮削/i, groupPattern: /刮削nojp|scraper-nojp/i },
    ];
    for (const rk of roleKeywords) {
      if (rk.match.test(srcNameLower) || rk.match.test(srcIdLower)) {
        const hit = portScoped.find(
          (g) => rk.groupPattern.test(g.name) || rk.groupPattern.test(g.id),
        );
        if (hit) return { kind: 'group', groupId: hit.id };
      }
    }
  }

  // Fallback to the binding's default target (e.g. 17890-代理)
  return binding.target;
}

/**
 * Check if any enabled custom rule (after platform filtering) uses process matching.
 */
export function hasActiveProcessRules(
  customRules: readonly CustomRule[],
  platform: PlatformFilter | undefined,
): boolean {
  return customRules.some(
    (r) => r.enabled && isProcessRuleType(r.type) && ruleAppliesToPlatform(r, platform),
  );
}
