import type { TargetFormat } from '@subdeck/shared';

const TARGET_ALIASES: ReadonlyMap<string, TargetFormat> = new Map([
  ['mihomo', 'mihomo'],
  ['mihomo-js', 'mihomo-js'],
  ['mihomojs', 'mihomo-js'],
  ['clash-js', 'mihomo-js'],
  ['override-js', 'mihomo-js'],
  ['clash', 'mihomo'],
  ['clashmeta', 'mihomo'],
  ['clash-meta', 'mihomo'],
  ['clash.meta', 'mihomo'],
  ['stash', 'mihomo'],
  ['singbox', 'singbox'],
  ['sing-box', 'singbox'],
  ['sb', 'singbox'],
  ['sfa', 'singbox'],
  ['sfi', 'singbox'],
  ['sfm', 'singbox'],
  ['sft', 'singbox'],
  ['surge', 'surge'],
  ['surge4', 'surge'],
  ['surge5', 'surge'],
  ['loon', 'loon'],
  ['shadowrocket', 'shadowrocket'],
  ['sr', 'shadowrocket'],
  ['shadowrocket-conf', 'shadowrocket-conf'],
  ['sr-conf', 'shadowrocket-conf'],
  ['quanx', 'quanx'],
  ['qx', 'quanx'],
  ['quantumultx', 'quanx'],
  ['quantumult-x', 'quanx'],
  ['base64', 'base64'],
  ['uri', 'base64'],
  ['v2ray', 'base64'],
  ['v2rayn', 'base64'],
]);

/**
 * Normalize a `?target=` query alias to a canonical `TargetFormat`, or `null` if unknown.
 */
export function normalizeTargetAlias(raw: string | null | undefined): TargetFormat | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase();
  if (!key) return null;
  return TARGET_ALIASES.get(key) ?? null;
}

/**
 * Auto-detect client `TargetFormat` from an HTTP `User-Agent` header.
 * Order matters (e.g. Karing/Hiddify/NekoBox match Sing-box before generic checks).
 */
export function detectTargetFromUserAgent(ua: string | null | undefined): TargetFormat {
  if (!ua) return 'mihomo';
  if (/sing-box|SFA|SFI|SFM|SFT|Hiddify|nekobox|NekoRay|Karing/i.test(ua)) {
    return 'singbox';
  }
  if (/clash|mihomo|flclash|stash|verge|meta|openclash/i.test(ua)) {
    return 'mihomo';
  }
  if (/Surge/i.test(ua)) {
    return 'surge';
  }
  if (/Loon/i.test(ua)) {
    return 'loon';
  }
  if (/Shadowrocket/i.test(ua)) {
    return 'shadowrocket';
  }
  if (/Quantumult/i.test(ua)) {
    return 'quanx';
  }
  return 'mihomo';
}
