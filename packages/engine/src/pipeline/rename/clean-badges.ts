import type { NodePipeline } from '@subdeck/shared';
import { normalizeNodeWhitespace } from './legacy-format';
import { hasRegionalFlag, iso2ToFlagEmoji, regionCodeToLabel } from './slot-counter';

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
      else if (block === 'source' && showSource && input.sourceLabel) parts.push(input.sourceLabel);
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
  } else if (config.sourceLayout === 'suffix' && showSource && input.sourceLabel) {
    head = `${flag} ${regionText} ${indexText}`;
    extras.push(input.sourceLabel);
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
