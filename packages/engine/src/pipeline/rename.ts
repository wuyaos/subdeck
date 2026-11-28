import type { NodePipeline } from '@subdeck/shared';

const LEADING_SOURCE_PREFIX_RE = /^(\[[^\]\r\n]+\]\s*)/;
const LEADING_DASH_PREFIX_RE = /^([^-\r\n]+?\s+-\s+)/;
const FLAG_SEQ_RE = /[\u{1F1E6}-\u{1F1FF}]{2}/gu;
const EMOJI_STRIP_RE = /[\u{1F1E6}-\u{1F1FF}]{2}|[\p{Extended_Pictographic}\uFE0F\u200D]/gu;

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
  const cleaned = body.replace(EMOJI_STRIP_RE, '').replace(/\s{2,}/g, ' ').trim();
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
