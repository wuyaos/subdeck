import type { CanonicalRenameStyle, NodeHealthDto, NodePipeline } from '@subdeck/shared';
import { normalizeNodeWhitespace } from './legacy-format';
import {
  formatProtocolShort,
  hasRegionalFlag,
  iso2ToFlagEmoji,
  regionCodeToLabel,
} from './slot-counter';

export type BadgeExtractionMode = CanonicalRenameStyle | 'legacy_clean';

export interface ExtractedHealthBadges {
  /** Probed IP attribute tags (separate slot; never competes with unlock badges for truncation) */
  ipAttrTags: string[];
  /** Scheme A AI unlock badges (`AI全`, `GPT`, `GPT-API`, `Claude`, `GM`, `CP`) */
  aiBadges: string[];
  /** Streaming / regional / scrape badges (`NF`/`NF*`, `D+`, `YT`, `TK`, `Bili`, `Baha`, `Abema`, `DMM`, `X`, `TMDB`, etc.) */
  streamBadges: string[];
  /** Risk warning tags (`送中`; CF block stays in Web UI badge & quality filters, not node names) */
  riskTags: string[];
  /** Region / CF PoP drift tags (e.g. `HK→US`) */
  driftTags: string[];
}

export interface CleanBadgeNameInput {
  rawName: string;
  regionCode?: string;
  flagEmoji?: string;
  sourceLabel?: string;
  slotIndex: number;
  multiplier?: number;
  protocol?: string;
  lineTags?: string[];
  ipAttrTags?: string[];
  aiBadges?: string[];
  streamBadges?: string[];
  riskTags?: string[];
  driftTags?: string[];
  /** Backward-compatible flat unlock badges for direct callers */
  unlockBadges?: string[];
  isManual?: boolean;
  config: NonNullable<NodePipeline['rename']['cleanBadges']>;
  isSingleSource: boolean;
  preset: 'clean_badges' | 'custom';
  renameStyle?: CanonicalRenameStyle;
}

const INTERNAL_DIAGNOSTIC_PLUGIN_IDS = new Set(['cf_trace', 'cn_redirect']);
const AI_PLUGIN_IDS = new Set(['openai', 'claude', 'gemini', 'copilot']);

const STREAM_BADGE_PRIORITY_IDS = [
  'netflix',
  'disney',
  'youtube',
  'tiktok',
  'bilibili_hmt',
  'bahamut',
  'abema',
  'dmm',
  'x_twitter',
  'tmdb',
] as const;

const CANONICAL_STREAM_BADGE_MAP: Record<string, string> = {
  disney: 'D+',
  youtube: 'YT',
  tiktok: 'TK',
  bilibili_hmt: 'Bili',
  bahamut: 'Baha',
  abema: 'Abema',
  dmm: 'DMM',
  x_twitter: 'X',
  tmdb: 'TMDB',
};

