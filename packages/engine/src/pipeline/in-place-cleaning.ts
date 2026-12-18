import {
  type CanonicalRenameStyle,
  type Diagnostic,
  type InPlaceCleaningConfig,
  type NodeHealthDto,
  type NodePipeline,
  normalizeRenameStyle,
  type ProxyNode,
} from '@subdeck/shared';
import { computeNodeHealthKey } from './dedup';
import { detectNodeRegion } from './emoji';
import { detectMultiplier, filterNodes } from './filter';
import { disambiguateNodeNames } from './rename';
import { type PipelineRenameEntry, runNodePipeline } from './run-pipeline';

export interface BlockedNodeEntry {
  node: ProxyNode;
  reason: string;
}

export interface InPlaceCleaningResult {
  available: ProxyNode[];
  blocked: BlockedNodeEntry[];
  inputNodeCount: number;
  filteredOutCount: number;
  dedupedCount: number;
  renamePreview: PipelineRenameEntry[];
  diagnostics: Diagnostic[];
}

export interface VirtualPoolFilterSpec {
  sourceIds?: readonly string[];
  includeAllManualNodes?: boolean;
  manualNodeIds?: readonly string[];
  onlyQuality?: boolean;
  regions?: readonly string[];
  excludeRegions?: readonly string[];
}

export interface PoolFilterResult {
  nodes: ProxyNode[];
  missingHealthCount: number;
  totalSubscriptionCandidates: number;
  diagnostics: Diagnostic[];
}

function getNodeSourceKey(node: ProxyNode): string {
  if (node.meta?.isManual) return 'manual';
  return node.meta?.sourceId?.trim() || 'default';
}

function rankNodeForCrossSourceDedup(
  node: ProxyNode,
  health: NodeHealthDto | undefined,
  orderIdx: number,
): [number, number, number, number, number, number] {
  const manualRank = node.meta?.isManual ? 0 : 1;
  const aliveRank = health?.alive ? 0 : health ? 2 : 1;
  const resiRank = health?.ispType === 'residential' ? 0 : 1;
  const latencyRank =
    health?.alive && typeof health.latencyMs === 'number' && health.latencyMs > 0
      ? health.latencyMs
      : Number.POSITIVE_INFINITY;
  const mult = node.meta?.detectedMultiplier ?? detectMultiplier(node.name) ?? 1;
  return [manualRank, aliveRank, resiRank, latencyRank, mult, orderIdx];
}

function compareCrossSourceRank(
  a: readonly [number, number, number, number, number, number],
  b: readonly [number, number, number, number, number, number],
): number {
  for (let i = 0; i < a.length; i += 1) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av - bv;
  }
  return 0;
}

function buildCleaningPipeline(
  config: InPlaceCleaningConfig,
  canonicalStyle: CanonicalRenameStyle,
): NodePipeline {
  return {
    dedup: { enabled: false, strategy: 'server_port_type_creds', keep: 'first' },
    filters: {
      excludeInfoNodes: false,
      excludeKeywords: [],
      includeKeywords: [],
      excludeRegions: [],
      includeRegions: [],
      multiplierFilter: { enabled: false, includeUnknown: true },
    },
    rename: {
      preset: 'clean_badges',
      cleanBadges: {
        sourceLayout: 'flag_first',
        autoHideSingleSource: true,
        preserveManualName: config.preserveManualName,
        showMultiplier: true,
        hideOneXMultiplier: true,
        extractLineTags: canonicalStyle === 'geek_full',
        maxUnlockBadges: canonicalStyle === 'geek_full' ? 4 : 0,
      },
      sourcePrefix: { enabled: false, format: 'bracket' },
      flagFronting: true,
      emojiTagging: {
        enabled: true,
        useBuiltin364Rules: true,
        removeOldEmoji: true,
        customRules: [],
      },
      replacements: [],
      normalizeWhitespace: true,
      dedupNodeNames: true,
    },
  };
}

/**
 * Layer 1 global in-place node cleaning & normalization driven by `system_settings['cleaning_config']`.
 * - `dedupIp`: prioritizes probed `node_health.exitIp`; unprobed / null `exitIp` nodes fall back to
 *   `server:port:protocol` and are NEVER merged together merely because `exitIp` is null.
 * - Never embeds fluctuating latency (`ms`) or speed (`MB/s`) into node names.
 */
