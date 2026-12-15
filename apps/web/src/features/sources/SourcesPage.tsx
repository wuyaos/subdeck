import type { SourceHealthScorecard } from '@subdeck/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { ClientLaunchModal } from '@/components/ClientLaunchModal';
import { NodeQualityExplorer } from '@/features/probes';
import { ManualNodesSection } from './components/ManualNodesSection';
import { SourceCardList } from './components/SourceCardList';
import { SourceFormModal } from './components/SourceFormModal';
import { SourceNodesPreviewModal } from './components/SourceNodesPreviewModal';
import { SourceSyncSummaryBar } from './components/SourceSyncSummaryBar';
import { useSourcesActions } from './hooks/useSourcesActions';
import { ManualNodeModal, UriImportPane } from './manual-node';

export function SourcesPage() {
  const [subTab, setSubTab] = useState<'sources' | 'manual' | 'quality'>('sources');
  const [focusSourceId, setFocusSourceId] = useState<string | null>(null);
  const healthQuery = useQuery({
    queryKey: queryKeys.probes.health(),
    queryFn: api.getProbeHealth,
  });
  const scorecardBySourceId = useMemo(() => {
    const map = new Map<string, SourceHealthScorecard>();
    for (const sc of healthQuery.data?.scorecards ?? []) {
      map.set(sc.sourceId, sc);
    }
    return map;
  }, [healthQuery.data?.scorecards]);

  const {
    sourceModalOpen,
    setSourceModalOpen,
    editingSourceId,
    sourceForm,
    setSourceForm,
    viewingSource,
    setViewingSource,
    importModalOpen,
    setImportModalOpen,
    importInput,
    setImportInput,
    importTags,
    setImportTags,
    importSourceId,
    setImportSourceId,
    nodeModalOpen,
    setNodeModalOpen,
    editingNode,
    setEditingNode,
    launchState,
    setLaunchState,
    sourcesQuery,
    sourceNodesQuery,
    syncMutation,
    syncAllMutation,
    deleteSourceMutation,
    importUriMutation,
    saveManualNodeMutation,
    toggleManualNodeMutation,
    deleteManualNodeMutation,
    openCreateSource,
    openEditSource,
    openLaunchSource,
    openEditManualNode,
    sources,
    manualNodes,
  } = useSourcesActions();

  return (
    <div className="space-y-3">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
            订阅与节点池
          </h1>
          <span className="hidden text-xs text-slate-500 dark:text-slate-400 sm:inline">
            订阅源快照、自建节点与六维质量体检
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200/80 bg-slate-100/70 p-1 text-xs dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setSubTab('sources')}
              className={`cursor-pointer rounded-lg px-3 py-1.5 font-medium transition-all ${
                subTab === 'sources'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              订阅源 ({sources.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('manual')}
              className={`cursor-pointer rounded-lg px-3 py-1.5 font-medium transition-all ${
                subTab === 'manual'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              自建节点 ({manualNodes.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setFocusSourceId(null);
                setSubTab('quality');
              }}
              className={`cursor-pointer rounded-lg px-3 py-1.5 font-medium transition-all ${
                subTab === 'quality'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              质量体检
            </button>
          </div>
        </div>
      </div>

      {subTab === 'quality' ? (
        <NodeQualityExplorer focusSourceId={focusSourceId} />
      ) : subTab === 'sources' ? (
        <div className="space-y-3">
          <SourceSyncSummaryBar
            sources={sources}
            syncAllMutation={syncAllMutation}
            onAdd={openCreateSource}
          />

          <SourceCardList
            sources={sources}
            isLoading={sourcesQuery.isLoading}
            syncMutation={syncMutation}
            deleteSourceMutation={deleteSourceMutation}
            openCreateSource={openCreateSource}
            openEditSource={openEditSource}
            openLaunchSource={openLaunchSource}
            onViewNodes={setViewingSource}
            scorecardBySourceId={scorecardBySourceId}
            onInspectQuality={(sourceId) => {
              setFocusSourceId(sourceId);
              setSubTab('quality');
            }}
          />
        </div>
      ) : (
        <ManualNodesSection
          manualNodes={manualNodes}
          onOpenImport={() => setImportModalOpen(true)}
          onCreateNode={() => {
            setEditingNode(null);
            setNodeModalOpen(true);
          }}
          onEditNode={openEditManualNode}
          toggleManualNodeMutation={toggleManualNodeMutation}
          deleteManualNodeMutation={deleteManualNodeMutation}
        />
      )}

      {/* Add/Edit Source Modal */}
      <SourceFormModal
        open={sourceModalOpen}
        onClose={() => setSourceModalOpen(false)}
        editingSourceId={editingSourceId}
        sourceForm={sourceForm}
        setSourceForm={setSourceForm}
        setSourceModalOpen={setSourceModalOpen}
      />

      <SourceNodesPreviewModal
        source={viewingSource}
        nodes={sourceNodesQuery.data}
        isLoading={sourceNodesQuery.isLoading}
        onClose={() => setViewingSource(null)}
        onLaunch={openLaunchSource}
      />

      {/* Batch URI / Base64 / YAML Import Modal */}
      <UriImportPane
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        sources={sources}
        importInput={importInput}
        setImportInput={setImportInput}
        importTags={importTags}
        setImportTags={setImportTags}
        importSourceId={importSourceId}
        setImportSourceId={setImportSourceId}
        importUriMutation={importUriMutation}
      />

      {/* Single Manual Node Creator/Editor */}
      <ManualNodeModal
        open={nodeModalOpen}
        onClose={() => setNodeModalOpen(false)}
        editing={editingNode}
        sources={sources}
        saving={saveManualNodeMutation.isPending}
        onSubmit={(payload) => saveManualNodeMutation.mutate(payload)}
      />

      <ClientLaunchModal
        open={Boolean(launchState?.open)}
        onClose={() => setLaunchState(null)}
        title={launchState?.title ?? ''}
        url={launchState?.url ?? ''}
      />
    </div>
  );
}
