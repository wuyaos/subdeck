import type { ProxyGroupSpec } from '@subdeck/shared';

const RESERVED_NAMES = new Set(['DIRECT', 'REJECT', 'REJECT_DROP', 'GLOBAL']);

const FLAG_TO_CN: readonly [string, string][] = [
  ['🇭🇰', '香港'],
  ['🇹🇼', '台湾'],
  ['🇨🇳', '中国'],
  ['🇲🇴', '澳门'],
  ['🇸🇬', '狮城'],
  ['🇯🇵', '日本'],
  ['🇺🇸', '美国'],
  ['🇺🇲', '美国'],
];

/**
 * Strip spurious post-space ZWJ (`\s\u200D`) while preserving valid intra-emoji ZWJ like `👨‍💻`.
 */
export function cleanGroupDisplayName(name: string): string {
  return name
    .replace(/\s\u200D/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Normalize a group name when `groupEmoji === false`, matching OpenClash-Rules `groupemoji=false`:
 *  1. Strip leading pictographics/flags/VS16/ZWJ/whitespace/`ᯅ`
 *  2. Replace embedded flags with CN region names (`🇯🇵 -> 日本`)
 *  3. Map `no日本` -> `非日本`
 *  4. Strip any remaining emojis and collapse spaces
 */
export function normalizeGroupNameNoEmoji(name: string): string {
  let text = name.replace(
    /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\uFE0F|\u200D|\s|ᯅ)+/gu,
    '',
  );

  for (const [flag, label] of FLAG_TO_CN) {
    text = text.split(flag).join(label);
  }

  text = text.replace(/no\s*日本/gi, '非日本');
  text = text.replace(/(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\uFE0F|\u200D)/gu, '');
  text = text.replace(/\s+/g, ' ').trim();

  return text || 'Group';
}

/**
 * Resolve unique display names for all surviving groups, handling `groupEmoji=false`
 * and `-2`, `-3` collision disambiguation deterministically.
 */
export function resolveGroupDisplayNames(
  groups: readonly ProxyGroupSpec[],
  groupEmoji: boolean,
): Map<string, string> {
  const result = new Map<string, string>();
  const used = new Set<string>(RESERVED_NAMES);

  for (const group of groups) {
    const base = groupEmoji
      ? cleanGroupDisplayName(group.name)
      : cleanGroupDisplayName(group.plainName?.trim() || normalizeGroupNameNoEmoji(group.name));

    let candidate = base || group.id;
    if (used.has(candidate)) {
      let suffix = 2;
      while (used.has(`${candidate}-${suffix}`)) {
        suffix += 1;
      }
      candidate = `${candidate}-${suffix}`;
    }

    used.add(candidate);
    result.set(group.id, candidate);
  }

  return result;
}
