import type { ClientViewSnapshot, Diagnostic, TargetRef, TemplateIRv1 } from '@subdeck/shared';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { TopologyGraphView } from '@/components/topology';
import { buildLocalTopologyGraph } from '@/lib/ir-utils';
import { resolveEffectiveSourceIds } from '../lib/resolve-preview-sources';
import { GraphNodeCard } from './components/GraphNodeCard';
import {
  type InspectorTargetClient,
  type InspectorViewMode,
  type PlatformOverride,
  VisualGraphHeader,
} from './components/VisualGraphHeader';
import { LiveCompiledCodePane } from './LiveCompiledCodePane';

export function ClientVisualGraph({
  templateId,
  ir,
  readOnly,
  selectedEditorKey,
  highlightedGroupId,
  onSelectEditorItem,
  onReorderNormalGroups,
  onOpenRuleCatalogForTarget,
}: {
  templateId: string | null;
  ir: TemplateIRv1;
  readOnly: boolean;
  selectedEditorKey: string | null;
  highlightedGroupId: string | null;
  onSelectEditorItem: (kind: 'group' | 'relay', id: string) => void;
  onReorderNormalGroups: (fromGroupId: string, toGroupId: string) => void;
  onOpenRuleCatalogForTarget: (target: TargetRef) => void;
}) {
  const [targetClient, setTargetClient] = useState<InspectorTargetClient>('mihomo');
  const [platformFilter, setPlatformFilter] = useState<PlatformOverride>('auto');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<InspectorViewMode>('cards');
  const [expandedCards, setExpandedCards] = useState<Set<string>>(() => new Set());
  const [showPruned, setShowPruned] = useState(false);
  const [draggingGroupId, setDraggingGroupId] = useState<string | null>(null);
  const [dragOverGroupId, setDragOverGroupId] = useState<string | null>(null);

  const [debouncedIr, setDebouncedIr] = useState(ir);
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedIr(ir), 260);
    return () => window.clearTimeout(t);
  }, [ir]);

  const sourcesQuery = useQuery({ queryKey: queryKeys.sources.all(), queryFn: api.listSources });
  const enabledSources = useMemo(
    () => (sourcesQuery.data ?? []).filter((s) => s.enabled),
    [sourcesQuery.data],
  );
  const effectiveSourceIds = useMemo(
    () => resolveEffectiveSourceIds(enabledSources, sourceFilter),
    [enabledSources, sourceFilter],
  );

  const previewQuery = useQuery({
    queryKey: [
      ...queryKeys.templates.clientView(
        templateId,
        targetClient === 'singbox' ? 'singbox' : 'mihomo',
        sourceFilter,
        debouncedIr,
      ),
      targetClient,
      platformFilter,
      effectiveSourceIds,
    ],
    queryFn: () =>
      api.previewTemplate(templateId!, {
        ir: debouncedIr,
        target: targetClient,
        sourceIds: effectiveSourceIds,
        includeAllManualNodes: true,
        manualNodeIds: [],
        queryOverrides: platformFilter === 'auto' ? {} : { platform: platformFilter },
      }),
    enabled: Boolean(templateId) && sourcesQuery.isSuccess,
    placeholderData: (prev) => prev,
    staleTime: 10_000,
  });

  const clientView: ClientViewSnapshot | undefined = previewQuery.data?.clientView;
  const diagnostics: Diagnostic[] = previewQuery.data?.diagnostics ?? [];
  const localTopology = useMemo(() => buildLocalTopologyGraph(ir), [ir]);
  const cycleDiagnostics = useMemo(
    () =>
      diagnostics.filter(
        (d) => d.code === 'CHAIN_CYCLE_DETECTED' || d.code === 'CHAIN_CYCLE_BROKEN',
      ),
    [diagnostics],
  );

  const toggleExpandCard = (id: string) =>
    setExpandedCards((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  const allExpanded = !!clientView?.groups.length && expandedCards.size >= clientView.groups.length;
  const effectiveViewMode: InspectorViewMode = targetClient === 'mihomo-js' ? 'code' : viewMode;

  return (
    <div className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
      <VisualGraphHeader
        isFetching={previewQuery.isFetching}
        isSynced={previewQuery.isSuccess && !previewQuery.isFetching}
        clientView={clientView}
        targetClient={targetClient}
        setTargetClient={(fmt) => {
          setTargetClient(fmt);
          if (fmt === 'mihomo-js') setViewMode('code');
        }}
        platformFilter={platformFilter}
        setPlatformFilter={setPlatformFilter}
        sourceFilter={sourceFilter}
        setSourceFilter={setSourceFilter}
        enabledSources={enabledSources}
        viewMode={effectiveViewMode}
        setViewMode={setViewMode}
        allExpanded={allExpanded}
        expandAll={() =>
          clientView && setExpandedCards(new Set(clientView.groups.map((g) => g.id)))
        }
        collapseAll={() => setExpandedCards(new Set())}
        cycleDiagnostics={cycleDiagnostics}
      />

      {effectiveViewMode === 'code' ? (
        <LiveCompiledCodePane
          content={previewQuery.data?.content ?? ''}
          targetClient={targetClient}
          isFetching={previewQuery.isFetching}
        />
      ) : effectiveViewMode === 'topology' ? (
        <div className="p-3">
          <TopologyGraphView
            graph={previewQuery.data?.topology ?? localTopology}
            onSelectGroupId={(gid) => {
              const cleanId = gid.replace(/:exit$/, '');
              const isRelay = (ir.relayGroups ?? []).some((r) => r.id === cleanId);
              onSelectEditorItem(isRelay ? 'relay' : 'group', cleanId);
            }}
          />
        </div>
      ) : (
        <div className="max-h-[calc(100vh-14rem)] space-y-2 overflow-y-auto p-3">
          {!templateId ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-400 dark:border-slate-700">
              请先选择或克隆一个模板以查看实时客户端策略视图
            </div>
          ) : previewQuery.isLoading && !clientView ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
              正在按当前模板实时编译策略视图...
            </div>
          ) : !clientView || clientView.groups.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-700">
              当前筛选下无有效策略组
            </div>
          ) : (
            clientView.groups.map((group) => (
              <GraphNodeCard
                key={group.id}
                group={group}
                readOnly={readOnly}
                selectedEditorKey={selectedEditorKey}
                highlightedGroupId={highlightedGroupId}
                expandedCards={expandedCards}
                draggingGroupId={draggingGroupId}
                dragOverGroupId={dragOverGroupId}
                setDraggingGroupId={setDraggingGroupId}
                setDragOverGroupId={setDragOverGroupId}
                onSelectEditorItem={onSelectEditorItem}
                onReorderNormalGroups={onReorderNormalGroups}
                onOpenRuleCatalogForTarget={onOpenRuleCatalogForTarget}
                toggleExpandCard={toggleExpandCard}
              />
            ))
          )}

          {clientView && (
            <div className="space-y-1.5 pt-1">
              {clientView.prunedGroups.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40">
                  <button
                    type="button"
                    onClick={() => setShowPruned((v) => !v)}
                    className="flex w-full cursor-pointer items-center justify-between px-2.5 py-1.5 text-left text-[11px] font-medium text-slate-600 dark:text-slate-300"
                  >
                    <span>已清理 / 折叠 ({clientView.prunedGroups.length})</span>
                    {showPruned ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                  </button>
                  {showPruned && (
                    <div className="space-y-1 border-t border-slate-200/70 px-2.5 py-1.5 dark:border-slate-700/70">
                      {clientView.prunedGroups.map((pg) => (
                        <div
                          key={pg.id}
                          onClick={() =>
                            onSelectEditorItem(
                              pg.editorKind === 'group' ? 'group' : 'relay',
                              pg.editorId,
                            )
                          }
                          className="flex cursor-pointer items-center justify-between gap-2 rounded px-1.5 py-0.5 text-[11px] hover:bg-white dark:hover:bg-slate-900"
                        >
                          <span className="font-medium text-slate-700 dark:text-slate-200">
                            {pg.name}
                          </span>
                          <span className="truncate text-[10px] text-slate-500">{pg.reason}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                <span>
                  最终出口：<strong>{clientView.finalTargetName}</strong>
                </span>
                {targetClient === 'singbox' && clientView.rejectedRuleCount > 0 && (
                  <span className="text-[10px] text-slate-500">
                    内置 {clientView.rejectedRuleCount} 条直出拦截
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
