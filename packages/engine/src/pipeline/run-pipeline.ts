import type { Diagnostic, NodePipeline, ProxyNode } from '@subdeck/shared';
import { deduplicateNodes } from './dedup';
import { detectNodeRegion, evaluateEmojiTag } from './emoji';
import { filterNodes } from './filter';
import {
  applyFlagFronting,
  applySourcePrefix,
  applyStringReplacements,
  disambiguateNodeNames,
  insertEmojiAfterPrefix,
  normalizeNodeWhitespace,
  splitSourcePrefix,
  stripOldEmojis,
} from './rename';

export interface PipelineRunResult {
  nodes: ProxyNode[];
  inputNodeCount: number;
  filteredOutCount: number;
  dedupedCount: number;
  diagnostics: Diagnostic[];
}

/**
 * Execute the canonical 5-stage node processing pipeline:
 *  Stage A: `exclude_remarks` + visual filters (BEFORE `[source]` prefix!)
 *  Stage B: Deduplication
 *  Stage C: Optional `[source]` prefixing (`prefixTag || sourceName`)
 *  Stage D: Flag-fronting (`rename=`) preserving `[source]` prefix & collapsing spaces
 *  Stage E: Emoji tagging (364 rules + custom) + string replacements + whitespace + unique name disambiguation
 */
export function runNodePipeline(
  inputNodes: readonly ProxyNode[],
  pipeline: NodePipeline,
): PipelineRunResult {
  const diagnostics: Diagnostic[] = [];
  const inputNodeCount = inputNodes.length;

  // Stage A: Exclude remarks + visual filters (pre-source-prefix)
  const { surviving, filteredOutCount } = filterNodes(inputNodes, pipeline.filters);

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

  // Stage C, D, E: Prefix -> Flag-fronting -> Emoji tagging -> Replacements -> Whitespace
  const renamedNames: string[] = [];
  const processedNodes: ProxyNode[] = [];

  for (const node of dedupedNodes) {
    // Stage C: Source prefixing
    let name = applySourcePrefix(node.name, node.meta, pipeline.rename.sourcePrefix);

    // Optional removeOldEmoji before fronting/tagging
    if (pipeline.rename.emojiTagging.enabled && pipeline.rename.emojiTagging.removeOldEmoji) {
      name = stripOldEmojis(name);
    }

    // Stage D: Flag-fronting
    if (pipeline.rename.flagFronting) {
      name = applyFlagFronting(name);
    }

    // Stage E: Emoji tagging (evaluated against node body so [Source] doesn't pollute matching)
    let detectedRegion = node.meta?.detectedRegion;
    if (pipeline.rename.emojiTagging.enabled) {
      const { body } = splitSourcePrefix(name);
      const matchedEmoji = evaluateEmojiTag(body, pipeline.rename.emojiTagging);
      if (matchedEmoji) {
        name = insertEmojiAfterPrefix(name, matchedEmoji);
      }
      detectedRegion = detectNodeRegion(body) ?? detectedRegion;
    }

    // Custom string replacements
    if (pipeline.rename.replacements.length > 0) {
      name = applyStringReplacements(name, pipeline.rename.replacements);
    }

    // Normalize whitespace
    if (pipeline.rename.normalizeWhitespace) {
      name = normalizeNodeWhitespace(name);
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
    name: finalNames[idx]!,
  }));

  return {
    nodes: finalNodes,
    inputNodeCount,
    filteredOutCount,
    dedupedCount,
    diagnostics,
  };
}
