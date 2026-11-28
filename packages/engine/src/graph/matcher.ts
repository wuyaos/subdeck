import type { NodeMatcher, ProxyNode } from '@subdeck/shared';
import { detectNodeRegion } from '../pipeline/emoji';
import { detectMultiplier, toJsFlagRegex } from '../pipeline/filter';

const MAJOR_REGIONS = new Set(['CN', 'HK', 'MO', 'TW', 'SG', 'JP', 'US']);

function compileOptionalRegex(pattern: string | undefined): RegExp | null {
  if (!pattern || !pattern.trim()) return null;
  try {
    return new RegExp(toJsFlagRegex(pattern), 'u');
  } catch {
    return null;
  }
}

function nodeMatchesRegion(nodeRegion: string | undefined, targetRegion: string): boolean {
  const targetUpper = targetRegion.trim().toUpperCase();
  if (targetUpper === 'OTHER') {
    return !nodeRegion || !MAJOR_REGIONS.has(nodeRegion.toUpperCase());
  }
  return Boolean(nodeRegion && nodeRegion.toUpperCase() === targetUpper);
}

/**
 * Evaluate a `NodeMatcher` against a `ProxyNode`.
 */
export function matchNode(node: ProxyNode, matcher: NodeMatcher): boolean {
  const hasCriterion =
    matcher.includeAll ||
    matcher.regions.length > 0 ||
    matcher.keywords.length > 0 ||
    matcher.sourceIds.length > 0 ||
    matcher.protocols.length > 0 ||
    matcher.maxMultiplier !== undefined ||
    Boolean(matcher.rawRegex);

  if (!hasCriterion) {
    return false;
  }

  if (matcher.sourceIds.length > 0) {
    const srcId = node.meta?.sourceId;
    if (!srcId || !matcher.sourceIds.includes(srcId)) {
      return false;
    }
  }

  if (matcher.protocols.length > 0 && !matcher.protocols.includes(node.protocol)) {
    return false;
  }

  if (matcher.maxMultiplier !== undefined) {
    const mult = node.meta?.detectedMultiplier ?? detectMultiplier(node.name);
    if (mult !== undefined && mult > matcher.maxMultiplier) {
      return false;
    }
  }

  const lowerName = node.name.toLowerCase();
  if (matcher.keywords.length > 0) {
    const matchedKw = matcher.keywords.some((kw) => {
      const k = kw.trim().toLowerCase();
      return k.length > 0 && lowerName.includes(k);
    });
    if (!matchedKw) return false;
  }

  if (matcher.excludeKeywords.length > 0) {
    const excludedKw = matcher.excludeKeywords.some((kw) => {
      const k = kw.trim().toLowerCase();
      return k.length > 0 && lowerName.includes(k);
    });
    if (excludedKw) return false;
  }

  const nodeRegion = node.meta?.detectedRegion ?? detectNodeRegion(node.name);
  if (matcher.regions.length > 0) {
    const matchedRegion = matcher.regions.some((r) => nodeMatchesRegion(nodeRegion, r));
    if (!matchedRegion) return false;
  }

  if (matcher.excludeRegions.length > 0 && nodeRegion) {
    const excludedRegion = matcher.excludeRegions.some((r) => nodeMatchesRegion(nodeRegion, r));
    if (excludedRegion) return false;
  }

  if (matcher.rawRegex) {
    const re = compileOptionalRegex(matcher.rawRegex);
    if (re && !re.test(node.name)) {
      return false;
    }
  }

  if (matcher.rawExcludeRegex) {
    const re = compileOptionalRegex(matcher.rawExcludeRegex);
    if (re && re.test(node.name)) {
      return false;
    }
  }

  return true;
}

export function matchNodes(nodes: readonly ProxyNode[], matcher: NodeMatcher): ProxyNode[] {
  return nodes.filter((node) => matchNode(node, matcher));
}
