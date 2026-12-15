import type { ManualNodeDto, SourceSummaryDto } from '@subdeck/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { useToast } from '@/components/ui/Toast';

export interface SourceFormState {
  name: string;
  kind: 'subscription' | 'manual_collection';
  url: string;
  customUserAgent: string;
  useUpstreamProxy: boolean;
  prefixTag: string;
  syncIntervalMin: number;
  enabled: boolean;
}

export function useSourcesActions() {
  const qc = useQueryClient();
  const toast = useToast();

  // Source Modal state
  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [sourceForm, setSourceForm] = useState<SourceFormState>({
    name: '',
    kind: 'subscription',
    url: '',
    customUserAgent: '',
    useUpstreamProxy: false,
    prefixTag: '',
    syncIntervalMin: 360,
    enabled: true,
  });

  // View parsed nodes modal
  const [viewingSource, setViewingSource] = useState<SourceSummaryDto | null>(null);

  // Manual node modals
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importInput, setImportInput] = useState('');
  const [importTags, setImportTags] = useState('');
  const [importSourceId, setImportSourceId] = useState('');

  const [nodeModalOpen, setNodeModalOpen] = useState(false);
  const [editingNode, setEditingNode] = useState<ManualNodeDto | null>(null);
  const [launchState, setLaunchState] = useState<{
    open: boolean;
    title: string;
    url: string;
  } | null>(null);

  const sourcesQuery = useQuery({
    queryKey: queryKeys.sources.all(),
    queryFn: api.listSources,
  });

  const manualNodesQuery = useQuery({
    queryKey: queryKeys.manualNodes.all(),
    queryFn: api.listManualNodes,
  });

  const sourceNodesQuery = useQuery({
    queryKey: queryKeys.sources.nodes(viewingSource?.id),
    queryFn: () => api.listSourceNodes(viewingSource!.id),
    enabled: Boolean(viewingSource),
  });

  const syncMutation = useMutation({
    mutationFn: (id: string) => api.syncSource(id),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: queryKeys.sources.all() });
      if (res.status === 'ok') {
        toast.success('同步成功', `获取到 ${res.nodeCount} 个节点`);
      } else if (res.status === 'fallback') {
        toast.warn('拉取失败，已保留历史缓存', res.error ?? '请检查订阅链接或上游代理');
      } else {
        toast.error('同步失败', res.error ?? '未知错误');
      }
    },
    onError: (err) => toast.error('同步失败', err instanceof Error ? err.message : undefined),
  });

  const syncAllMutation = useMutation({
    mutationFn: api.syncAllSources,
    onSuccess: (results) => {
      qc.invalidateQueries({ queryKey: queryKeys.sources.all() });
      const okCount = results.filter((r) => r.status === 'ok').length;
      const failCount = results.length - okCount;
      if (failCount === 0) {
        toast.success('全部订阅同步完成', `共 ${okCount} 个订阅源更新成功`);
      } else {
        toast.warn('部分订阅同步异常', `成功 ${okCount} 个，降级/失败 ${failCount} 个`);
      }
    },
    onError: (err) => toast.error('批量同步失败', err instanceof Error ? err.message : undefined),
  });

  const deleteSourceMutation = useMutation({
    mutationFn: api.deleteSource,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.sources.all() });
      toast.success('订阅源已删除');
    },
    onError: (err) => toast.error('删除失败', err instanceof Error ? err.message : undefined),
  });

  const importUriMutation = useMutation({
    mutationFn: () =>
      api.importManualNodesUri({
        input: importInput,
        sourceId: importSourceId || null,
        tags: importTags
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
        enabled: true,
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: queryKeys.manualNodes.all() });
      setImportModalOpen(false);
      setImportInput('');
      const count = res.items?.length ?? res.importedCount ?? res.count ?? res.nodes?.length ?? 0;
      toast.success(`成功导入 ${count} 个自建节点`, res.warnings?.[0]);
    },
    onError: (err) => toast.error('批量导入失败', err instanceof Error ? err.message : undefined),
  });

  const saveManualNodeMutation = useMutation({
    mutationFn: async (payload: {
      id?: string;
      sourceId: string | null;
      tags: string[];
      enabled: boolean;
      config: ManualNodeDto['config'] & {};
    }) => {
      if (payload.id) {
        return api.updateManualNode(payload.id, {
          sourceId: payload.sourceId,
          tags: payload.tags,
          enabled: payload.enabled,
          config: payload.config,
        });
      }
      return api.createManualNode({
        sourceId: payload.sourceId,
        tags: payload.tags,
        enabled: payload.enabled,
        sortOrder: 0,
        config: payload.config,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.manualNodes.all() });
      setNodeModalOpen(false);
      toast.success(editingNode ? '节点已更新' : '节点已创建');
    },
    onError: (err) => toast.error('保存节点失败', err instanceof Error ? err.message : undefined),
  });

  const toggleManualNodeMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      api.updateManualNode(id, { enabled }),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.manualNodes.all() }),
    onError: (err) => toast.error('切换状态失败', err instanceof Error ? err.message : undefined),
  });

  const deleteManualNodeMutation = useMutation({
    mutationFn: api.deleteManualNode,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.manualNodes.all() });
      toast.success('节点已删除');
    },
  });

  const openCreateSource = () => {
    setEditingSourceId(null);
    setSourceForm({
      name: '',
      kind: 'subscription',
      url: '',
      customUserAgent: '',
      useUpstreamProxy: false,
      prefixTag: '',
      syncIntervalMin: 360,
      enabled: true,
    });
    setSourceModalOpen(true);
  };

  const openEditSource = async (id: string) => {
    try {
      const detail = await api.getSource(id);
      setEditingSourceId(id);
      setSourceForm({
        name: detail.name,
        kind: detail.kind,
        url: detail.url ?? '',
        customUserAgent: detail.customUserAgent ?? '',
        useUpstreamProxy: detail.useUpstreamProxy,
        prefixTag: detail.prefixTag ?? '',
        syncIntervalMin: detail.syncIntervalMin,
        enabled: detail.enabled,
      });
      setSourceModalOpen(true);
    } catch (err) {
      toast.error('加载订阅详情失败', err instanceof Error ? err.message : undefined);
    }
  };

  const openLaunchSource = async (src: SourceSummaryDto) => {
    try {
      const detail = await api.getSource(src.id);
      if (!detail.url) {
        toast.error('未找到该订阅源的远程链接');
        return;
      }
      setLaunchState({ open: true, title: detail.name, url: detail.url });
    } catch (err) {
      toast.error('加载订阅源链接失败', err instanceof Error ? err.message : undefined);
    }
  };

  const openEditManualNode = async (id: string) => {
    try {
      const detail = await api.getManualNode(id);
      setEditingNode(detail);
      setNodeModalOpen(true);
    } catch (err) {
      toast.error('读取节点配置失败', err instanceof Error ? err.message : undefined);
    }
  };

  const sources = sourcesQuery.data ?? [];
  const manualNodes = manualNodesQuery.data ?? [];

  return {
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
    manualNodesQuery,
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
  };
}
