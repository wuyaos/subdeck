import type { NodePipeline } from '@subdeck/shared';

const LEADING_SOURCE_PREFIX_RE = /^(\[[^\]\r\n]+\]\s*)/;
const LEADING_DASH_PREFIX_RE = /^([^-\r\n]+?\s+-\s+)/;
const FLAG_SEQ_RE = /[\u{1F1E6}-\u{1F1FF}]{2}/gu;
const EMOJI_STRIP_RE = /[\u{1F1E6}-\u{1F1FF}]{2}|\p{Extended_Pictographic}|\uFE0F|\u200D/gu;

/**
 * Extract an optional `[Source] ` prefix (or `Source - ` prefix) so flag-fronting
 * and emoji tagging preserve the source tag at the very front of the node name.
 */
export function splitSourcePrefix(name: string): { prefix: string; body: string } {
  const bracketMatch = name.match(LEADING_SOURCE_PREFIX_RE);
  if (bracketMatch) {
    const prefix = bracketMatch[1]!;
    return { prefix, body: name.slice(prefix.length) };
  }
  return { prefix: '', body: name };
}

/**
 * Strip old pictographic/flag emojis from the node body while keeping any `[Source] ` prefix.
 */
export function stripOldEmojis(name: string): string {
  const { prefix, body } = splitSourcePrefix(name);
  const cleaned = body
    .replace(EMOJI_STRIP_RE, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return prefix ? `${prefix}${cleaned}` : cleaned;
}

/**
 * Move the first regional indicator flag pair in the node body right after `[Source] `,
 * collapsing any resulting double spaces.
 * Example: `[AirportA] 香港 🇭🇰 01` -> `[AirportA] 🇭🇰 香港 01`.
 */
export function applyFlagFronting(name: string): string {
  const { prefix, body } = splitSourcePrefix(name);
  // Already starts with a regional flag pair
  if (/^[\u{1F1E6}-\u{1F1FF}]{2}/u.test(body)) {
    return `${prefix}${body.replace(/\s{2,}/g, ' ').trim()}`;
  }

  const flagMatch = body.match(/([\u{1F1E6}-\u{1F1FF}]{2})/u);
  if (!flagMatch || flagMatch.index === undefined) {
    return name;
  }

  const flag = flagMatch[1]!;
  const before = body.slice(0, flagMatch.index);
  const after = body.slice(flagMatch.index + flag.length);
  const combined = `${flag} ${before}${after}`.replace(/\s{2,}/g, ' ').trim();
  return prefix ? `${prefix}${combined}` : combined;
}

/**
 * Apply source prefixing according to `NodePipeline.rename.sourcePrefix`.
 */
export function applySourcePrefix(
  name: string,
  meta: { sourceName?: string; prefixTag?: string | null } | undefined,
  config: NodePipeline['rename']['sourcePrefix'],
): string {
  if (!config.enabled || config.format === 'none' || !meta) {
    return name;
  }
  const tag = (meta.prefixTag || meta.sourceName || '').trim();
  if (!tag) return name;

  if (config.format === 'bracket') {
    const expected = `[${tag}]`;
    if (name.startsWith(expected)) return name;
    return `${expected} ${name}`;
  }
  if (config.format === 'dash') {
    const expected = `${tag} - `;
    if (name.startsWith(expected)) return name;
    return `${expected}${name}`;
  }
  return name;
}

/**
 * Insert an emoji tag right after `[Source] ` (or `Source - ` if no bracket),
 * avoiding duplicate insertion if the body already begins with that exact emoji.
 */
export function insertEmojiAfterPrefix(name: string, emoji: string): string {
  const bracketMatch = name.match(LEADING_SOURCE_PREFIX_RE);
  if (bracketMatch) {
    const prefix = bracketMatch[1]!;
    const body = name.slice(prefix.length).trimStart();
    if (body.startsWith(emoji)) {
      return `${prefix.trimEnd()} ${body}`;
    }
    return `${prefix.trimEnd()} ${emoji} ${body}`;
  }

  const dashMatch = name.match(LEADING_DASH_PREFIX_RE);
  if (dashMatch) {
    const prefix = dashMatch[1]!;
    const body = name.slice(prefix.length).trimStart();
    if (body.startsWith(emoji)) {
      return `${prefix}${body}`;
    }
    return `${prefix}${emoji} ${body}`;
  }

  if (name.startsWith(emoji)) {
    return name;
  }
  return `${emoji} ${name}`;
}

export function applyStringReplacements(
  name: string,
  replacements: NodePipeline['rename']['replacements'],
): string {
  let out = name;
  for (const rule of replacements) {
    if (!rule.find) continue;
    if (rule.isRegex) {
      try {
        const flags = rule.caseInsensitive ? 'giu' : 'gu';
        const pattern = rule.find.replace(/\[🇦-🇿\]/g, '[\\u{1F1E6}-\\u{1F1FF}]');
        const re = new RegExp(pattern, flags);
        out = out.replace(re, rule.replace);
      } catch {
        // Ignore invalid user regex during live typing
      }
    } else if (rule.caseInsensitive) {
      const escaped = rule.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(escaped, 'giu'), rule.replace);
    } else {
      out = out.split(rule.find).join(rule.replace);
    }
  }
  return out;
}

