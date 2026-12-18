import { EXCLUDE_REMARKS, type NodePipeline, type ProxyNode } from '@subdeck/shared';
import { detectNodeRegion } from './emoji';

const EXCLUDE_REMARKS_RE = new RegExp(EXCLUDE_REMARKS.pattern, EXCLUDE_REMARKS.flags);
const CANONICAL_SOURCE_TAG_RE = /^([\u{1F1E6}-\u{1F1FF}]{2}\s+\S+\s+\d{2,})\s+\[[^\]]+\]/u;

export function isInfoPseudoNodeName(rawName: string): boolean {
  const sanitized = rawName.replace(CANONICAL_SOURCE_TAG_RE, '$1');
  return EXCLUDE_REMARKS_RE.test(sanitized);
}
const MULTIPLIER_SUFFIX_RE = /(?<![a-zA-Z0-9.])(\d+(?:\.\d+)?)\s*(?:[xX×]|倍)(?![a-zA-Z0-9])/;
const MULTIPLIER_PREFIX_RE = /(?<![a-zA-Z0-9])[xX×]\s*(\d+(?:\.\d+)?)(?![a-zA-Z0-9.])/;

export function toJsFlagRegex(pattern: string): string {
  return pattern.replace(/\[🇦-🇿\]/g, '[\\u{1F1E6}-\\u{1F1FF}]');
}

export function detectMultiplier(name: string): number | undefined {
  const m1 = name.match(MULTIPLIER_SUFFIX_RE);
  if (m1) {
    const val = Number(m1[1]);
    if (Number.isFinite(val) && val > 0) return val;
  }
  const m2 = name.match(MULTIPLIER_PREFIX_RE);
  if (m2) {
    const val = Number(m2[1]);
    if (Number.isFinite(val) && val > 0) return val;
  }
  return undefined;
}

function tryCompileRegex(pattern: string | undefined, flags = 'iu'): RegExp | null {
  if (!pattern?.trim()) return null;
  try {
    return new RegExp(toJsFlagRegex(pattern), flags);
  } catch {
    return null;
  }
}

export interface FilteredNodeEntry {
  name: string;
  reason: string;
}

export function filterNodes(
  nodes: readonly ProxyNode[],
  filters: NodePipeline['filters'],
): { surviving: ProxyNode[]; filteredOutCount: number; excluded: FilteredNodeEntry[] } {
  const advExcludeRe = tryCompileRegex(filters.advancedExcludeRegex);
  const advIncludeRe = tryCompileRegex(filters.advancedIncludeRegex);
  const excludeKwLower = filters.excludeKeywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
  const includeKwLower = filters.includeKeywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
  const excludeRegionsSet = new Set(
    filters.excludeRegions.map((r) => r.trim().toUpperCase()).filter(Boolean),
  );
  const includeRegionsSet = new Set(
    filters.includeRegions.map((r) => r.trim().toUpperCase()).filter(Boolean),
  );
  const protocolSet =
    filters.protocolAllowlist && filters.protocolAllowlist.length > 0
      ? new Set(filters.protocolAllowlist)
      : null;

  const surviving: ProxyNode[] = [];
  const excluded: FilteredNodeEntry[] = [];

  for (const node of nodes) {
    const rawName = node.name;

    // 1. OpenClash-Rules exclude_remarks BEFORE source prefixing (manual nodes are never info pseudo-nodes)
    if (filters.excludeInfoNodes && !node.meta?.isManual && isInfoPseudoNodeName(rawName)) {
      excluded.push({ name: rawName, reason: 'info-node (exclude_remarks)' });
      continue;
    }

    // 2. Protocol allowlist
    if (protocolSet && !protocolSet.has(node.protocol)) {
      excluded.push({ name: rawName, reason: `protocol (${node.protocol})` });
      continue;
    }

    // 3. Keyword filters
    const lowerName = rawName.toLowerCase();
    const matchedExKw = excludeKwLower.find((kw) => lowerName.includes(kw));
    if (matchedExKw) {
      excluded.push({ name: rawName, reason: `exclude-keyword (${matchedExKw})` });
      continue;
    }
    if (includeKwLower.length > 0 && !includeKwLower.some((kw) => lowerName.includes(kw))) {
      excluded.push({ name: rawName, reason: 'include-keyword (unmatched)' });
      continue;
    }

    // 4. Multiplier detection & filter
    const multiplier = node.meta?.detectedMultiplier ?? detectMultiplier(rawName);
    if (filters.multiplierFilter.enabled) {
      if (multiplier === undefined) {
        if (!filters.multiplierFilter.includeUnknown) {
          excluded.push({ name: rawName, reason: 'multiplier (unknown)' });
          continue;
        }
      } else {
        if (
          filters.multiplierFilter.minMultiplier !== undefined &&
          multiplier < filters.multiplierFilter.minMultiplier
        ) {
          excluded.push({
            name: rawName,
            reason: `multiplier (${multiplier}x < ${filters.multiplierFilter.minMultiplier}x)`,
          });
          continue;
        }
        if (
          filters.multiplierFilter.maxMultiplier !== undefined &&
          multiplier > filters.multiplierFilter.maxMultiplier
        ) {
          excluded.push({
            name: rawName,
            reason: `multiplier (${multiplier}x > ${filters.multiplierFilter.maxMultiplier}x)`,
          });
          continue;
        }
      }
    }

    // 5. Region detection & filter
    const region = node.meta?.detectedRegion ?? detectNodeRegion(rawName);
    if (excludeRegionsSet.size > 0 && region && excludeRegionsSet.has(region.toUpperCase())) {
      excluded.push({ name: rawName, reason: `exclude-region (${region})` });
      continue;
    }
    if (includeRegionsSet.size > 0 && (!region || !includeRegionsSet.has(region.toUpperCase()))) {
      excluded.push({ name: rawName, reason: `include-region (${region ?? 'unknown'})` });
      continue;
    }

    // 6. Advanced regex
    if (advExcludeRe?.test(rawName)) {
      excluded.push({ name: rawName, reason: 'advanced-exclude-regex' });
      continue;
    }
    if (advIncludeRe && !advIncludeRe.test(rawName)) {
      excluded.push({ name: rawName, reason: 'advanced-include-regex' });
      continue;
    }

    surviving.push({
      ...node,
      meta: {
        sourceId: node.meta?.sourceId ?? 'default',
        sourceName: node.meta?.sourceName ?? 'default',
        ...(node.meta?.prefixTag ? { prefixTag: node.meta.prefixTag } : {}),
        isManual: Boolean(node.meta?.isManual),
        ...(region ? { detectedRegion: region } : {}),
        ...(multiplier !== undefined ? { detectedMultiplier: multiplier } : {}),
      },
    });
  }

  return {
    surviving,
    filteredOutCount: nodes.length - surviving.length,
    excluded,
  };
}