export function runInPlaceCleaning(
  inputNodes: readonly ProxyNode[],
  config: InPlaceCleaningConfig,
  nodeHealthMap?: ReadonlyMap<string, NodeHealthDto>,
): InPlaceCleaningResult {
  const diagnostics: Diagnostic[] = [];
  const blocked: BlockedNodeEntry[] = [];
  const inputNodeCount = inputNodes.length;

  // Step 1: Strip info / pseudo nodes if enabled
  let candidates: ProxyNode[];
  if (config.stripInfoNodes) {
    const infoFiltered = filterNodes(inputNodes, {
      excludeInfoNodes: true,
      excludeKeywords: [],
      includeKeywords: [],
      excludeRegions: [],
      includeRegions: [],
      multiplierFilter: { enabled: false, includeUnknown: true },
    });
    candidates = infoFiltered.surviving;
    const survivingIds = new Set(candidates.map((n) => n.id));
    for (const node of inputNodes) {
      if (!survivingIds.has(node.id)) {
        blocked.push({ node, reason: 'info_node' });
      }
    }
  } else {
    candidates = [...inputNodes];
  }

  // Step 2: Strip dead nodes, high-rate nodes, and non-matching regions
  const regionAllowSet = new Set(config.regions.map((r) => r.trim().toUpperCase()).filter(Boolean));
  const afterFilter: ProxyNode[] = [];

  for (const node of candidates) {
    const health = nodeHealthMap?.get(computeNodeHealthKey(node));
    if (config.stripDeadNodes && health && !health.alive) {
      blocked.push({ node, reason: 'dead_node' });
      continue;
    }

    if (config.maxRate > 0) {
      const mult = node.meta?.detectedMultiplier ?? detectMultiplier(node.name);
      if (mult !== undefined && mult > config.maxRate) {
        blocked.push({ node, reason: `high_rate:${mult}x` });
        continue;
      }
    }

    if (regionAllowSet.size > 0) {
      const region = (
        node.meta?.detectedRegion ??
        detectNodeRegion(node.name) ??
        health?.exitRegion ??
        ''
      ).toUpperCase();
      if (!region || !regionAllowSet.has(region)) {
        blocked.push({ node, reason: 'region_excluded' });
        continue;
      }
    }

    afterFilter.push(node);
  }

  const filteredOutCount = inputNodeCount - afterFilter.length;

  // Step 3: Exact-config dedup + cross-source exit-IP deduplication (preserves same-source multi-entry lines)
  let surviving: ProxyNode[];
  let dedupedCount = 0;
  if (config.dedupIp && afterFilter.length > 1) {
    // 3a. Deduplicate exact identical transport+credential clones (distinct SNI/creds on same IP:port stay intact)
    const seenEndpoints = new Set<string>();
    const afterEndpointDedup: ProxyNode[] = [];
    for (const node of afterFilter) {
      const epKey = computeNodeHealthKey(node);
      if (seenEndpoints.has(epKey)) {
        dedupedCount += 1;
        blocked.push({ node, reason: 'dedup_endpoint' });
        continue;
      }
      seenEndpoints.add(epKey);
      afterEndpointDedup.push(node);
    }

    // 3b. Cross-source exit-IP deduplication:
    // - Multiple distinct entry lines within the SAME source sharing an exitIp are NEVER merged.
    // - When DIFFERENT sources collide on the same probed exitIp, keep the best-scoring source
    //   (manual > alive > residential > lowest latency > lowest multiplier) and block duplicates from other sources.
    const exitIpGroups = new Map<
      string,
      Map<string, { nodes: ProxyNode[]; bestRank: ReturnType<typeof rankNodeForCrossSourceDedup> }>
    >();

    for (let idx = 0; idx < afterEndpointDedup.length; idx += 1) {
      const node = afterEndpointDedup[idx];
      if (!node) continue;
      const health = nodeHealthMap?.get(computeNodeHealthKey(node));
      const exitIp = health?.exitIp?.trim().toLowerCase();
      if (!exitIp) continue;
      const srcKey = getNodeSourceKey(node);
      const rank = rankNodeForCrossSourceDedup(node, health, idx);
      let bySrc = exitIpGroups.get(exitIp);
      if (!bySrc) {
        bySrc = new Map();
        exitIpGroups.set(exitIp, bySrc);
      }
      const existing = bySrc.get(srcKey);
      if (!existing) {
        bySrc.set(srcKey, { nodes: [node], bestRank: rank });
      } else {
        existing.nodes.push(node);
        if (compareCrossSourceRank(rank, existing.bestRank) < 0) {
          existing.bestRank = rank;
        }
      }
    }

    const droppedNodeIds = new Map<string, string>();
    for (const [exitIp, bySrc] of exitIpGroups) {
      if (bySrc.size <= 1) continue; // Same-source multi-entry: keep all!
      let winnerSrc = '';
      let winnerRank: ReturnType<typeof rankNodeForCrossSourceDedup> | null = null;
      for (const [srcKey, entry] of bySrc) {
        if (!winnerRank || compareCrossSourceRank(entry.bestRank, winnerRank) < 0) {
          winnerSrc = srcKey;
          winnerRank = entry.bestRank;
        }
      }
      for (const [srcKey, entry] of bySrc) {
        if (srcKey === winnerSrc) continue;
        for (const loser of entry.nodes) {
          droppedNodeIds.set(loser.id, `dedup_exit_ip:${exitIp}`);
        }
      }
    }

    surviving = [];
    for (const node of afterEndpointDedup) {
      const dropReason = droppedNodeIds.get(node.id);
      if (dropReason) {
        dedupedCount += 1;
        blocked.push({ node, reason: dropReason });
        continue;
      }
      surviving.push(node);
    }
  } else {
    surviving = afterFilter;
  }

  if (inputNodeCount > 0 && surviving.length === 0) {
    diagnostics.push({
      code: 'PIPELINE_ALL_NODES_FILTERED',
      severity: 'warn',
      stage: 'pipeline',
      message: `All ${inputNodeCount} input nodes were excluded by global in-place cleaning.`,
      hint: 'Check cleaning_config switches (stripInfoNodes, stripDeadNodes, maxRate, regions).',
    });
  }

  // Step 4: Naming (`raw` preserves original names; `standard` / `ai_focused` / `geek_full` use canonical templates)
  const canonicalStyle = normalizeRenameStyle(config.renameStyle);
  if (canonicalStyle === 'raw') {
    const uniqueNames = disambiguateNodeNames(surviving.map((n) => n.name));
    const available = surviving.map((node, idx) => ({
      ...node,
      name: uniqueNames[idx] ?? node.name,
    }));
    const renamePreview: PipelineRenameEntry[] = available.map((node, idx) => ({
      nodeId: node.id,
      originalName: surviving[idx]?.name ?? node.name,
      finalName: node.name,
      sourceName: node.meta?.sourceName ?? '',
      region: node.meta?.detectedRegion ?? detectNodeRegion(surviving[idx]?.name ?? node.name),
    }));
    return {
      available,
      blocked,
      inputNodeCount,
      filteredOutCount,
      dedupedCount,
      renamePreview,
      diagnostics,
    };
  }

  const renamed = runNodePipeline(
    surviving,
    buildCleaningPipeline(config, canonicalStyle),
    nodeHealthMap,
    { renameStyle: canonicalStyle },
  );
  diagnostics.push(...renamed.diagnostics);

  return {
    available: renamed.nodes,
    blocked,
    inputNodeCount,
    filteredOutCount,
    dedupedCount,
    renamePreview: renamed.renamePreview,
    diagnostics,
  };
}

