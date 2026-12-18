import type { Diagnostic, NodeHealthDto, NodePipeline, ProxyNode } from '@subdeck/shared';
import { computeNodeHealthKey, deduplicateNodes } from './dedup';
import { detectNodeRegion, evaluateEmojiTag } from './emoji';
import { detectMultiplier, type FilteredNodeEntry, filterNodes } from './filter';
import {
  applyFlagFronting,
  applySourcePrefix,
  applyStringReplacements,
  buildCleanBadgeName,
  disambiguateNodeNames,
  extractLineTags,
  insertEmojiAfterPrefix,
  normalizeNodeWhitespace,
  splitSourcePrefix,
  stripOldEmojis,
} from './rename';

export interface PipelineRenameEntry {
  nodeId: string;
  originalName: string;
  finalName: string;
  sourceName: string;
  region?: string;
}

export interface PipelineRunResult {
  nodes: ProxyNode[];
  inputNodeCount: number;
  filteredOutCount: number;
  dedupedCount: number;
  excludedNodes: FilteredNodeEntry[];
  renamePreview: PipelineRenameEntry[];
  diagnostics: Diagnostic[];
}

const PRIORITY_BADGE_PLUGIN_IDS = [
  'openai',
  'claude',
  'gemini',
  'copilot',
  'netflix',
  'disney',
  'youtube',
  'bilibili_hmt',
  'bahamut',
  'abema',
  'dmm',
  'tiktok',
  'x_twitter',
  'tmdb',
] as const;

const INTERNAL_DIAGNOSTIC_PLUGIN_IDS = new Set(['cf_trace', 'cn_redirect']);

const DEFAULT_CLEAN_BADGES_CONFIG: NonNullable<NodePipeline['rename']['cleanBadges']> = {
  sourceLayout: 'flag_first',
  autoHideSingleSource: true,
  preserveManualName: true,
  showMultiplier: true,
  hideOneXMultiplier: true,
  extractLineTags: true,
  maxUnlockBadges: 4,
};

/**
 * Execute the canonical 5-stage node processing pipeline:
 *  Stage A: `exclude_remarks` + visual filters (BEFORE `[source]` prefix!)
 *  Stage B: Deduplication
 *  Stage C..E: Classic rename OR Clean-Badges / Custom stable-slot rename
 */
