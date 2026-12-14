import type { NodePipeline, ProxyNode, RedactedProxyNode } from '@subdeck/shared';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { SANDBOX_SAMPLE_NODES } from './sandbox-samples';
import {
  buildHealthIndex,
  buildPipelineHealthMap,
  buildRealNodePool,
  computeSandboxView,
  describeNodeBadge,
  type NodeHealthIndex,
  resolveNodeHealthRow,
  type SandboxMode,
  type SandboxNodeBadge,
  type SandboxView,
} from './sandbox-view';

/** 真实池下重命名前后对照抽样条数。 */
export const REAL_RENAME_SAMPLE_LIMIT = 8;
/** 真实池节点列表最多展示条数（防止面板过长）。 */
export const REAL_NODE_LIST_LIMIT = 60;

/** 真实池节点列表行：节点 + 体检徽章。 */
export interface RealNodeListRow {
  node: ProxyNode;
  badge: SandboxNodeBadge;
}

/** NodePipelineTab 沙盒状态（数据源切换 + 实时视图模型）。 */
export interface PipelineSandboxState {
  mode: SandboxMode;
  setMode: (mode: SandboxMode) => void;
  /** 真实池确认加载过且为空：禁用「真实节点池」选项并给空态。 */
  realPoolEmpty: boolean;
  realLoading: boolean;
  realError: string | null;
  view: SandboxView;
  /** 真实池节点列表（截断到 REAL_NODE_LIST_LIMIT）。 */
  realNodeRows: RealNodeListRow[];
  realNodeTotal: number;
}

/**
 * 沙盒数据源 hook：示例模式零请求；真实模式复用统一 queryKeys 缓存
 * （sources.all / sources.nodes(id) / manualNodes.all / probes.health）。
 */
export function usePipelineSandbox(pipeline: NodePipeline): PipelineSandboxState {
  const [mode, setMode] = useState<SandboxMode>('sample');
  const [realPoolEmpty, setRealPoolEmpty] = useState(false);
  const realEnabled = mode === 'real';

  const sourcesQuery = useQuery({
    queryKey: queryKeys.sources.all(),
    queryFn: api.listSources,
    enabled: realEnabled,
  });
  const manualNodesQuery = useQuery({
    queryKey: queryKeys.manualNodes.all(),
    queryFn: api.listManualNodes,
    enabled: realEnabled,
  });
  const healthQuery = useQuery({
    queryKey: queryKeys.probes.health(),
    queryFn: api.getProbeHealth,
    enabled: realEnabled,
  });

  const enabledSources = useMemo(
    () => (sourcesQuery.data ?? []).filter((source) => source.enabled),
    [sourcesQuery.data],
  );
  const sourceNodesQueries = useQueries({
    queries: enabledSources.map((source) => ({
      queryKey: queryKeys.sources.nodes(source.id),
      queryFn: () => api.listSourceNodes(source.id),
      enabled: realEnabled,
    })),
  });

  const realNodes = useMemo<ProxyNode[]>(() => {
    if (!realEnabled) return [];
    const sourceNodesBySource: Record<string, RedactedProxyNode[]> = {};
    enabledSources.forEach((source, i) => {
      const data = sourceNodesQueries[i]?.data;
      if (data) sourceNodesBySource[source.id] = data;
    });
    return buildRealNodePool({
      sources: sourcesQuery.data ?? [],
      sourceNodesBySource,
      manualNodes: manualNodesQuery.data ?? [],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sourceNodesQueries 为 useQueries 聚合结果
  }, [realEnabled, sourcesQuery.data, manualNodesQuery.data, enabledSources, sourceNodesQueries]);

  const healthIndex = useMemo<NodeHealthIndex>(
    () => buildHealthIndex(healthQuery.data?.nodes ?? []),
    [healthQuery.data],
  );
  const healthMap = useMemo(
    () => buildPipelineHealthMap(realNodes, healthIndex),
    [realNodes, healthIndex],
  );
  const badgesById = useMemo(() => {
    const map = new Map<string, SandboxNodeBadge>();
    for (const node of realNodes) {
      map.set(node.id, describeNodeBadge(resolveNodeHealthRow(node, healthIndex)));
    }
    return map;
  }, [realNodes, healthIndex]);

  const realLoading =
    realEnabled &&
    (sourcesQuery.isLoading ||
      manualNodesQuery.isLoading ||
      enabledSources.some((_source, i) => sourceNodesQueries[i]?.isLoading === true));
  const realError =
    sourcesQuery.error?.message ??
    manualNodesQuery.error?.message ??
    sourceNodesQueries.find((q) => q.error)?.error?.message ??
    null;

  // 真实池加载完成且为空：记住结论，之后在示例模式也禁用真实选项。
  const realSettled =
    realEnabled &&
    !realLoading &&
    !realError &&
    sourcesQuery.isSuccess &&
    manualNodesQuery.isSuccess;
  if (realSettled && realNodes.length === 0 && !realPoolEmpty) {
    setRealPoolEmpty(true);
  }

  const view = useMemo(
    () =>
      computeSandboxView(
        realEnabled ? realNodes : SANDBOX_SAMPLE_NODES,
        pipeline,
        realEnabled ? healthMap : undefined,
        realEnabled ? { renameSampleLimit: REAL_RENAME_SAMPLE_LIMIT, badgesById } : undefined,
      ),
    [realEnabled, realNodes, pipeline, healthMap, badgesById],
  );

  const realNodeRows = useMemo<RealNodeListRow[]>(
    () =>
      realNodes.slice(0, REAL_NODE_LIST_LIMIT).map((node) => ({
        node,
        badge: badgesById.get(node.id) ?? { alive: null, latencyMs: null, region: null },
      })),
    [realNodes, badgesById],
  );

  return {
    mode,
    setMode,
    realPoolEmpty: realPoolEmpty && !realLoading,
    realLoading,
    realError,
    view,
    realNodeRows,
    realNodeTotal: realNodes.length,
  };
}
