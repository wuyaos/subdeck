import type { NodePipeline, ProxyNode, RedactedProxyNode } from '@subdeck/shared';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

/** NodePipelineTab 沙盒状态（数据源切换 + 全量视图模型）。 */
export interface PipelineSandboxState {
  mode: SandboxMode;
  setMode: (mode: SandboxMode) => void;
  /** 真实池确认加载过且为空：给出提示，空库默认保留示例模式。 */
  realPoolEmpty: boolean;
  realLoading: boolean;
  realError: string | null;
  view: SandboxView;
}

/**
 * 沙盒数据源 hook：首次加载订阅源与自建节点列表，有真实节点时自动切入 `'real'`
 * （仅自动切换一次，绝不覆盖用户手动切换）。
 */
export function usePipelineSandbox(pipeline: NodePipeline): PipelineSandboxState {
  const [mode, setModeState] = useState<SandboxMode>('sample');
  const userToggledModeRef = useRef(false);
  const autoSelectedRef = useRef(false);
  const realEnabled = mode === 'real';

  const setMode = useCallback((next: SandboxMode) => {
    userToggledModeRef.current = true;
    setModeState(next);
  }, []);

  const sourcesQuery = useQuery({
    queryKey: queryKeys.sources.all(),
    queryFn: api.listSources,
    enabled: true,
  });
  const manualNodesQuery = useQuery({
    queryKey: queryKeys.manualNodes.all(),
    queryFn: api.listManualNodes,
    enabled: true,
  });
  const healthQuery = useQuery({
    queryKey: queryKeys.probes.health(),
    queryFn: api.getProbeHealth,
    enabled: realEnabled,
  });

  useEffect(() => {
    if (autoSelectedRef.current || userToggledModeRef.current) return;
    if (!sourcesQuery.isSuccess || !manualNodesQuery.isSuccess) return;
    autoSelectedRef.current = true;
    const hasSubNodes = sourcesQuery.data.some((s) => s.enabled && s.nodeCount > 0);
    const hasManualNodes = manualNodesQuery.data.some((m) => m.enabled && Boolean(m.config));
    if (hasSubNodes || hasManualNodes) {
      setModeState('real');
    }
  }, [
    sourcesQuery.isSuccess,
    sourcesQuery.data,
    manualNodesQuery.isSuccess,
    manualNodesQuery.data,
  ]);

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

  const realSettled =
    realEnabled &&
    !realLoading &&
    !realError &&
    sourcesQuery.isSuccess &&
    manualNodesQuery.isSuccess;
  const realPoolEmpty = realSettled && realNodes.length === 0;

  const view = useMemo(
    () =>
      computeSandboxView(
        realEnabled ? realNodes : SANDBOX_SAMPLE_NODES,
        pipeline,
        realEnabled ? healthMap : undefined,
        realEnabled ? { badgesById } : undefined,
      ),
    [realEnabled, realNodes, pipeline, healthMap, badgesById],
  );

  return {
    mode,
    setMode,
    realPoolEmpty,
    realLoading,
    realError,
    view,
  };
}