export function normalizeNodeWhitespace(name: string): string {
  return name.replace(/\s{2,}/g, ' ').trim();
}

export function disambiguateNodeNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  const out: string[] = [];

  for (const raw of names) {
    const base = raw.trim() || 'Node';
    if (!used.has(base)) {
      used.add(base);
      out.push(base);
      continue;
    }
    let counter = 2;
    while (true) {
      const suffix = counter < 10 ? `0${counter}` : `${counter}`;
      const candidate = `${base} ${suffix}`;
      if (!used.has(candidate)) {
        used.add(candidate);
        out.push(candidate);
        break;
      }
      counter += 1;
    }
  }

  return out;
}

export function hasRegionalFlag(name: string): boolean {
  FLAG_SEQ_RE.lastIndex = 0;
  return FLAG_SEQ_RE.test(name);
}

const REGION_ZH_LABELS: Record<string, string> = {
  HK: '香港',
  TW: '台湾',
  JP: '日本',
  SG: '狮城',
  US: '美国',
  CN: '中国',
  MO: '澳门',
  KR: '韩国',
  GB: '英国',
  DE: '德国',
  FR: '法国',
  NL: '荷兰',
  CA: '加拿大',
  AU: '澳大利亚',
  RU: '俄罗斯',
  IN: '印度',
  TR: '土耳其',
  AR: '阿根廷',
  BR: '巴西',
  MY: '马来',
  TH: '泰国',
  VN: '越南',
  PH: '菲律宾',
  ID: '印尼',
  IT: '意大利',
  ES: '西班牙',
  CH: '瑞士',
  SE: '瑞典',
  NO: '挪威',
  FI: '芬兰',
  PL: '波兰',
  AE: '阿联酋',
  ZA: '南非',
};

const LINE_TAG_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\bIEPL\b/i, label: 'IEPL' },
  { re: /\bIPLC\b/i, label: 'IPLC' },
  { re: /专线/, label: '专线' },
  { re: /\bBGP\b/i, label: 'BGP' },
  { re: /家宽|住宅|ISP/i, label: '家宽' },
  { re: /原生/, label: '原生' },
  { re: /游戏|GAME/i, label: '游戏' },
  { re: /直连/, label: '直连' },
];

/**
 * Extract high-value line quality tags (IEPL / IPLC / 专线 / BGP / 家宽 / 原生 / 游戏 / 直连)
 * from the raw node name.
 */
export function extractLineTags(rawName: string): string[] {
  const tags: string[] = [];
  for (const { re, label } of LINE_TAG_PATTERNS) {
    if (re.test(rawName) && !tags.includes(label)) {
      tags.push(label);
    }
  }
  return tags;
}

/**
 * Convert an ISO-3166 alpha-2 code (e.g. `JP`) to its regional flag emoji (`🇯🇵`).
 */
export function iso2ToFlagEmoji(iso2: string | undefined): string {
  if (!iso2 || iso2.length !== 2) return '🌐';
  const upper = iso2.toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper)) return '🌐';
  const base = 0x1f1e6;
  return String.fromCodePoint(base + (upper.charCodeAt(0) - 65), base + (upper.charCodeAt(1) - 65));
}

export function regionCodeToLabel(iso2: string | undefined): string {
  if (!iso2) return '其他';
  const upper = iso2.toUpperCase();
  return REGION_ZH_LABELS[upper] ?? upper;
}

