import { computeNodeHealthKey, type PipelineRunResult, runNodePipeline } from '@subdeck/engine';
import type {
  ManualNodeDto,
  NodeHealthDto,
  NodeHealthListResponse,
  NodePipeline,
  ProxyNode,
  RedactedProxyNode,
  SourceSummaryDto,
} from '@subdeck/shared';

/** 沙盒数据源模式：内置示例 / 真实节点池。 */
export type SandboxMode = 'sample' | 'real';

/** 真实节点池组装所需的外部数据（来自统一 queryKeys 缓存）。 */
export interface RealNodePoolInput {
  sources: SourceSummaryDto[];
  sourceNodesBySource: Record<string, RedactedProxyNode[]>;
  manualNodes: ManualNodeDto[];
}

/** 体检列表单行（NodeHealthListResponse['nodes'][number] 的结构化别名）。 */
export type NodeHealthRow = NodeHealthListResponse['nodes'][number];

/** 以节点 id / dedupKey 双通道索引体检结果。 */
export interface NodeHealthIndex {
  byId: Map<string, NodeHealthRow>;
  byKey: Map<string, NodeHealthRow>;
}

/** 沙盒实时统计（输入 → 过滤剔除 → 去重 → 重命名终态）。 */
export interface SandboxStats {
  inputNodeCount: number;
  filteredOutCount: number;
  dedupedCount: number;
  finalCount: number;
}

/** 节点池列表行的体检徽章信息（无体检数据时 alive 为 null）。 */
export interface SandboxNodeBadge {
  alive: boolean | null;
  latencyMs: number | null;
  region: string | null;
}

/** computeSandboxView 的完整视图模型。 */
export interface SandboxView {
  stats: SandboxStats;
  excludedNodes: PipelineRunResult['excludedNodes'];
  renamePreview: PipelineRunResult['renamePreview'];
  /** 重命名前后对照抽样（真实池下按 renameSampleLimit 截取）。 */
  renamedSamples: PipelineRunResult['renamePreview'];
  diagnostics: PipelineRunResult['diagnostics'];
  /** 真实池节点 id → 体检徽章（示例模式为空 Map）。 */
  badgesById: Map<string, SandboxNodeBadge>;
}

/**
 * 组装真实节点池：全部已启用订阅源的红acted 节点 + 手动节点（config 全量）。
 * 与服务端 gatherMeta 对齐：补 meta.sourceId/sourceName/isManual/prefixTag。
 */
export function buildRealNodePool(input: RealNodePoolInput): ProxyNode[] {
  const nodes: ProxyNode[] = [];
  for (const source of input.sources) {
    if (!source.enabled) continue;
    const redacted = input.sourceNodesBySource[source.id] ?? [];
    for (const node of redacted) {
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

/** 把体检列表建成 id + dedupKey 双索引。 */
export function buildHealthIndex(rows: readonly NodeHealthRow[]): NodeHealthIndex {
  const byId = new Map<string, NodeHealthRow>();
  const byKey = new Map<string, NodeHealthRow>();
  for (const row of rows) {
    byId.set(row.id, row);
    if (row.dedupKey && !byKey.has(row.dedupKey)) byKey.set(row.dedupKey, row);
  }
  return { byId, byKey };
}

/** 优先按节点 id 对齐体检；缺失时回退 dedupKey（凭据齐全的节点两者一致）。 */
export function resolveNodeHealthRow(
  node: ProxyNode,
  index: NodeHealthIndex,
): NodeHealthRow | undefined {
  return index.byId.get(node.id) ?? index.byKey.get(computeNodeHealthKey(node));
}

/** 把节点体检转成 runNodePipeline 第三参的 healthMap（键 = computeNodeHealthKey(node)）。 */
export function buildPipelineHealthMap(
  nodes: readonly ProxyNode[],
  index: NodeHealthIndex,
): Map<string, NodeHealthDto> {
  const map = new Map<string, NodeHealthDto>();
  for (const node of nodes) {
    const row = resolveNodeHealthRow(node, index);
    if (row?.health) map.set(computeNodeHealthKey(node), row.health);
  }
  return map;
}

/** 体检行 → 徽章展示信息。 */
export function describeNodeBadge(row: NodeHealthRow | undefined): SandboxNodeBadge {
  if (!row) return { alive: null, latencyMs: null, region: null };
  return {
    alive: row.health ? row.health.alive : null,
    latencyMs: row.health?.latencyMs ?? null,
    region: row.region ?? row.health?.exitRegion ?? null,
  };
}

/** computeSandboxView 可选项：真实池下抽样截断重命名对照。 */
export interface ComputeSandboxViewOptions {
  renameSampleLimit?: number;
  /** 真实池节点 id → 体检徽章（面板展示用，可选）。 */
  badgesById?: Map<string, SandboxNodeBadge>;
}

/**
 * 纯函数：跑一遍流水线并产出统计、剔除明细、重命名前后对照（可抽样）。
 */
export function computeSandboxView(
  nodes: readonly ProxyNode[],
  pipeline: NodePipeline,
  healthMap?: ReadonlyMap<string, NodeHealthDto>,
  options: ComputeSandboxViewOptions = {},
): SandboxView {
  const result = runNodePipeline(nodes, pipeline, healthMap);
  const limit = options.renameSampleLimit;
  const renamedSamples =
    limit !== undefined && result.renamePreview.length > limit
      ? result.renamePreview.slice(0, limit)
      : result.renamePreview;
  return {
    stats: {
      inputNodeCount: result.inputNodeCount,
      filteredOutCount: result.filteredOutCount,
      dedupedCount: result.dedupedCount,
      finalCount: result.nodes.length,
    },
    excludedNodes: result.excludedNodes,
    renamePreview: result.renamePreview,
    renamedSamples,
    diagnostics: result.diagnostics,
    badgesById: options.badgesById ?? new Map(),
  };
}
