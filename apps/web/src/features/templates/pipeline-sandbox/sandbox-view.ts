import { type PipelineRunResult, runNodePipeline } from '@subdeck/engine';
import type {
  ManualNodeDto,
  NodeHealthDto,
  NodePipeline,
  ProxyNode,
  RedactedProxyNode,
  SourceSummaryDto,
} from '@subdeck/shared';
import type { SandboxNodeBadge } from './sandbox-health';

export {
  buildHealthIndex,
  buildPipelineHealthMap,
  describeNodeBadge,
  type NodeHealthIndex,
  type NodeHealthRow,
  resolveNodeHealthRow,
  type SandboxNodeBadge,
} from './sandbox-health';

export type SandboxMode = 'sample' | 'real';

export interface RealNodePoolInput {
  sources: SourceSummaryDto[];
  sourceNodesBySource: Record<string, RedactedProxyNode[]>;
  manualNodes: ManualNodeDto[];
}

export interface SandboxStats {
  inputNodeCount: number;
  filteredOutCount: number;
  dedupedCount: number;
  finalCount: number;
  badgeInjectedCount: number;
}

export interface SandboxRenameItem {
  nodeId: string;
  rawName: string;
  finalName: string;
  region?: string;
  sourceName: string;
  healthBadge: SandboxNodeBadge | null;
  changed: boolean;
}

export interface SandboxView {
  stats: SandboxStats;
  excludedNodes: PipelineRunResult['excludedNodes'];
  renamePreview: PipelineRunResult['renamePreview'];
  renamedSamples: PipelineRunResult['renamePreview'];
  renamedItems: SandboxRenameItem[];
  diagnostics: PipelineRunResult['diagnostics'];
  badgesById: Map<string, SandboxNodeBadge>;
}

/** 组装真实节点池：全部已启用订阅源的脱敏节点 + 手动节点（config 全量）。 */
export function buildRealNodePool(input: RealNodePoolInput): ProxyNode[] {
  const nodes: ProxyNode[] = [];
  for (const source of input.sources) {
    if (!source.enabled) continue;
    for (const node of input.sourceNodesBySource[source.id] ?? []) {
      nodes.push({
        ...node,
        meta: {
          ...node.meta,
          sourceId: source.id,
          sourceName: source.name,
          isManual: false,
          prefixTag: node.meta?.prefixTag ?? source.prefixTag ?? undefined,
        },
      });
    }
  }
  for (const manual of input.manualNodes) {
    if (!manual.enabled || !manual.config) continue;
    nodes.push({
      ...manual.config,
      name: manual.name,
      meta: {
        ...manual.config.meta,
        sourceId: manual.sourceId ?? 'manual',
        sourceName: '自建',
        isManual: true,
      },
    });
  }
  return nodes;
}

export interface ComputeSandboxViewOptions {
  renameSampleLimit?: number;
  badgesById?: Map<string, SandboxNodeBadge>;
}

/** 纯函数：跑一遍流水线并产出全量对照项、统计与体检徽章注入计数。 */
export function computeSandboxView(
  nodes: readonly ProxyNode[],
  pipeline: NodePipeline,
  healthMap?: ReadonlyMap<string, NodeHealthDto>,
  options: ComputeSandboxViewOptions = {},
): SandboxView {
  const result = runNodePipeline(nodes, pipeline, healthMap);
  const badgesById = options.badgesById ?? new Map<string, SandboxNodeBadge>();
  const limit = options.renameSampleLimit;
  const renamedSamples =
    limit !== undefined && result.renamePreview.length > limit
      ? result.renamePreview.slice(0, limit)
      : result.renamePreview;

  let badgeInjectedCount = 0;
  const renamedItems: SandboxRenameItem[] = result.renamePreview.map((entry) => {
    const badge = badgesById.get(entry.nodeId);
    const healthBadge = badge && badge.alive !== null ? badge : null;
    if (healthBadge) badgeInjectedCount += 1;
    return {
      nodeId: entry.nodeId,
      rawName: entry.originalName,
      finalName: entry.finalName,
      region: entry.region,
      sourceName: entry.sourceName,
      healthBadge,
      changed: entry.originalName !== entry.finalName,
    };
  });

  return {
    stats: {
      inputNodeCount: result.inputNodeCount,
      filteredOutCount: result.filteredOutCount,
      dedupedCount: result.dedupedCount,
      finalCount: result.nodes.length,
      badgeInjectedCount,
    },
    excludedNodes: result.excludedNodes,
    renamePreview: result.renamePreview,
    renamedSamples,
    renamedItems,
    diagnostics: result.diagnostics,
    badgesById,
  };
}

export interface FilterRenamedItemsOptions {
  keyword: string;
  onlyChanged: boolean;
  onlyWithBadge: boolean;
}

/** 纯函数过滤全量重命名对照列表（关键词 / 仅看已改名 / 仅看含徽章）。 */
export function filterRenamedItems(
  items: readonly SandboxRenameItem[],
  opts: FilterRenamedItemsOptions,
): SandboxRenameItem[] {
  const q = opts.keyword.trim().toLowerCase();
  return items.filter((item) => {
    if (opts.onlyChanged && !item.changed) return false;
    if (opts.onlyWithBadge && (!item.healthBadge || item.healthBadge.alive === null)) return false;
    if (
      q &&
      !item.rawName.toLowerCase().includes(q) &&
      !item.finalName.toLowerCase().includes(q) &&
      !item.sourceName.toLowerCase().includes(q) &&
      !(item.region ?? '').toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });
}
