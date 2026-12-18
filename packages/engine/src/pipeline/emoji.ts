import { type NodePipeline, REGION_EMOJI_TABLE, SPECIAL_EMOJI_RULES } from '@subdeck/shared';

interface CompiledRegion {
  readonly flag: string;
  readonly allowCN: boolean;
  readonly zhRelayRe: RegExp;
  readonly zhPlainRe: RegExp;
  readonly enRe: RegExp;
}

interface CompiledSpecialRule {
  readonly id: string;
  readonly tier: 0 | '2b' | 4 | 5 | 6;
  readonly re: RegExp;
  readonly emoji: string;
}

const ANY_FLAG_RE = /[\u{1F1E6}-\u{1F1FF}]{2}/u;
const NON_CN_FLAG_RE = /(?!🇨🇳)[\u{1F1E6}-\u{1F1FF}]{2}/u;
const ALL_FLAGS_GLOBAL_RE = /[\u{1F1E6}-\u{1F1FF}]{2}/gu;

const COMPILED_REGIONS: readonly CompiledRegion[] = REGION_EMOJI_TABLE.map((entry) => ({
  flag: entry.flag,
  allowCN: Boolean(entry.allowCN),
  zhRelayRe: new RegExp(`(?:${entry.zh})(?!中[轉转])`, 'gu'),
  zhPlainRe: new RegExp(`(?:${entry.zh})`, 'u'),
  enRe: new RegExp(`(?:${entry.en})`, 'giu'),
}));

const COMPILED_SPECIAL: readonly CompiledSpecialRule[] = SPECIAL_EMOJI_RULES.map((rule) => ({
  id: rule.id,
  tier: rule.tier,
  re: new RegExp(rule.pattern, rule.flags),
  emoji: rule.emoji,
}));

const TIER_0_RULES = COMPILED_SPECIAL.filter((r) => r.tier === 0);
const TIER_2B_RULES = COMPILED_SPECIAL.filter((r) => r.tier === '2b');
const TIER_4_RULES = COMPILED_SPECIAL.filter((r) => r.tier === 4);
const TIER_5_RULES = COMPILED_SPECIAL.filter((r) => r.tier === 5);
const TIER_6_RULES = COMPILED_SPECIAL.filter((r) => r.tier === 6);

interface MatchSpan {
  start: number;
  end: number;
}

function findRightmostMatch(name: string, re: RegExp): MatchSpan | null {
  re.lastIndex = 0;
  let last: MatchSpan | null = null;
  for (;;) {
    const m = re.exec(name);
    if (m === null) break;
    last = { start: m.index, end: m.index + m[0].length };
    if (m[0].length === 0) {
      re.lastIndex += 1;
    }
  }
  return last;
}

function runRightmostCascade(
  name: string,
  hasAnyFlag: boolean,
  getRe: (region: CompiledRegion) => RegExp,
): string | null {
  const n = COMPILED_REGIONS.length;
  const maxMatches: (MatchSpan | null)[] = new Array(n);

  for (let j = 0; j < n; j += 1) {
    const region = COMPILED_REGIONS[j];
    if (region) maxMatches[j] = findRightmostMatch(name, getRe(region));
  }

  for (let i = 0; i < n; i += 1) {
    const entry = COMPILED_REGIONS[i];
    if (!entry) continue;
    if (hasAnyFlag && !entry.allowCN) continue;
    const span = maxMatches[i];
    if (!span) continue;

    let blocked = false;
    for (let j = i + 1; j < n; j += 1) {
      const later = maxMatches[j];
      if (later && later.start >= span.end) {
        blocked = true;
        break;
      }
    }
    if (!blocked) {
      return entry.flag;
    }
  }

  return null;
}

/**
 * O(N) compact evaluator mathematically equivalent to the 364 OpenClash-Rules `emoji=` rules.
 * Returns the matched emoji/flag string, or `null` if no rule matches.
 */
