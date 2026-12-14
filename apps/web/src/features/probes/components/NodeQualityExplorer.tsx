import type { SourceHealthScorecard } from '@subdeck/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import { useNodeQualityFilter } from '../hooks/useNodeQualityFilter';
import { useProbeStream } from '../hooks/useProbeStream';
import { NodeQualityToolbar } from './NodeQualityToolbar';
import { NodeQualityVirtualTable } from './NodeQualityVirtualTable';

interface NodeQualityScorecardsProps {
  scorecards: SourceHealthScorecard[];
  coreAvailable: boolean;
  probing: boolean;
  onProbeSource: (sourceId: string) => void;
}

/** Per-Source Health Scorecards */
function NodeQualityScorecards({
  scorecards,
  coreAvailable,
  probing,
  onProbeSource,
}: NodeQualityScorecardsProps) {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
      {scorecards.map((sc) => {
        const alivePct =
          sc.checkedNodes > 0 ? Math.round((sc.aliveNodes / sc.checkedNodes) * 100) : 0;
        return (
          <Card key={sc.sourceId} className="space-y-2 p-3.5">
            <div className="flex items-center justify-between">
              <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                {sc.sourceName}
              </span>
              <div className="flex items-center gap-1.5">
                {sc.avgLatencyMs !== null && <Badge tone="sky">{sc.avgLatencyMs}ms</Badge>}
                <Button
                  size="xs"
                  variant="outline"
                  disabled={!coreAvailable || probing}
                  onClick={() => onProbeSource(sc.sourceId)}
                >
                  体检
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-1.5 text-center text-[11px]">
              <div className="rounded bg-slate-50 p-1.5 dark:bg-slate-800/70">
                <div className="text-slate-400">存活</div>
                <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {sc.checkedNodes > 0 ? `${alivePct}%` : '-'}
                </div>
              </div>
              <div className="rounded bg-slate-50 p-1.5 dark:bg-slate-800/70">
                <div className="text-slate-400">AI</div>
                <div className="font-semibold text-indigo-600 dark:text-indigo-400">
                  {sc.aiUnlockedNodes}
                </div>
              </div>
              <div className="rounded bg-slate-50 p-1.5 dark:bg-slate-800/70">
                <div className="text-slate-400">流媒体</div>
                <div className="font-semibold text-sky-600 dark:text-sky-400">
                  {sc.streamingUnlockedNodes}
                </div>
              </div>
              <div className="rounded bg-slate-50 p-1.5 dark:bg-slate-800/70">
                <div className="text-slate-400">家宽</div>
                <div className="font-semibold text-amber-600 dark:text-amber-400">
                  {sc.residentialNodes}
                </div>
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

/**
 * 节点质量与解锁体检中心（组合层）：数据查询、插件选择与节点选择状态在此持有，
 * 视图拆分为 NodeQualityToolbar / NodeQualityVirtualTable，流式体检与筛选分别在
 * useProbeStream / useNodeQualityFilter。
 */
export function NodeQualityExplorer() {
  const pluginsQuery = useQuery({
    queryKey: queryKeys.probes.plugins(),
    queryFn: api.getProbePlugins,
  });

  const healthQuery = useQuery({
    queryKey: queryKeys.probes.health(),
    queryFn: api.getProbeHealth,
  });

  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set());
  const [configOpen, setConfigOpen] = useState(false);
  const [selectedPlugins, setSelectedPlugins] = useState<string[] | null>(null);

  const plugins = pluginsQuery.data?.plugins ?? [];
  const activePluginIds = useMemo(() => {
    if (selectedPlugins !== null) return selectedPlugins;
    return plugins.filter((p) => p.defaultEnabled).map((p) => p.id);
  }, [plugins, selectedPlugins]);

  const allNodes = healthQuery.data?.nodes ?? [];
  const scorecards = healthQuery.data?.scorecards ?? [];
  const coreAvailable = healthQuery.data?.available ?? pluginsQuery.data?.available ?? false;

  const filter = useNodeQualityFilter(allNodes);
  const { probing, progress, runProbe } = useProbeStream();

  const toggleNodeSelect = (id: string) => {
    setSelectedNodeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const togglePlugin = (id: string) => {
    setSelectedPlugins(
      activePluginIds.includes(id)
        ? activePluginIds.filter((x) => x !== id)
        : [...activePluginIds, id],
    );
  };

  return (
    <div className="space-y-4">
      <NodeQualityToolbar
        coreAvailable={coreAvailable}
        probing={probing}
        progress={progress}
        plugins={plugins}
        activePluginIds={activePluginIds}
        selectedCount={selectedNodeIds.size}
        totalNodes={allNodes.length}
        configOpen={configOpen}
        onToggleConfig={() => setConfigOpen((v) => !v)}
        onTogglePlugin={togglePlugin}
        onSpeedTest={() =>
          runProbe(
            { nodeIds: [...selectedNodeIds], speedTest: true },
            activePluginIds,
            allNodes.length,
          )
        }
        onRunProbe={() =>
          runProbe(
            selectedNodeIds.size > 0 ? { nodeIds: [...selectedNodeIds] } : {},
            activePluginIds,
            allNodes.length,
          )
        }
        onRefresh={() => healthQuery.refetch()}
      />

      {scorecards.length > 0 && (
        <NodeQualityScorecards
          scorecards={scorecards}
          coreAvailable={coreAvailable}
          probing={probing}
          onProbeSource={(sourceId) =>
            runProbe({ sourceIds: [sourceId] }, activePluginIds, allNodes.length)
          }
        />
      )}

      <NodeQualityVirtualTable
        filter={filter}
        totalNodes={allNodes.length}
        selectedNodeIds={selectedNodeIds}
        onToggleSelect={toggleNodeSelect}
      />
    </div>
  );
}
