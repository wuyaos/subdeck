import { Zap } from 'lucide-react';
import { useState } from 'react';
import { ClientLaunchModal } from '@/components/ClientLaunchModal';
import { Badge, Button, Modal } from '@/components/ui/Primitives';
import { NodeQualityExplorer } from '@/features/probes';
import { ManualNodesSection } from './components/ManualNodesSection';
import { SourceCardList } from './components/SourceCardList';
import { SourceFormModal } from './components/SourceFormModal';
import { SourceSyncSummaryBar } from './components/SourceSyncSummaryBar';
import { useSourcesActions } from './hooks/useSourcesActions';
import { ManualNodeModal, UriImportPane } from './manual-node';

export function SourcesPage() {
  const [subTab, setSubTab] = useState<'sources' | 'manual' | 'quality'>('sources');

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
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            订阅与节点池
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            管理机场订阅源快照缓存（失败自动降级）与自建落地节点
          </p>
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
              onClick={() => setSubTab('quality')}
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
        <NodeQualityExplorer />
      ) : subTab === 'sources' ? (
        <div className="space-y-4">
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

      {/* View Source Parsed Nodes Modal */}
      <Modal
        open={Boolean(viewingSource)}
        onClose={() => setViewingSource(null)}
        title={`节点列表 / ${viewingSource?.name ?? ''}`}
        subtitle="当前最新快照解析结果（凭据已脱敏）"
        maxWidth="max-w-3xl"
      >
        {viewingSource?.kind === 'subscription' && (
          <div className="flex justify-end pb-3">
            <Button
              size="xs"
              variant="primary"
              className="gap-1 shadow-xs"
              onClick={() => openLaunchSource(viewingSource!)}
              title="一键调起 Clash、小火箭等客户端导入此源"
            >
              <Zap className="h-3.5 w-3.5 fill-current" /> 调起客户端导入此源
            </Button>
          </div>
        )}
        {sourceNodesQuery.isLoading ? (
          <div className="py-12 text-center text-xs text-slate-400">正在加载节点...</div>
        ) : (sourceNodesQuery.data?.length ?? 0) === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400">
            暂无缓存节点，请先点击同步按钮拉取订阅。
          </div>
        ) : (
          <div className="max-h-[60vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2 font-medium">#</th>
                  <th className="px-3 py-2 font-medium">名称</th>
                  <th className="px-3 py-2 font-medium">协议</th>
                  <th className="px-3 py-2 font-medium">服务器</th>
                  <th className="px-3 py-2 font-medium">传输/TLS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sourceNodesQuery.data!.map((n, idx) => (
                  <tr
                    key={`${n.id}-${idx}`}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-3 py-2 font-mono text-slate-400">{idx + 1}</td>
                    <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                      {n.name}
                    </td>
                    <td className="px-3 py-2">
                      <Badge tone="indigo">{n.protocol}</Badge>
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-400">
                      {n.server}:{n.port}
                    </td>
                    <td className="px-3 py-2 text-slate-500 dark:text-slate-400">
                      {n.transport?.type ?? 'tcp'}
                      {n.tls?.enabled ? (n.tls.reality ? ' / Reality' : ' / TLS') : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>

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
