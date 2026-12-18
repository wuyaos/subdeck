import type { NodeHealthDto, NodeMatcher, ProxyGroupSpec, ProxyNode } from '@subdeck/shared';
import { computeNodeHealthKey } from '../pipeline/dedup';
import { detectNodeRegion } from '../pipeline/emoji';
import { detectMultiplier, toJsFlagRegex } from '../pipeline/filter';

const MAJOR_REGIONS = new Set(['CN', 'HK', 'MO', 'TW', 'SG', 'JP', 'US']);

function compileOptionalRegex(pattern: string | undefined): RegExp | null {
  if (!pattern?.trim()) return null;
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

export function hasQualityCriteria(matcher: NodeMatcher): boolean {
  return Boolean(
    matcher.onlyAlive ||
      matcher.excludeCfBlocked ||
      matcher.excludeCnRedirect ||
      matcher.maxFraudScore !== undefined ||
      (matcher.ispTypes && matcher.ispTypes.length > 0) ||
      (matcher.requireChecks && matcher.requireChecks.length > 0) ||
      (matcher.requireAnyCheck && matcher.requireAnyCheck.length > 0),
  );
}

/**
 * Evaluate a `NodeMatcher` against a `ProxyNode`, optionally with probed `NodeHealthDto`
 * and a graceful degradation `relaxLevel` (0 = strict, 1 = relax ISP/fraud, 2 = relax checks, 3 = base only).
 */
export function matchNode(
  node: ProxyNode,
  matcher: NodeMatcher,
  health?: NodeHealthDto | null,
  relaxLevel: 0 | 1 | 2 | 3 = 0,
): boolean {
  const hasCriterion =
    matcher.includeAll ||
    matcher.regions.length > 0 ||
    matcher.keywords.length > 0 ||
    matcher.sourceIds.length > 0 ||
    matcher.protocols.length > 0 ||
    matcher.maxMultiplier !== undefined ||
    Boolean(matcher.rawRegex) ||
    hasQualityCriteria(matcher);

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
    const mult = node.meta?.detectedMultiplier ?? detectMultiplier(node.name) ?? 1;
    if (mult > matcher.maxMultiplier) {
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

  const nodeRegion =
    (matcher.preferActualRegion && health?.exitRegion ? health.exitRegion : undefined) ??
    node.meta?.detectedRegion ??
    detectNodeRegion(node.name);

  if (matcher.regions.length > 0) {
    const matchedRegion = matcher.regions.some((r) => nodeMatchesRegion(nodeRegion, r));
    if (!matchedRegion) return false;
  }

  if (matcher.excludeRegions.length > 0) {
    if (nodeRegion && matcher.excludeRegions.some((r) => nodeMatchesRegion(nodeRegion, r))) {
      return false;
    }
    if (
      relaxLevel < 3 &&
      health?.cfRegion &&
      matcher.excludeRegions.some((r) => nodeMatchesRegion(health.cfRegion ?? undefined, r))
    ) {
      return false;
    }
  }

  if (matcher.rawRegex) {
    const re = compileOptionalRegex(matcher.rawRegex);
    if (re && !re.test(node.name)) {
      return false;
    }
  }

  if (matcher.rawExcludeRegex) {
    const re = compileOptionalRegex(matcher.rawExcludeRegex);
    if (re?.test(node.name)) {
      return false;
    }
  }

  // Quality-driven filtering (skipped at relaxLevel === 3; unprobed nodes rejected when strict quality criteria exist)
  if (relaxLevel < 3 && hasQualityCriteria(matcher)) {
    if (!health) return false;
    if (matcher.onlyAlive && !health.alive) return false;
    if (
      matcher.excludeCnRedirect &&
      (health.cnRedirect ||
        (relaxLevel < 2 && health.checks.cn_redirect && !health.checks.cn_redirect.ok))
    ) {
      return false;
    }
    if (matcher.excludeCfBlocked && health.cfStatus === 'blocked') return false;

    // Platform unlock checks (relaxed at level >= 2)
    if (relaxLevel < 2) {
      if (matcher.requireChecks && matcher.requireChecks.length > 0) {
        if (!matcher.requireChecks.every((id) => health.checks[id]?.ok)) return false;
      }
      if (matcher.requireAnyCheck && matcher.requireAnyCheck.length > 0) {
        if (!matcher.requireAnyCheck.some((id) => health.checks[id]?.ok)) return false;
      }
    }

    // ISP / fraud constraints (relaxed at level >= 1)
    if (relaxLevel < 1) {
      if (matcher.maxFraudScore !== undefined && health.fraudScore !== null) {
        if (health.fraudScore > matcher.maxFraudScore) return false;
      }
      if (matcher.ispTypes && matcher.ispTypes.length > 0) {
        if (!health.ispType || !matcher.ispTypes.includes(health.ispType)) return false;
      }
    }
  }

  return true;
}

export function matchNodes(nodes: readonly ProxyNode[], matcher: NodeMatcher): ProxyNode[] {
  return nodes.filter((node) => matchNode(node, matcher, undefined, 3));
}

export interface QualityMatchResult {
  nodes: ProxyNode[];
  degradedStep: 0 | 1 | 2 | 3;
}

/**
 * Pure-function quality matcher with 3-step Graceful Degradation (Section 4.5):
 *  Step 0: Full strict quality criteria
 *  Step 1: Relax ISP / fraudScore limits
 *  Step 2: Relax platform unlock checks (keep alive + no CN redirect + no CF block)
 *  Step 3: Base region / keyword matcher only (ignore health table)
 */
export function matchNodesWithHealth(
  nodes: readonly ProxyNode[],
  matcher: NodeMatcher,
  healthMap?: ReadonlyMap<string, NodeHealthDto>,
): QualityMatchResult {
  if (!healthMap || healthMap.size === 0) {
    return { nodes: matchNodes(nodes, matcher), degradedStep: 0 };
  }

  const getHealth = (node: ProxyNode) => healthMap.get(computeNodeHealthKey(node)) ?? null;
  if (!hasQualityCriteria(matcher)) {
    return {
      nodes: nodes.filter((n) => matchNode(n, matcher, getHealth(n), 0)),
      degradedStep: 0,
    };
  }

  const minSurviving = matcher.minSurvivingNodes ?? 2;

  for (const step of [0, 1, 2, 3] as const) {
    const matched = nodes.filter((n) => matchNode(n, matcher, getHealth(n), step));
    if (matched.length >= minSurviving || step === 3) {
      return { nodes: matched, degradedStep: step };
    }
  }
  return { nodes: [], degradedStep: 3 };
}

/**
 * Compute deterministic 0..100+ quality score for golden-node top-sorting.
 */
export function scoreNodeQuality(
  health: NodeHealthDto | null | undefined,
  qualitySort?: ProxyGroupSpec['qualitySort'],
): number {
  if (!health) return 10;
  if (!health.alive) return 0;

  let score = 40;
  if (qualitySort?.prioritizeResidential !== false) {
    if (health.ispType === 'residential') score += 25;
    else if (health.ispType === 'business') score += 10;
    if (health.isNativeIp) score += 12;
  }

  const preferred = qualitySort?.preferredChecks ?? [];
  if (preferred.length > 0) {
    let hits = 0;
    for (const id of preferred) {
      if (health.checks[id]?.ok) hits += 1;
    }
    score += hits * 10;
  } else {
    const okCount = Object.values(health.checks).filter((c) => c.ok).length;
    score += Math.min(20, okCount * 4);
  }

  if (typeof health.uptimeScore === 'number') {
    score += Math.round((health.uptimeScore - 70) * 0.4);
  }
  if (health.fraudScore !== null) {
    score += Math.max(0, 15 - Math.round(health.fraudScore * 0.2));
  }
  if (health.latencyMs !== null && health.latencyMs > 0) {
    score += Math.max(0, 15 - Math.round(health.latencyMs / 50));
    if (health.latencyMs > 800) {
      score -= Math.min(20, Math.round((health.latencyMs - 800) / 150));
    }
  }
  if (health.cnRedirect) score -= 20;
  if (health.cfStatus === 'blocked') score -= 15;
  else if (health.cfStatus === 'ok_drift') score -= 8;

  return Math.max(1, score);
}

export function sortNodesByQuality(
  nodes: readonly ProxyNode[],
  healthMap: ReadonlyMap<string, NodeHealthDto> | undefined,
  qualitySort: ProxyGroupSpec['qualitySort'],
): ProxyNode[] {
  if (!qualitySort?.enabled || !healthMap || healthMap.size === 0) {
    return [...nodes];
  }
  return [...nodes].sort((a, b) => {
    const sa = scoreNodeQuality(healthMap.get(computeNodeHealthKey(a)), qualitySort);
    const sb = scoreNodeQuality(healthMap.get(computeNodeHealthKey(b)), qualitySort);
    return sb - sa;
  });
}

/**
 * For `fallback` groups, spread distinct exit IPs across the highest-priority slots
 * while preserving quality ordering and keeping duplicate-exit nodes as deeper backups.
 */
export function diversifyFallbackByExitIp(
  nodes: readonly ProxyNode[],
  healthMap: ReadonlyMap<string, NodeHealthDto> | undefined,
): ProxyNode[] {
  if (!healthMap || healthMap.size === 0 || nodes.length <= 2) {
    return [...nodes];
  }
  const seenIps = new Set<string>();
  const primary: ProxyNode[] = [];
  const secondary: ProxyNode[] = [];
  for (const node of nodes) {
    const ip = healthMap.get(computeNodeHealthKey(node))?.exitIp?.trim().toLowerCase();
    if (!ip || !seenIps.has(ip)) {
      if (ip) seenIps.add(ip);
      primary.push(node);
    } else {
      secondary.push(node);
    }
  }
  return [...primary, ...secondary];
}
