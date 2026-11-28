import { EXCLUDE_REMARKS, type NodePipeline, type ProxyNode } from '@subdeck/shared';
import { detectNodeRegion } from './emoji';

const EXCLUDE_REMARKS_RE = new RegExp(EXCLUDE_REMARKS.pattern, EXCLUDE_REMARKS.flags);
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
  if (!pattern || !pattern.trim()) return null;
  try {
    return new RegExp(toJsFlagRegex(pattern), flags);
  } catch {
    return null;
  }
}

export function filterNodes(
  nodes: readonly ProxyNode[],
  filters: NodePipeline['filters'],
): { surviving: ProxyNode[]; filteredOutCount: number } {
  const advExcludeRe = tryCompileRegex(filters.advancedExcludeRegex);
  const advIncludeRe = tryCompileRegex(filters.advancedIncludeRegex);
  const excludeKwLower = filters.excludeKeywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
  const includeKwLower = filters.includeKeywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
  const excludeRegionsSet = new Set(filters.excludeRegions.map((r) => r.trim().toUpperCase()).filter(Boolean));
  const includeRegionsSet = new Set(filters.includeRegions.map((r) => r.trim().toUpperCase()).filter(Boolean));
  const protocolSet =
    filters.protocolAllowlist && filters.protocolAllowlist.length > 0
      ? new Set(filters.protocolAllowlist)
      : null;

  const surviving: ProxyNode[] = [];

  for (const node of nodes) {
    const rawName = node.name;

    // 1. OpenClash-Rules exclude_remarks BEFORE source prefixing
    if (filters.excludeInfoNodes && EXCLUDE_REMARKS_RE.test(rawName)) {
      continue;
    }

    // 2. Protocol allowlist
    if (protocolSet && !protocolSet.has(node.protocol)) {
      continue;
    }

    // 3. Keyword filters
    const lowerName = rawName.toLowerCase();
    if (excludeKwLower.some((kw) => lowerName.includes(kw))) {
      continue;
    }
    if (includeKwLower.length > 0 && !includeKwLower.some((kw) => lowerName.includes(kw))) {
      continue;
    }

    // 4. Multiplier detection & filter
    const multiplier = node.meta?.detectedMultiplier ?? detectMultiplier(rawName);
    if (filters.multiplierFilter.enabled) {
      if (multiplier === undefined) {
        if (!filters.multiplierFilter.includeUnknown) continue;
      } else {
        if (
          filters.multiplierFilter.minMultiplier !== undefined &&
          multiplier < filters.multiplierFilter.minMultiplier
        ) {
          continue;
        }
        if (
          filters.multiplierFilter.maxMultiplier !== undefined &&
          multiplier > filters.multiplierFilter.maxMultiplier
        ) {
          continue;
        }
      }
    }

    // 5. Region detection & filter
    const region = node.meta?.detectedRegion ?? detectNodeRegion(rawName);
    if (excludeRegionsSet.size > 0 && region && excludeRegionsSet.has(region.toUpperCase())) {
      continue;
    }
    if (includeRegionsSet.size > 0 && (!region || !includeRegionsSet.has(region.toUpperCase()))) {
      continue;
    }

    // 6. Advanced regex
    if (advExcludeRe && advExcludeRe.test(rawName)) {
      continue;
    }
    if (advIncludeRe && !advIncludeRe.test(rawName)) {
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
  };
}