export function matchBuiltinEmoji(name: string): string | null {
  const hasAnyFlag = ANY_FLAG_RE.test(name);
  const hasNonCNFlag = NON_CN_FLAG_RE.test(name);

  if (hasNonCNFlag) {
    return null;
  }

  // Tier 0: Info prefix (guarded against any flag)
  if (!hasAnyFlag) {
    for (const rule of TIER_0_RULES) {
      if (rule.re.test(name)) {
        return rule.emoji;
      }
    }
  }

  // Tier 1: ZH exit-region rightmost cascade with (?!中[轉转]) relay guard
  const tier1 = runRightmostCascade(name, hasAnyFlag, (r) => r.zhRelayRe);
  if (tier1) return tier1;

  // Tier 2a: ZH fallback (no relay guard, no cascade)
  for (const region of COMPILED_REGIONS) {
    if (hasAnyFlag && !region.allowCN) continue;
    if (region.zhPlainRe.test(name)) {
      return region.flag;
    }
  }

  // Tier 2b: Single-char ZH shorthand
  for (const rule of TIER_2B_RULES) {
    if (rule.re.test(name)) {
      return rule.emoji;
    }
  }

  // Tier 3: EN/ISO/ISP exit-region rightmost cascade
  const tier3 = runRightmostCascade(name, hasAnyFlag, (r) => r.enRe);
  if (tier3) return tier3;

  // Tier 4: Single-letter start-anchored (h/t/j)
  if (!hasAnyFlag) {
    for (const rule of TIER_4_RULES) {
      if (rule.re.test(name)) {
        return rule.emoji;
      }
    }
  }

  // Tier 5: China Mainland fallback
  if (!hasAnyFlag) {
    for (const rule of TIER_5_RULES) {
      if (rule.re.test(name)) {
        return rule.emoji;
      }
    }
  }

  // Tier 6: Info fallback (guarded against flags AND existing ℹ)
  if (!hasAnyFlag && !name.includes('ℹ')) {
    for (const rule of TIER_6_RULES) {
      if (rule.re.test(name)) {
        return rule.emoji;
      }
    }
  }

  return null;
}

/**
 * Evaluate custom user emoji rules followed by the built-in 364-rule evaluator (if enabled).
 */
export function evaluateEmojiTag(
  name: string,
  config: NodePipeline['rename']['emojiTagging'],
): string | null {
  for (const custom of config.customRules) {
    try {
      const pattern = custom.pattern.replace(/\[🇦-🇿\]/g, '[\\u{1F1E6}-\\u{1F1FF}]');
      const re = new RegExp(pattern, custom.flags);
      if (re.test(name)) {
        return custom.emoji;
      }
    } catch {
      // Ignore malformed custom regex
    }
  }

  if (config.useBuiltin364Rules) {
    return matchBuiltinEmoji(name);
  }

  return null;
}

/**
 * Convert a 2-codepoint regional indicator flag emoji (`🇭🇰`, `🇺🇸`, `🇺🇲`) into ISO-3166-1 alpha-2 (`HK`, `US`).
 */
export function flagEmojiToIso2(flag: string): string | undefined {
  const cps = Array.from(flag).map((ch) => ch.codePointAt(0) ?? 0);
  const [cp0, cp1] = cps;
  if (
    cps.length === 2 &&
    cp0 !== undefined &&
    cp1 !== undefined &&
    cp0 >= 0x1f1e6 &&
    cp0 <= 0x1f1ff &&
    cp1 >= 0x1f1e6 &&
    cp1 <= 0x1f1ff
  ) {
    const code = String.fromCharCode(cp0 - 0x1f1e6 + 65, cp1 - 0x1f1e6 + 65);
    return code === 'UM' ? 'US' : code;
  }
  return undefined;
}

/**
 * Detect ISO-2 region code for a node name from existing flags or the built-in emoji rules.
 * Mirrors OpenClash-Rules exit-region priority (e.g., `🇨🇳 香港` -> `HK`).
 */
export function detectNodeRegion(name: string): string | undefined {
  const matchedEmoji = matchBuiltinEmoji(name);
  if (matchedEmoji && matchedEmoji !== 'ℹ') {
    return flagEmojiToIso2(matchedEmoji);
  }

  const flags = name.match(ALL_FLAGS_GLOBAL_RE);
  if (flags && flags.length > 0) {
    // If 🇨🇳 appears alongside HK/TW/MO flag, prefer the non-CN SAR/region flag
    const nonCn = flags.find((f) => f !== '🇨🇳');
    const chosen = nonCn ?? flags[0];
    return chosen ? flagEmojiToIso2(chosen) : undefined;
  }

  return undefined;
}
