import type { ManualNodeDto, SourceSummaryDto } from '@subdeck/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  Globe,
  Pencil,
  Plus,
  RefreshCw,
  Server,
  Sparkles,
  Trash2,
  Upload,
  XCircle,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import { ApiError, api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { ClientLaunchModal } from '@/components/ClientLaunchModal';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FieldLabel,
  Input,
  Modal,
  Select,
  Switch,
  Textarea,
} from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { NodeQualityExplorer } from '@/features/probes';
import { formatBytes, formatExpiry, formatRelativeTime } from '@/lib/format';
import { ManualNodeModal } from './ManualNodeModal';

const UA_PRESETS = [
  { label: 'Clash Verge (默认)', value: 'clash-verge/v2.2.3' },
  { label: 'Mihomo / Clash Meta', value: 'mihomo/1.19.0' },
  { label: 'Sing-box 1.12', value: 'sing-box/1.12.0' },
  { label: 'Shadowrocket', value: 'Shadowrocket/2100 CFNetwork/1494' },
];

export function SourcesPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [subTab, setSubTab] = useState<'sources' | 'manual' | 'quality'>('sources');

  // Source Modal state
  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [sourceForm, setSourceForm] = useState({
    name: '',
    kind: 'subscription' as 'subscription' | 'manual_collection',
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

  const saveSourceMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: sourceForm.name.trim(),
        kind: sourceForm.kind,
        ...(sourceForm.kind === 'subscription' && sourceForm.url.trim()
          ? { url: sourceForm.url.trim() }
          : {}),
        customUserAgent: sourceForm.customUserAgent.trim() || null,
        useUpstreamProxy: sourceForm.useUpstreamProxy,
        prefixTag: sourceForm.prefixTag.trim() || null,
        syncIntervalMin: Number(sourceForm.syncIntervalMin) || 360,
        sortOrder: 0,
        enabled: sourceForm.enabled,
      };
      if (editingSourceId) {
        return api.updateSource(editingSourceId, {
          ...payload,
          name: payload.name || undefined,
        });
      }
      return api.createSource(payload);
    },
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: queryKeys.sources.all() });
      setSourceModalOpen(false);
      toast.success(
        editingSourceId ? '订阅源已更新' : `订阅源「${saved.name}」已创建`,
        !editingSourceId && saved.nodeCount > 0
          ? `已自动同步 ${saved.nodeCount} 个节点`
          : undefined,
      );
    },
    onError: (err) =>
      toast.error('保存订阅源失败', err instanceof ApiError ? err.message : undefined),
  });

  const probeSourceMutation = useMutation({
    mutationFn: () =>
      api.probeSource({
        url: sourceForm.url.trim(),
        customUserAgent: sourceForm.customUserAgent.trim() || null,
        useUpstreamProxy: sourceForm.useUpstreamProxy,
      }),
    onSuccess: (res) => {
      setSourceForm((p) => ({
        ...p,
        name: res.name || p.name,
        syncIntervalMin: res.updateIntervalHours
          ? Math.min(43200, Math.max(5, res.updateIntervalHours * 60))
          : p.syncIntervalMin,
      }));
      const sourceLabelMap: Record<string, string> = {
        'profile-title': 'Profile-Title 响应头',
        'content-disposition': 'Content-Disposition 响应头',
        'url-fragment': 'URL 锚点',
        'url-param': 'URL 参数',
        hostname: '域名兜底',
      };
      toast.success(
        `已解析订阅名：${res.name}`,
        `来源: ${sourceLabelMap[res.nameSource] ?? res.nameSource}，格式 ${res.format}，共 ${res.nodeCount} 个节点`,
      );
    },
    onError: (err) =>
      toast.error('自动解析订阅名失败', err instanceof Error ? err.message : undefined),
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>总节点数: {sources.reduce((sum, s) => sum + s.nodeCount, 0)}</span>
              <span className="text-slate-300 dark:text-slate-600">/</span>
              <span>
                已启用: {sources.filter((s) => s.enabled).length}/{sources.length}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                loading={syncAllMutation.isPending}
                onClick={() => syncAllMutation.mutate()}
                disabled={sources.length === 0}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                全部同步
              </Button>
              <Button size="sm" onClick={openCreateSource}>
                <Plus className="h-3.5 w-3.5" />
                添加订阅源
              </Button>
            </div>
          </div>

          {sourcesQuery.isLoading ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <Card
                  key={i}
                  className="h-52 animate-pulse bg-slate-100/70 p-5 dark:bg-slate-800/50"
                >
                  {null}
                </Card>
              ))}
            </div>
          ) : sources.length === 0 ? (
            <EmptyState
              icon={Globe}
              title="暂无机场订阅源"
              description="添加您的第一个机场订阅链接，SubDeck 会自动加密存储 URL、解析流量与到期信息并保留安全快照。"
              action={
                <Button size="sm" onClick={openCreateSource}>
                  <Plus className="h-3.5 w-3.5" /> 添加订阅源
                </Button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {sources.map((src) => {
                const usedBytes = (src.userinfo.upload ?? 0) + (src.userinfo.download ?? 0);
                const totalBytes = src.userinfo.total ?? 0;
                const pct = totalBytes > 0 ? Math.min(100, (usedBytes / totalBytes) * 100) : 0;
                const expiry = formatExpiry(src.userinfo.expire);

                const statusBadge =
                  src.lastStatus === 'ok' ? (
                    <Badge tone="emerald">
                      <CheckCircle2 className="h-3 w-3" /> 正常
                    </Badge>
                  ) : src.lastStatus === 'fallback' ? (
                    <Badge tone="amber">
                      <AlertTriangle className="h-3 w-3" /> 降级缓存
                    </Badge>
                  ) : src.lastStatus === 'error' ? (
                    <Badge tone="rose">
                      <XCircle className="h-3 w-3" /> 失败
                    </Badge>
                  ) : (
                    <Badge tone="neutral">
                      <Clock className="h-3 w-3" /> 未同步
                    </Badge>
                  );

                return (
                  <Card
                    key={src.id}
                    className={`flex flex-col justify-between p-5 ${!src.enabled ? 'opacity-65' : ''}`}
                  >
                    <div className="space-y-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {src.name}
                            </h3>
                            {src.prefixTag && <Badge tone="indigo">[{src.prefixTag}]</Badge>}
                            {!src.enabled && <Badge tone="neutral">已禁用</Badge>}
                          </div>
                          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                            <span>{src.kind === 'subscription' ? '远程订阅' : '手动合集'}</span>
                            <span className="opacity-40">/</span>
                            <span>{src.nodeCount} 节点</span>
                            <span className="opacity-40">/</span>
                            <span className="whitespace-nowrap">
                              上次同步 {formatRelativeTime(src.lastSyncAt)}
                            </span>
                          </p>
                        </div>
                        {statusBadge}
                      </div>

                      {/* Traffic Progress */}
                      <div className="space-y-1.5 rounded-xl border border-slate-100/80 bg-slate-50/80 p-3.5 dark:border-slate-800/60 dark:bg-slate-950/40">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-500 dark:text-slate-400">已用流量</span>
                          <span className="font-mono font-medium text-slate-800 tabular-nums dark:text-slate-200">
                            {totalBytes > 0
                              ? `${formatBytes(usedBytes)} / ${formatBytes(totalBytes)}`
                              : usedBytes > 0
                                ? `${formatBytes(usedBytes)} / 不限`
                                : '暂无流量信息'}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                          <div
                            className={`h-full rounded-full transition-all ${
                              pct > 90 ? 'bg-rose-500' : pct > 75 ? 'bg-amber-500' : 'bg-indigo-600'
                            }`}
                            style={{ width: `${totalBytes > 0 ? Math.max(2, pct) : 0}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span>到期时间</span>
                          <span
                            className={
                              expiry.expired ? 'font-medium text-rose-600 dark:text-rose-400' : ''
                            }
                          >
                            {expiry.label}
                          </span>
                        </div>
                      </div>

                      {src.lastError && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
                          {src.lastError}
                        </div>
                      )}
                    </div>

                    <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                      <div className="grid grid-cols-3 gap-1.5">
                        <Button
                          size="xs"
                          variant="outline"
                          className="w-full truncate px-1"
                          disabled={src.kind !== 'subscription'}
                          loading={
                            src.kind === 'subscription' &&
                            syncMutation.isPending &&
                            syncMutation.variables === src.id
                          }
                          onClick={() => syncMutation.mutate(src.id)}
                          title={
                            src.kind === 'subscription'
                              ? '拉取最新节点与流量数据'
                              : '手动合集无需同步'
                          }
                        >
                          <RefreshCw className="h-3 w-3 shrink-0" /> 同步订阅
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          className="w-full truncate px-1 text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/50"
                          disabled={src.kind !== 'subscription'}
                          onClick={() => openLaunchSource(src)}
                          title={
                            src.kind === 'subscription'
                              ? '一键调起 Clash、小火箭等客户端导入此订阅源'
                              : '手动合集无需同步'
                          }
                        >
                          <Zap className="h-3 w-3 shrink-0 fill-amber-500 text-amber-500" />{' '}
                          调起客户端
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          className="w-full truncate px-1"
                          onClick={() => setViewingSource(src)}
                          title="查看解析得到的节点列表与健康度"
                        >
                          <Eye className="h-3 w-3 shrink-0" /> 查看节点
                        </Button>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <Button
                          size="xs"
                          variant="outline"
                          className="w-full truncate px-1"
                          onClick={() => openEditSource(src.id)}
                          title="编辑订阅源配置"
                        >
                          <Pencil className="h-3 w-3 shrink-0" /> 编辑配置
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          className="w-full truncate px-1 text-rose-600 hover:border-rose-300 hover:text-rose-700 dark:text-rose-400"
                          title="删除订阅源及其快照缓存"
                          onClick={() => {
                            if (confirm(`确认删除订阅源「${src.name}」及其所有快照？`)) {
                              deleteSourceMutation.mutate(src.id);
                            }
                          }}
                        >
                          <Trash2 className="h-3 w-3 shrink-0 text-rose-500" /> 删除订阅
                        </Button>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              支持单条或批量 URI / Base64 / Clash YAML 导入，常用于自建
              VPS、家宽落地节点（可配合链式代理）。
            </p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setImportModalOpen(true)}>
                <Upload className="h-3.5 w-3.5" /> 批量 URI/YAML 导入
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setEditingNode(null);
                  setNodeModalOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" /> 新建节点
              </Button>
            </div>
          </div>

          {manualNodes.length === 0 ? (
            <EmptyState
              icon={Server}
              title="暂无自建节点"
              description="您可以直接粘贴 vless://、vmess://、hy2://、ss:// 等 URI 或 Clash YAML 片段一键导入，也可以手动创建。"
              action={
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => setImportModalOpen(true)}>
                    <Upload className="h-3.5 w-3.5" /> 批量导入
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      setEditingNode(null);
                      setNodeModalOpen(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" /> 新建节点
                  </Button>
                </div>
              }
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-100 bg-slate-50/70 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3 font-medium">启用</th>
                      <th className="px-4 py-3 font-medium">名称</th>
                      <th className="px-4 py-3 font-medium">协议</th>
                      <th className="px-4 py-3 font-medium">地址:端口</th>
                      <th className="px-4 py-3 font-medium">标签</th>
                      <th className="px-4 py-3 text-right font-medium">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {manualNodes.map((node) => (
                      <tr key={node.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3">
                          <Switch
                            checked={node.enabled}
                            onChange={(checked) =>
                              toggleManualNodeMutation.mutate({ id: node.id, enabled: checked })
                            }
                          />
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                          {node.name}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone="indigo">{node.protocol.toUpperCase()}</Badge>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums dark:text-slate-400">
                          {node.server}:{node.port}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {node.tags.map((tag) => (
                              <Badge key={tag} tone="neutral">
                                {tag}
                              </Badge>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() => openEditManualNode(node.id)}
                            >
                              <Pencil className="h-3 w-3" /> 编辑
                            </Button>
                            <Button
                              size="xs"
                              variant="outline"
                              className="text-rose-600 hover:border-rose-300 hover:text-rose-700 dark:text-rose-400"
                              onClick={() => {
                                if (confirm(`确认删除节点「${node.name}」？`)) {
                                  deleteManualNodeMutation.mutate(node.id);
                                }
                              }}
                            >
                              <Trash2 className="h-3 w-3 text-rose-500" /> 删除
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Add/Edit Source Modal */}
      <Modal
        open={sourceModalOpen}
        onClose={() => setSourceModalOpen(false)}
        title={editingSourceId ? '编辑订阅源' : '添加订阅源'}
        subtitle="订阅 URL 使用 AES-256-GCM 加密存储"
      >
        <form
          id="source-form"
          onSubmit={(e) => {
            e.preventDefault();
            saveSourceMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldLabel
              label="名称"
              hint={
                sourceForm.kind === 'subscription' && !editingSourceId
                  ? '留空保存也会自动解析'
                  : undefined
              }
            >
              <div className="flex gap-1.5">
                <Input
                  value={sourceForm.name}
                  onChange={(e) => setSourceForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder={
                    sourceForm.kind === 'subscription'
                      ? '留空自动从订阅解析名称'
                      : '例如: 自建落地合集'
                  }
                  className="min-w-0 flex-1"
                  required={sourceForm.kind === 'manual_collection' || Boolean(editingSourceId)}
                />
                {sourceForm.kind === 'subscription' && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="shrink-0 whitespace-nowrap"
                    disabled={!sourceForm.url.trim()}
                    loading={probeSourceMutation.isPending}
                    onClick={() => probeSourceMutation.mutate()}
                    title="从订阅响应头或链接自动解析名称"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    自动解析
                  </Button>
                )}
              </div>
            </FieldLabel>
            <FieldLabel label="类型">
              <Select
                value={sourceForm.kind}
                onChange={(e) =>
                  setSourceForm((p) => ({
                    ...p,
                    kind: e.target.value as 'subscription' | 'manual_collection',
                  }))
                }
              >
                <option value="subscription">远程机场订阅</option>
                <option value="manual_collection">自建节点合集</option>
              </Select>
            </FieldLabel>
          </div>

          {sourceForm.kind === 'subscription' && (
            <>
              <FieldLabel label="订阅地址 (URL)">
                <Input
                  type="url"
                  value={sourceForm.url}
                  onChange={(e) => setSourceForm((p) => ({ ...p, url: e.target.value }))}
                  onBlur={() => {
                    if (
                      !editingSourceId &&
                      !sourceForm.name.trim() &&
                      /^https?:\/\/\S+/i.test(sourceForm.url.trim()) &&
                      !probeSourceMutation.isPending
                    ) {
                      probeSourceMutation.mutate();
                    }
                  }}
                  placeholder="https://example.com/api/v1/client/subscribe?token=..."
                  required={!editingSourceId}
                />
              </FieldLabel>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FieldLabel label="自定义 User-Agent" hint="留空使用系统默认">
                  <Input
                    value={sourceForm.customUserAgent}
                    onChange={(e) =>
                      setSourceForm((p) => ({ ...p, customUserAgent: e.target.value }))
                    }
                    placeholder="clash-verge/v2.2.3"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {UA_PRESETS.map((ua) => (
                      <button
                        key={ua.value}
                        type="button"
                        onClick={() => setSourceForm((p) => ({ ...p, customUserAgent: ua.value }))}
                        className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        {ua.label}
                      </button>
                    ))}
                  </div>
                </FieldLabel>

                <FieldLabel label="自动同步间隔 (分钟)">
                  <Input
                    type="number"
                    min={5}
                    max={43200}
                    value={sourceForm.syncIntervalMin}
                    onChange={(e) =>
                      setSourceForm((p) => ({ ...p, syncIntervalMin: Number(e.target.value) }))
                    }
                  />
                </FieldLabel>
              </div>
            </>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldLabel label="节点来源前缀标签 (可选)" hint="开启来源前缀时显示为 [标签]">
              <Input
                value={sourceForm.prefixTag}
                onChange={(e) => setSourceForm((p) => ({ ...p, prefixTag: e.target.value }))}
                placeholder="例如: HKPool / 主力"
              />
            </FieldLabel>
            <div className="flex flex-col justify-end gap-2 pb-1">
              {sourceForm.kind === 'subscription' && (
                <Switch
                  checked={sourceForm.useUpstreamProxy}
                  onChange={(v) => setSourceForm((p) => ({ ...p, useUpstreamProxy: v }))}
                  label="通过系统上游代理拉取"
                />
              )}
              <Switch
                checked={sourceForm.enabled}
                onChange={(v) => setSourceForm((p) => ({ ...p, enabled: v }))}
                label="启用此来源"
              />
            </div>
          </div>
        </form>
        <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <Button variant="outline" onClick={() => setSourceModalOpen(false)}>
            取消
          </Button>
          <Button type="submit" form="source-form" loading={saveSourceMutation.isPending}>
            保存
          </Button>
        </div>
      </Modal>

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
      <Modal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        title="批量导入自建节点"
        subtitle="直接粘贴 vless:// / vmess:// / trojan:// / ss:// / hy2:// / tuic:// / wg://、Base64 或 Clash YAML proxies 片段"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <FieldLabel label="节点内容">
            <Textarea
              rows={9}
              value={importInput}
              onChange={(e) => setImportInput(e.target.value)}
              placeholder={`vless://uuid@example.com:443?security=reality&pbk=...#🇯🇵 日本节点\nhy2://password@example.com:443?sni=example.com#🇺🇸 美国节点`}
              className="font-mono text-xs"
            />
          </FieldLabel>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldLabel label="归属合集 (可选)">
              <Select value={importSourceId} onChange={(e) => setImportSourceId(e.target.value)}>
                <option value="">默认自建池</option>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </FieldLabel>
            <FieldLabel label="统一添加标签 (逗号分隔)">
              <Input
                value={importTags}
                onChange={(e) => setImportTags(e.target.value)}
                placeholder="自建, 落地"
              />
            </FieldLabel>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <Button variant="outline" onClick={() => setImportModalOpen(false)}>
              取消
            </Button>
            <Button
              loading={importUriMutation.isPending}
              disabled={!importInput.trim()}
              onClick={() => importUriMutation.mutate()}
            >
              <Upload className="h-3.5 w-3.5" /> 立即解析并导入
            </Button>
          </div>
        </div>
      </Modal>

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