export function runNodePipeline(
  inputNodes: readonly ProxyNode[],
  pipeline: NodePipeline,
  nodeHealthMap?: ReadonlyMap<string, NodeHealthDto>,
): PipelineRunResult {
  const diagnostics: Diagnostic[] = [];
  const inputNodeCount = inputNodes.length;

  // Stage A: Exclude remarks + visual filters (pre-source-prefix)
  const { surviving, filteredOutCount, excluded } = filterNodes(inputNodes, pipeline.filters);

  // Stage B: Dedup
  const { nodes: dedupedNodes, dedupedCount } = deduplicateNodes(surviving, pipeline.dedup);

  if (inputNodeCount > 0 && dedupedNodes.length === 0) {
    diagnostics.push({
      code: 'PIPELINE_ALL_NODES_FILTERED',
      severity: 'warn',
      stage: 'pipeline',
      message: `All ${inputNodeCount} input nodes were excluded by filters or deduplication.`,
      hint: 'Check exclude_remarks, region/keyword filters, or multiplier limits.',
    });
  }

  const preset = pipeline.rename.preset ?? 'classic';
  const cleanCfg = {
    ...DEFAULT_CLEAN_BADGES_CONFIG,
    ...(pipeline.rename.cleanBadges ?? {}),
  };

  // Count distinct non-manual sources for autoHideSingleSource
  const distinctSources = new Set(
    dedupedNodes
      .filter((n) => !n.meta?.isManual)
      .map((n) => (n.meta?.prefixTag || n.meta?.sourceName || n.meta?.sourceId || '').trim())
      .filter(Boolean),
  );
  const isSingleSource = distinctSources.size <= 1;

  // Stable slot counters keyed by (sourceId, region)
  const slotCounters = new Map<string, number>();

  const renamedNames: string[] = [];
  const processedNodes: ProxyNode[] = [];
  const originalNames: string[] = [];

  for (const node of dedupedNodes) {
    originalNames.push(node.name);
    let name: string;
    let detectedRegion = node.meta?.detectedRegion ?? detectNodeRegion(node.name);

    if (preset === 'clean_badges' || preset === 'custom') {
      const sourceKey = node.meta?.sourceId ?? 'default';
      const sourceLabel = (node.meta?.prefixTag || node.meta?.sourceName || '').trim() || undefined;
      const regionKey = (detectedRegion ?? 'OTHER').toUpperCase();
      const slotKey = `${sourceKey}::${regionKey}`;
      const slotIndex = (slotCounters.get(slotKey) ?? 0) + 1;
      slotCounters.set(slotKey, slotIndex);

      const matchedEmoji = pipeline.rename.emojiTagging.enabled
        ? evaluateEmojiTag(node.name, pipeline.rename.emojiTagging)
        : undefined;
      const multiplier = node.meta?.detectedMultiplier ?? detectMultiplier(node.name);
      const lineTags = extractLineTags(node.name);
      const health = nodeHealthMap?.get(computeNodeHealthKey(node));
      const stableRegion = detectedRegion ?? health?.exitRegion ?? undefined;
      const unlockBadges: string[] = [];
      if (health) {
        if (health.ispType === 'residential' && !lineTags.includes('家宽'))
          unlockBadges.push('家宽');
        if (health.isNativeIp && !lineTags.includes('原生')) unlockBadges.push('原生');
        const nominalUpper = detectedRegion?.toUpperCase();
        const exitUpper = health.exitRegion?.toUpperCase();
        const cfUpper = health.cfRegion?.toUpperCase();
        if (nominalUpper && exitUpper && nominalUpper !== exitUpper) {
          const drift = `${nominalUpper}→${exitUpper}`;
          if (!unlockBadges.includes(drift)) unlockBadges.push(drift);
        }
        if (health.cfStatus === 'ok_drift' && exitUpper && cfUpper && exitUpper !== cfUpper) {
          const cfDrift = `${exitUpper}→${cfUpper}`;
          if (!unlockBadges.includes(cfDrift)) unlockBadges.push(cfDrift);
        }
        const priorityList: readonly string[] = PRIORITY_BADGE_PLUGIN_IDS;
        const orderedIds = [
          ...priorityList,
          ...Object.keys(health.checks).filter(
            (id) => !INTERNAL_DIAGNOSTIC_PLUGIN_IDS.has(id) && !priorityList.includes(id),
          ),
        ];
        for (const id of orderedIds) {
          if (INTERNAL_DIAGNOSTIC_PLUGIN_IDS.has(id)) continue;
          const chk = health.checks[id];
          if (chk?.ok && chk.badge && !unlockBadges.includes(chk.badge)) {
            unlockBadges.push(chk.badge);
          }
        }
      }

      name = buildCleanBadgeName({
        rawName: node.name,
        regionCode: stableRegion,
        flagEmoji: matchedEmoji ?? undefined,
        sourceLabel,
        slotIndex,
        multiplier,
        lineTags,
        unlockBadges,
        isManual: Boolean(node.meta?.isManual),
        config: cleanCfg,
        isSingleSource,
        preset,
      });

      if (pipeline.rename.replacements.length > 0) {
        name = applyStringReplacements(name, pipeline.rename.replacements);
      }
      if (pipeline.rename.normalizeWhitespace) {
        name = normalizeNodeWhitespace(name);
      }
    } else {
      // Classic Stage C: Source prefixing
      name = applySourcePrefix(node.name, node.meta, pipeline.rename.sourcePrefix);

      if (pipeline.rename.emojiTagging.enabled && pipeline.rename.emojiTagging.removeOldEmoji) {
        name = stripOldEmojis(name);
      }

      // Stage D: Flag-fronting
      if (pipeline.rename.flagFronting) {
        name = applyFlagFronting(name);
      }

      // Stage E: Emoji tagging
      if (pipeline.rename.emojiTagging.enabled) {
        const { body } = splitSourcePrefix(name);
        const matchedEmoji = evaluateEmojiTag(body, pipeline.rename.emojiTagging);
        if (matchedEmoji) {
          name = insertEmojiAfterPrefix(name, matchedEmoji);
        }
        detectedRegion = detectNodeRegion(body) ?? detectedRegion;
      }

      if (pipeline.rename.replacements.length > 0) {
        name = applyStringReplacements(name, pipeline.rename.replacements);
      }

      if (pipeline.rename.normalizeWhitespace) {
        name = normalizeNodeWhitespace(name);
      }
    }

    renamedNames.push(name);
    processedNodes.push({
      ...node,
      name,
      ...(node.meta
        ? {
            meta: {
              ...node.meta,
              ...(detectedRegion ? { detectedRegion } : {}),
            },
          }
        : {}),
    });
  }

  // Unique node-name disambiguation
  const finalNames = pipeline.rename.dedupNodeNames
    ? disambiguateNodeNames(renamedNames)
    : renamedNames;

  const finalNodes = processedNodes.map((node, idx) => ({
    ...node,
    name: finalNames[idx] ?? node.name,
  }));

  const renamePreview: PipelineRenameEntry[] = finalNodes.map((node, idx) => ({
    nodeId: node.id,
    originalName: originalNames[idx] ?? node.name,
    finalName: node.name,
    sourceName: node.meta?.sourceName ?? 'default',
    region: node.meta?.detectedRegion,
  }));

  return {
    nodes: finalNodes,
    inputNodeCount,
    filteredOutCount,
    dedupedCount,
    excludedNodes: excluded,
    renamePreview,
    diagnostics,
  };
}