export interface CleanBadgeNameInput {
  rawName: string;
  regionCode?: string;
  flagEmoji?: string;
  sourceLabel?: string;
  slotIndex: number;
  multiplier?: number;
  lineTags?: string[];
  unlockBadges?: string[];
  isManual?: boolean;
  config: NonNullable<NodePipeline['rename']['cleanBadges']>;
  isSingleSource: boolean;
  preset: 'clean_badges' | 'custom';
}

/**
 * Build a stable, clean node name following Section 4.3 Name Stability Contract:
 * - No volatile ms / speed / fraud% numbers
 * - Stable slot index per `(sourceId, region)`
 * - Manual node original name preservation
 * - ` · ` separator, safe across Mihomo / Sing-box / Surge / Loon / QX
 */
export function buildCleanBadgeName(input: CleanBadgeNameInput): string {
  const { config, preset } = input;
  const flag = input.flagEmoji || iso2ToFlagEmoji(input.regionCode);
  const badges = (input.unlockBadges ?? []).slice(0, config.maxUnlockBadges ?? 4);

  // Preserve hand-written manual node names (only ensure leading flag + optional badges)
  if (input.isManual && config.preserveManualName) {
    let base = input.rawName.trim();
    if (!hasRegionalFlag(base) && flag && flag !== '🌐') {
      base = `${flag} ${base}`;
    }
    if (badges.length > 0) {
      base = `${base} · ${badges.join(' ')}`;
    }
    return normalizeNodeWhitespace(base);
  }

  const showSource =
    Boolean(input.sourceLabel) &&
    config.sourceLayout !== 'hidden' &&
    !(config.autoHideSingleSource && input.isSingleSource);

  const regionText = regionCodeToLabel(input.regionCode);
  const indexText = input.slotIndex < 10 ? `0${input.slotIndex}` : `${input.slotIndex}`;
  const multText =
    config.showMultiplier &&
    input.multiplier !== undefined &&
    !(config.hideOneXMultiplier && Math.abs(input.multiplier - 1) < 1e-6)
      ? `${input.multiplier}x`
      : '';
  const lineTagsText =
    config.extractLineTags && input.lineTags && input.lineTags.length > 0
      ? input.lineTags.slice(0, 2).join(' · ')
      : '';
  const badgesText = badges.length > 0 ? badges.join(' ') : '';

  if (preset === 'custom' && config.customBlocks && config.customBlocks.length > 0) {
    const parts: string[] = [];
    for (const block of config.customBlocks) {
      if (block === 'flag') parts.push(flag);
      else if (block === 'source' && showSource) parts.push(input.sourceLabel!);
      else if (block === 'region') parts.push(regionText);
      else if (block === 'index') parts.push(indexText);
      else if (block === 'multiplier' && multText) parts.push(multText);
      else if (block === 'line_tags' && lineTagsText) parts.push(lineTagsText);
      else if (block === 'badges' && badgesText) parts.push(badgesText);
    }
    return normalizeNodeWhitespace(parts.join(' · ') || `${flag} ${regionText} ${indexText}`);
  }

  // Default `clean_badges` layout
  const extras = [multText, lineTagsText, badgesText].filter(Boolean);
  let head: string;

  if (config.sourceLayout === 'prefix_bracket' && showSource) {
    head = `[${input.sourceLabel}] ${flag} ${regionText} ${indexText}`;
  } else if (config.sourceLayout === 'suffix' && showSource) {
    head = `${flag} ${regionText} ${indexText}`;
    extras.push(input.sourceLabel!);
  } else if (showSource) {
    // Default `flag_first`: 🇯🇵 花云·日本 01 · 0.5x · IEPL
    head = `${flag} ${input.sourceLabel}·${regionText} ${indexText}`;
  } else {
    head = `${flag} ${regionText} ${indexText}`;
  }

  return normalizeNodeWhitespace(extras.length > 0 ? `${head} · ${extras.join(' · ')}` : head);
}

/**
 * Sanitize node names for Surge / Loon / Quantumult X INI-like formats where `,` and `=` break syntax.
 */
export function sanitizeP1NodeName(name: string): string {
  return name.replace(/,/g, '，').replace(/=/g, '＝').replace(/\r?\n/g, ' ').trim();
}