/**
 * Layer 2 virtual node pool filtering applied on top of cleaned nodes.
 * - `onlyQuality`: manual nodes always pass; subscription nodes without probed `ispType`
 *   are strictly excluded (never silently relaxed), and a `POOL_QUALITY_MISSING_HEALTH`
 *   warning diagnostic is emitted so UI / MCP / compilers surface the gap clearly.
 */
export function applyVirtualNodePoolFilter(
  cleanedNodes: readonly ProxyNode[],
  pool: VirtualPoolFilterSpec,
  nodeHealthMap?: ReadonlyMap<string, NodeHealthDto>,
): PoolFilterResult {
  const diagnostics: Diagnostic[] = [];
  const sourceAllow = new Set((pool.sourceIds ?? []).filter(Boolean));
  const manualAllow = new Set((pool.manualNodeIds ?? []).filter(Boolean));
  const includeAllManual = pool.includeAllManualNodes ?? true;
  const regionAllow = new Set(
    (pool.regions ?? []).map((r) => r.trim().toUpperCase()).filter(Boolean),
  );
  const regionExclude = new Set(
    (pool.excludeRegions ?? []).map((r) => r.trim().toUpperCase()).filter(Boolean),
  );

  let totalSubscriptionCandidates = 0;
  let missingHealthCount = 0;
  const out: ProxyNode[] = [];

  for (const node of cleanedNodes) {
    const isManual = Boolean(node.meta?.isManual);
    if (isManual) {
      if (!includeAllManual && !manualAllow.has(node.id)) continue;
    } else if (sourceAllow.size > 0) {
      const sid = node.meta?.sourceId ?? '';
      if (!sourceAllow.has(sid)) continue;
    }

    const health = nodeHealthMap?.get(computeNodeHealthKey(node));
    const region = (
      node.meta?.detectedRegion ??
      detectNodeRegion(node.name) ??
      health?.exitRegion ??
      ''
    ).toUpperCase();

    if (regionAllow.size > 0 && (!region || !regionAllow.has(region))) continue;
    if (regionExclude.size > 0 && region && regionExclude.has(region)) continue;

    if (pool.onlyQuality) {
      if (!isManual) {
        totalSubscriptionCandidates += 1;
        if (!health?.ispType) {
          missingHealthCount += 1;
          continue;
        }
        if (health.ispType !== 'residential') {
          continue;
        }
      }
    }

    out.push(node);
  }

  if (pool.onlyQuality && missingHealthCount > 0) {
    diagnostics.push({
      code: 'POOL_QUALITY_MISSING_HEALTH',
      severity: 'warn',
      stage: 'pipeline',
      message: `High-quality pool strictly excluded ${missingHealthCount}/${totalSubscriptionCandidates} subscription node(s) lacking probed ISP health data (ispType).`,
      hint: 'Run node probe on Node Docker or push probe results via /api/probes/ingest for Cloudflare Workers.',
    });
  }

  return {
    nodes: out,
    missingHealthCount,
    totalSubscriptionCandidates,
    diagnostics,
  };
}