function dedupTokens(tokens: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    const trimmed = token.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function normalizeStreamBadge(id: string, rawBadge: string): string {
  if (id === 'netflix') {
    return rawBadge.trim() === 'NF*' ? 'NF*' : 'NF';
  }
  const mapped = CANONICAL_STREAM_BADGE_MAP[id];
  if (mapped) return mapped;
  return rawBadge.replace(/⁺/g, '').trim();
}

/**
 * Extract structured, non-competing probed badges from `NodeHealthDto`:
 * - `{IP属性}`: residential / business / mobile / hosting + native/broadcast
 * - Scheme A `{AI徽章}`: pure ASCII + Chinese (no `⁺` superscript), aggregating `GPT + Claude + GM` -> `AI全`
 * - Streaming/regional badges: included only in `geek_full` (up to 4) or `legacy_clean`
 * - Risk tags (`送中`) and drift tags (`HK→US`)
 */
export function extractHealthBadges(
  health: NodeHealthDto | undefined,
  options: {
    mode: BadgeExtractionMode;
    nominalRegion?: string;
    maxStreamBadges?: number;
  },
): ExtractedHealthBadges {
  const empty: ExtractedHealthBadges = {
    ipAttrTags: [],
    aiBadges: [],
    streamBadges: [],
    riskTags: [],
    driftTags: [],
  };
  if (!health || options.mode === 'standard' || options.mode === 'raw') {
    return empty;
  }

  const { mode } = options;
  const ipAttrTags: string[] = [];
  const aiBadges: string[] = [];
  const streamBadges: string[] = [];
  const riskTags: string[] = [];
  const driftTags: string[] = [];

  // 1. Probed {IP属性} (separate slot, never competes with unlock badges)
  if (health.ispType === 'residential') {
    if (health.isNativeIp === true) {
      ipAttrTags.push('原生家宽');
    } else if (health.isNativeIp === false && mode === 'geek_full') {
      ipAttrTags.push('家宽·广播');
    } else {
      ipAttrTags.push('家宽');
    }
  } else if (health.ispType === 'business') {
    ipAttrTags.push(health.isNativeIp === true ? '原生商宽' : '商宽');
  } else if (health.ispType === 'mobile') {
    ipAttrTags.push(health.isNativeIp === true ? '原生移动' : '移动');
  } else if (health.ispType === 'hosting') {
    if (health.isNativeIp === true) {
      ipAttrTags.push('原生');
    } else if (health.isNativeIp === false && mode === 'geek_full') {
      ipAttrTags.push('广播');
    }
  } else if (health.isNativeIp === true) {
    ipAttrTags.push('原生');
  } else if (health.isNativeIp === false && mode === 'geek_full') {
    ipAttrTags.push('广播');
  }

  // 2. Scheme A {AI徽章} (pure ASCII + Chinese, NO `⁺` superscript)
  const checks = health.checks ?? {};
  const gptFull = Boolean(checks.openai?.ok && checks.openai?.detail !== 'API only');
  const gptApiOnly = Boolean(checks.openai?.ok && checks.openai?.detail === 'API only');
  const claudeOk = Boolean(checks.claude?.ok);
  const gmOk = Boolean(checks.gemini?.ok);
  const cpOk = Boolean(checks.copilot?.ok);

  if (gptFull && claudeOk && gmOk) {
    aiBadges.push('AI全');
  } else {
    if (gptFull) {
      aiBadges.push('GPT');
    } else if (mode === 'geek_full' && gptApiOnly) {
      aiBadges.push('GPT-API');
    }
    if (claudeOk) aiBadges.push('Claude');
    if (gmOk) aiBadges.push('GM');
  }
  if ((mode === 'geek_full' || mode === 'legacy_clean') && cpOk) {
    aiBadges.push('CP');
  }

  // 3. Streaming / regional / scrape badges (excluded in ai_focused)
  if (mode === 'geek_full' || mode === 'legacy_clean') {
    const priorityList: readonly string[] = STREAM_BADGE_PRIORITY_IDS;
    const orderedIds = [
      ...priorityList,
      ...Object.keys(checks).filter(
        (id) =>
          !INTERNAL_DIAGNOSTIC_PLUGIN_IDS.has(id) &&
          !AI_PLUGIN_IDS.has(id) &&
          !priorityList.includes(id),
      ),
    ];
    const cap = options.maxStreamBadges ?? 4;
    for (const id of orderedIds) {
      if (streamBadges.length >= cap) break;
      const chk = checks[id];
      if (!chk?.ok || !chk.badge) continue;
      const normalized = normalizeStreamBadge(id, chk.badge);
      if (normalized && !streamBadges.includes(normalized)) {
        streamBadges.push(normalized);
      }
    }
  }

  // 4. Risk tags (keep 送中 in node name; CF拦 stays in UI badges & excludeCfBlocked filter)
  if (health.cnRedirect === true) {
    riskTags.push('送中');
  }

  // 5. Region / CF drift tags (omitted in ai_focused)
  if (mode === 'geek_full' || mode === 'legacy_clean') {
    const nominalUpper = options.nominalRegion?.trim().toUpperCase();
    const exitUpper = health.exitRegion?.trim().toUpperCase();
    const cfUpper = health.cfRegion?.trim().toUpperCase();
    if (nominalUpper && exitUpper && nominalUpper !== exitUpper) {
      driftTags.push(`${nominalUpper}→${exitUpper}`);
    }
    if (health.cfStatus === 'ok_drift' && exitUpper && cfUpper && exitUpper !== cfUpper) {
      const cfDrift = `${exitUpper}→${cfUpper}`;
      if (!driftTags.includes(cfDrift)) {
        driftTags.push(cfDrift);
      }
    }
  }

  return { ipAttrTags, aiBadges, streamBadges, riskTags, driftTags };
}

/**
 * Build a stable, clean node name following Section 4.3 Name Stability Contract:
 * - No volatile ms / speed / fraud% numbers
 * - Stable slot index per `(sourceId, region)`
 * - Manual node original name preservation
 * - 4 canonical Layer 1 naming templates (`standard`, `ai_focused`, `geek_full`, `raw`)
 *   plus backward-compatible legacy `clean_badges` / `custom` layouts
 */
export function buildCleanBadgeName(input: CleanBadgeNameInput): string {
  const { config, preset, renameStyle } = input;
  const flag = input.flagEmoji || iso2ToFlagEmoji(input.regionCode);

  // Canonical Layer 1 templates (`raw` | `standard` | `ai_focused` | `geek_full`)
  if (renameStyle) {
    if (renameStyle === 'raw') {
      return normalizeNodeWhitespace(input.rawName);
    }

    const tailTokens =
      renameStyle === 'standard'
        ? []
        : renameStyle === 'ai_focused'
          ? dedupTokens([
              ...(input.ipAttrTags ?? []),
              ...(input.aiBadges ?? []),
              ...(input.riskTags ?? []),
            ])
          : dedupTokens([
              ...(input.ipAttrTags ?? []),
              ...(input.aiBadges ?? []),
              ...(input.streamBadges ?? []).slice(0, 4),
              ...(input.riskTags ?? []),
              ...(input.driftTags ?? []),
            ]);
    const tailText = tailTokens.join(' ');

    // Manual nodes with preserveManualName: keep handwritten name + ensure leading flag + optional ` | {tail}`
    if (input.isManual && config.preserveManualName) {
      let base = input.rawName.trim();
      if (!hasRegionalFlag(base) && flag && flag !== '🌐') {
        base = `${flag} ${base}`;
      }
      if ((renameStyle === 'ai_focused' || renameStyle === 'geek_full') && tailText) {
        base = `${base} | ${tailText}`;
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

    const baseParts: string[] = [flag, regionText, indexText];
    if (showSource && input.sourceLabel) {
      baseParts.push(`[${input.sourceLabel}]`);
    }
    if (renameStyle === 'geek_full') {
      const protoTag = formatProtocolShort(input.protocol);
      if (protoTag) {
        baseParts.push(`[${protoTag}]`);
      }
    }
    if (multText) {
      baseParts.push(multText);
    }

    let result = baseParts.join(' ');
    if (renameStyle === 'geek_full') {
      const lineTags = (input.lineTags ?? []).slice(0, 2);
      if (lineTags.length > 0) {
        result = `${result} | ${lineTags.join(' ')}`;
      }
    }
    if (tailText) {
      result = `${result} | ${tailText}`;
    }

    return normalizeNodeWhitespace(result);
  }

  // Legacy `clean_badges` / `custom` pipeline layout (when `renameStyle` is not set)
  const hasStructuredBadges =
    input.ipAttrTags !== undefined ||
    input.aiBadges !== undefined ||
    input.streamBadges !== undefined ||
    input.riskTags !== undefined ||
    input.driftTags !== undefined;

  const badges = hasStructuredBadges
    ? dedupTokens([
        ...(input.ipAttrTags ?? []),
        ...(input.aiBadges ?? []),
        ...(input.streamBadges ?? []).slice(0, config.maxUnlockBadges ?? 4),
        ...(input.riskTags ?? []),
        ...(input.driftTags ?? []),
      ])
    : (input.unlockBadges ?? []).slice(0, config.maxUnlockBadges ?? 4);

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
