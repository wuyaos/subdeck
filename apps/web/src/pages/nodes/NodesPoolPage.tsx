import {
  DEFAULT_PROBE_PLUGIN_IDS,
  type InPlaceCleaningConfig,
  type NodePoolDto,
} from '@subdeck/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Plus,
  RefreshCw,
  Search,
  Square,
  Trash2,
} from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { useSearch } from 'wouter';
import { api } from '@/api/client';
import { invalidateNodePoolQueries, queryKeys } from '@/api/query-keys';
import { useToast } from '@/components/ui/Toast';
import {
  PanelCard,
  PanelHead,
  SemanticBadge,
  SignalBars,
  V3Button,
  V3Dialog,
  V3Dropdown,
  V3Switch,
} from '@/components/v3/Primitives';
import { useProbeStream } from '@/features/probes/hooks/useProbeStream';
import { cn, formatBytes } from '@/lib/format';

function formatExpireDays(expireSec: number | null | undefined): string {
  if (!expireSec) return '长期';
  const days = Math.ceil((expireSec * 1000 - Date.now()) / 86_400_000);
  if (days <= 0) return '已过期';
  return `剩 ${days} 天`;
}

export function NodesPoolPage({
  onProbingChange,
}: {
  onProbingChange?: (running: boolean) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const searchStr = useSearch();
  const urlParams = useMemo(() => new URLSearchParams(searchStr), [searchStr]);

  const [selectedPoolId, setSelectedPoolId] = useState<string | null>(
    () => urlParams.get('pool') || null,
  );
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(
    () => urlParams.get('source') || null,
  );
  const [statusTab, setStatusTab] = useState<'available' | 'blocked'>('available');
  const [keyword, setKeyword] = useState('');
  const [cleaningOpen, setCleaningOpen] = useState(false);

  // Modals
  const [importOpen, setImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<'subscription' | 'manual_uri'>('subscription');
  const [importName, setImportName] = useState('');
  const [importUrl, setImportUrl] = useState('');
  const [importUris, setImportUris] = useState('');

  const [poolDialogOpen, setPoolDialogOpen] = useState(false);
  const [editingPool, setEditingPool] = useState<NodePoolDto | null>(null);
  const [poolName, setPoolName] = useState('');
  const [poolDesc, setPoolDesc] = useState('');
  const [poolSourceIds, setPoolSourceIds] = useState<string[]>([]);
  const [poolIncludeManual, setPoolIncludeManual] = useState(true);
  const [poolOnlyQuality, setPoolOnlyQuality] = useState(false);
  const [poolRegions, setPoolRegions] = useState('');

  const { probing, progress, runProbe, stop } = useProbeStream();

  useEffect(() => {
    onProbingChange?.(probing);
  }, [probing, onProbingChange]);

  const sourcesQuery = useQuery({
    queryKey: queryKeys.sources.all(),
    queryFn: api.listSources,
  });

  const poolsQuery = useQuery({
    queryKey: queryKeys.pools.all(),
    queryFn: api.listPools,
  });

  const cleaningQuery = useQuery({
    queryKey: queryKeys.cleaning.config(),
    queryFn: api.getCleaningConfig,
  });

  const inspectParams = useMemo(
    () => ({
      ...(selectedPoolId ? { poolId: selectedPoolId } : {}),
      ...(selectedSourceId ? { sourceId: selectedSourceId } : {}),
      status: statusTab,
      ...(keyword.trim() ? { keyword: keyword.trim() } : {}),
      limit: 500,
    }),
    [selectedPoolId, selectedSourceId, statusTab, keyword],
  );

  const inspectQuery = useQuery({
    queryKey: queryKeys.pools.inspect(inspectParams),
    queryFn: () => api.inspectNodes(inspectParams),
  });

  const toggleSourceMut = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      api.updateSource(id, { enabled }),
    onSuccess: () => invalidateNodePoolQueries(qc),
    onError: (err) =>
      toast.error('更新订阅源失败', err instanceof Error ? err.message : String(err)),
  });

  const syncSourceMut = useMutation({
    mutationFn: (id: string) => api.syncSource(id),
    onSuccess: () => {
      invalidateNodePoolQueries(qc);
      toast.success('订阅同步完成');
    },
    onError: (err) => toast.error('同步失败', err instanceof Error ? err.message : String(err)),
  });

  const deleteSourceMut = useMutation({
    mutationFn: (id: string) => api.deleteSource(id),
    onSuccess: () => {
      invalidateNodePoolQueries(qc);
      setSelectedSourceId(null);
      toast.success('已删除订阅源');
    },
    onError: (err) => toast.error('删除失败', err instanceof Error ? err.message : String(err)),
  });

  const patchCleaningMut = useMutation({
    mutationFn: (patch: Partial<InPlaceCleaningConfig>) => api.patchCleaningConfig(patch),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.cleaning.config() });
      void qc.invalidateQueries({ queryKey: queryKeys.pools.all() });
      toast.success('清洗策略已更新');
    },
    onError: (err) =>
      toast.error('更新清洗策略失败', err instanceof Error ? err.message : String(err)),
  });

  const importMut = useMutation({
    mutationFn: async () => {
      if (importMode === 'subscription') {
        const created = await api.createSource({
          name: importName.trim() || undefined,
          kind: 'subscription',
          url: importUrl.trim(),
          enabled: true,
          syncIntervalMin: 360,
          useUpstreamProxy: false,
          sortOrder: 0,
        });
        await api.syncSource(created.id);
      } else {
        await api.importManualNodesUri({
          input: importUris.trim(),
          enabled: true,
          tags: [],
        });
      }
    },
    onSuccess: () => {
      invalidateNodePoolQueries(qc);
      setImportOpen(false);
      setImportName('');
      setImportUrl('');
      setImportUris('');
      toast.success(importMode === 'subscription' ? '订阅源已导入并同步' : '自建节点已导入');
    },
    onError: (err) => toast.error('导入失败', err instanceof Error ? err.message : String(err)),
  });

  const savePoolMut = useMutation({
    mutationFn: async () => {
      const payload = {
        name: poolName.trim(),
        description: poolDesc.trim(),
        sourceIds: poolSourceIds,
        includeAllManualNodes: poolIncludeManual,
        manualNodeIds: [],
        onlyQuality: poolOnlyQuality,
        regions: poolRegions
          .split(/[,\s]+/)
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean),
        excludeRegions: [],
        sortOrder: 0,
      };
      if (editingPool) return api.updatePool(editingPool.id, payload);
      return api.createPool(payload);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.pools.all() });
      setPoolDialogOpen(false);
      toast.success(editingPool ? '节点池已更新' : '节点池已创建');
    },
    onError: (err) =>
      toast.error('保存节点池失败', err instanceof Error ? err.message : String(err)),
  });

  const deletePoolMut = useMutation({
    mutationFn: (id: string) => api.deletePool(id),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: queryKeys.pools.all() });
      void qc.invalidateQueries({ queryKey: queryKeys.profiles.all() });
      setSelectedPoolId(null);
      toast.success(
        res.detachedProfiles > 0
          ? `已删除节点池，${res.detachedProfiles} 个终端已安全回退`
          : '已删除节点池',
      );
    },
    onError: (err) => toast.error('删除失败', err instanceof Error ? err.message : String(err)),
  });

  const sources = sourcesQuery.data ?? [];
  const pools = poolsQuery.data ?? [];
  const cleaning = cleaningQuery.data?.config;
  const inspected = inspectQuery.data;

  const activeCleanSwitches = cleaning
    ? [
        cleaning.stripInfoNodes,
        cleaning.stripDeadNodes,
        cleaning.dedupIp,
        cleaning.preserveManualName,
      ].filter(Boolean).length
    : 0;

  const openCreatePool = () => {
    setEditingPool(null);
    setPoolName('');
    setPoolDesc('');
    setPoolSourceIds([]);
    setPoolIncludeManual(true);
    setPoolOnlyQuality(false);
    setPoolRegions('');
    setPoolDialogOpen(true);
  };

  const openEditPool = (pool: NodePoolDto) => {
    setEditingPool(pool);
    setPoolName(pool.name);
    setPoolDesc(pool.description);
    setPoolSourceIds(pool.sourceIds);
    setPoolIncludeManual(pool.includeAllManualNodes);
    setPoolOnlyQuality(pool.onlyQuality);
    setPoolRegions(pool.regions.join(', '));
    setPoolDialogOpen(true);
  };

  const handleImportSubmit = (e: FormEvent) => {
    e.preventDefault();
    importMut.mutate();
  };

  const handlePoolSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!poolName.trim()) return;
    savePoolMut.mutate();
  };

  const selectedPoolObj = pools.find((p) => p.id === selectedPoolId) ?? null;

  return (
    <div className="v3-master-detail">
      {/* Left Master Column: Sources + Virtual Pools */}
      <div className="space-y-3">
        {/* Subscription Sources Card */}
        <PanelCard>
          <PanelHead
            title="订阅源"
            count={sources.length}
            right={
              <V3Button variant="primary" size="xs" onClick={() => setImportOpen(true)}>
                <Plus className="h-3 w-3" />
                <span>导入</span>
              </V3Button>
            }
          />
          <div className="v3-master-scroll flex flex-col gap-1.5 p-2">
            {sources.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-slate-400">
                暂无订阅源，点击右上角导入。
              </p>
            ) : (
              sources.map((src) => {
                const active = selectedSourceId === src.id;
                const isFallback = src.lastStatus === 'fallback';
                const used = (src.userinfo.upload ?? 0) + (src.userinfo.download ?? 0);
                const total = src.userinfo.total ?? 0;
                const pct = total > 0 ? Math.round((used / total) * 100) : null;
                return (
                  <div
                    key={src.id}
                    className={cn(
                      'rounded-lg border p-2 transition-colors',
                      active
                        ? 'border-indigo-500/60 bg-indigo-500/5'
                        : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700',
                    )}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPoolId(null);
                          setSelectedSourceId((prev) => (prev === src.id ? null : src.id));
                        }}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                      >
                        <span
                          className={cn(
                            'h-1.5 w-1.5 shrink-0 rounded-full',
                            !src.enabled
                              ? 'bg-slate-400'
                              : isFallback || src.lastStatus === 'error'
                                ? 'bg-amber-500'
                                : 'bg-emerald-500',
                          )}
                        />
                        <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {src.name}
                        </span>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        {isFallback && (
                          <V3Button
                            variant="secondary"
                            size="xs"
                            className="border-amber-500/40 text-amber-700 dark:text-amber-300"
                            disabled={syncSourceMut.isPending}
                            onClick={() => syncSourceMut.mutate(src.id)}
                          >
                            同步
                          </V3Button>
                        )}
                        <V3Switch
                          checked={src.enabled}
                          ariaLabel={`启停订阅源 ${src.name}`}
                          onCheckedChange={(enabled) =>
                            toggleSourceMut.mutate({ id: src.id, enabled })
                          }
                        />
                      </div>
                    </div>

                    <div className="mt-1.5 flex items-center justify-between gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="truncate">
                        {src.nodeCount} 节点 · {formatExpireDays(src.userinfo.expire)}
                        {pct !== null ? ` · ${pct}%` : ''}
                      </span>
                      <V3Dropdown
                        label="操作"
                        size="xs"
                        variant="ghost"
                        items={[
                          { label: '立即同步', onSelect: () => syncSourceMut.mutate(src.id) },
                          {
                            label: '仅测活此源',
                            onSelect: () =>
                              void runProbe(
                                { sourceIds: [src.id] },
                                [...DEFAULT_PROBE_PLUGIN_IDS],
                                src.nodeCount,
                              ),
                            disabled: probing,
                          },
                          {
                            label: '删除订阅源',
                            danger: true,
                            onSelect: () => deleteSourceMut.mutate(src.id),
                          },
                        ]}
                      />
                    </div>

                    {total > 0 && (
                      <div className="mt-1 text-[10px] text-slate-400">
                        {formatBytes(used)} / {formatBytes(total)}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </PanelCard>

        {/* Virtual Node Pools Card */}
        <PanelCard>
          <PanelHead
            title="虚拟节点池"
            count={pools.length}
            right={
              <V3Button variant="secondary" size="xs" onClick={openCreatePool}>
                <Plus className="h-3 w-3" />
                <span>新建池</span>
              </V3Button>
            }
          />
          <div className="v3-master-scroll flex flex-col gap-1.5 p-2">
            {/* Implicit "All Available" selection */}
            <button
              type="button"
              onClick={() => {
                setSelectedPoolId(null);
                setSelectedSourceId(null);
              }}
              className={cn(
                'flex cursor-pointer items-center justify-between rounded-lg border px-2.5 py-2 text-left transition-colors',
                !selectedPoolId && !selectedSourceId
                  ? 'border-indigo-500/60 bg-indigo-500/5'
                  : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700',
              )}
            >
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                  全部洗后可用池
                </p>
                <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  聚合全部启用源 + 自建节点
                </p>
              </div>
              <SemanticBadge tone="indigo">默认</SemanticBadge>
            </button>

            {pools.map((pool) => {
              const active = selectedPoolId === pool.id;
              const showMissingHealth =
                active && pool.onlyQuality && (inspected?.poolMissingHealthCount ?? 0) > 0;
              return (
                <div
                  key={pool.id}
                  className={cn(
                    'rounded-lg border p-2 transition-colors',
                    active
                      ? 'border-indigo-500/60 bg-indigo-500/5'
                      : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700',
                  )}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSourceId(null);
                        setSelectedPoolId(pool.id);
                      }}
                      className="min-w-0 flex-1 cursor-pointer text-left"
                    >
                      <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {pool.name}
                      </p>
                    </button>
                    <V3Dropdown
                      label="操作"
                      size="xs"
                      variant="ghost"
                      items={[
                        { label: '编辑节点池', onSelect: () => openEditPool(pool) },
                        {
                          label: '删除节点池',
                          danger: true,
                          onSelect: () => deletePoolMut.mutate(pool.id),
                        },
                      ]}
                    />
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    {pool.onlyQuality && <SemanticBadge tone="emerald">家宽/自建</SemanticBadge>}
                    {pool.regions.length > 0 && (
                      <SemanticBadge tone="sky">{pool.regions.join('/')}</SemanticBadge>
                    )}
                    {showMissingHealth && (
                      <SemanticBadge tone="amber">▲ 缺少体检数据</SemanticBadge>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </PanelCard>
      </div>

      {/* Right Detail Column: Collapsible Cleaning Bar + 4-Column Node Table */}
      <div className="v3-detail-container space-y-3">
        <PanelCard>
          <PanelHead
            title={
              selectedPoolObj
                ? `节点池 · ${selectedPoolObj.name}`
                : selectedSourceId
                  ? `订阅源 · ${sources.find((s) => s.id === selectedSourceId)?.name ?? ''}`
                  : '全部洗后节点'
            }
            count={inspected ? `${inspected.counts.available}/${inspected.counts.input}` : '...'}
            right={
              <div className="flex flex-wrap items-center gap-1.5">
                <V3Button variant="secondary" size="xs" onClick={() => setCleaningOpen((v) => !v)}>
                  <span>清洗策略 ({activeCleanSwitches})</span>
                  {cleaningOpen ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </V3Button>

                {probing ? (
                  <V3Button variant="danger" size="xs" onClick={() => void stop()}>
                    <Square className="h-3 w-3" />
                    <span>停止 {progress ? `${progress.completed}/${progress.total}` : ''}</span>
                  </V3Button>
                ) : (
                  <V3Button
                    variant="primary"
                    size="xs"
                    onClick={() =>
                      void runProbe(
                        selectedSourceId ? { sourceIds: [selectedSourceId] } : {},
                        [...DEFAULT_PROBE_PLUGIN_IDS],
                        inspected?.counts.available ?? 0,
                      )
                    }
                  >
                    <Activity className="h-3 w-3" />
                    <span>测活</span>
                  </V3Button>
                )}
              </div>
            }
          />

          {/* Toolbar: [可用 | 已拦截] + Search */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-800">
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setStatusTab('available')}
                className={cn(
                  'cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                  statusTab === 'available'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400',
                )}
              >
                可用 ({inspected?.counts.available ?? 0})
              </button>
              <button
                type="button"
                onClick={() => setStatusTab('blocked')}
                className={cn(
                  'cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                  statusTab === 'blocked'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400',
                )}
              >
                已拦截 ({inspected?.counts.blocked ?? 0})
              </button>
            </div>

            <div className="relative min-w-[160px] flex-1 sm:max-w-[260px]">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索节点名、服务器或来源..."
                className="v3-input w-full pl-8"
              />
            </div>
          </div>

          {/* Collapsible In-Place Cleaning Strip (default collapsed) */}
          {cleaningOpen && cleaning && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-200 bg-slate-50/80 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
              <V3Switch
                checked={cleaning.stripInfoNodes}
                label="滤伪节点"
                disabled={patchCleaningMut.isPending}
                onCheckedChange={(v) => patchCleaningMut.mutate({ stripInfoNodes: v })}
              />
              <V3Switch
                checked={cleaning.stripDeadNodes}
                label="隔死节点"
                disabled={patchCleaningMut.isPending}
                onCheckedChange={(v) => patchCleaningMut.mutate({ stripDeadNodes: v })}
              />
              <V3Switch
                checked={cleaning.dedupIp}
                label="同落地 IP 去重"
                disabled={patchCleaningMut.isPending}
                onCheckedChange={(v) => patchCleaningMut.mutate({ dedupIp: v })}
              />
              <V3Switch
                checked={cleaning.preserveManualName}
                label="保自建原名"
                disabled={patchCleaningMut.isPending}
                onCheckedChange={(v) => patchCleaningMut.mutate({ preserveManualName: v })}
              />
              <div className="flex items-center gap-1.5">
                <label htmlFor="clean-max-rate" className="text-[11px] text-slate-500">
                  倍率上限
                </label>
                <select
                  id="clean-max-rate"
                  className="v3-select"
                  value={String(cleaning.maxRate)}
                  onChange={(e) => patchCleaningMut.mutate({ maxRate: Number(e.target.value) })}
                >
                  <option value="0">不限</option>
                  <option value="1">≤ 1.0x</option>
                  <option value="2">≤ 2.0x</option>
                  <option value="3">≤ 3.0x</option>
                  <option value="5">≤ 5.0x</option>
                </select>
              </div>
              <div className="flex items-center gap-1.5">
                <label htmlFor="clean-rename-style" className="text-[11px] text-slate-500">
                  命名模板
                </label>
                <select
                  id="clean-rename-style"
                  className="v3-select"
                  value={cleaning.renameStyle}
                  onChange={(e) =>
                    patchCleaningMut.mutate({
                      renameStyle: e.target.value as InPlaceCleaningConfig['renameStyle'],
                    })
                  }
                >
                  <option value="region_quality">国旗 + 地区 + 净度徽章</option>
                  <option value="minimal">精简国旗 + 地区</option>
                  <option value="raw">保留原名</option>
                </select>
              </div>
            </div>
          )}

          {/* Diagnostics warning banner (e.g. onlyQuality missing health data) */}
          {inspected && inspected.diagnostics.length > 0 && (
            <div className="space-y-1 border-b border-amber-500/25 bg-amber-500/8 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              {inspected.diagnostics.map((d) => (
                <p key={`${d.code}-${d.message}`}>
                  ▲ {d.message}
                  {d.hint ? `（${d.hint}）` : ''}
                </p>
              ))}
            </div>
          )}

          {/* 4-Column High-Signal Node Table */}
          <section className="v3-table-wrap max-h-[68vh]" aria-label="清洗后节点明细表">
            <table className="v3-table">
              <thead>
                <tr>
                  <th>洗后节点名称</th>
                  <th>来源与协议</th>
                  <th>{statusTab === 'blocked' ? '拦截原因' : 'IP 属性与解锁'}</th>
                  <th className="text-right">延迟状态</th>
                </tr>
              </thead>
              <tbody>
                {inspectQuery.isLoading ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-xs text-slate-400">
                      正在加载节点池...
                    </td>
                  </tr>
                ) : (inspected?.items.length ?? 0) === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-xs text-slate-400">
                      {statusTab === 'blocked' ? '当前无被拦截节点' : '暂无匹配节点'}
                    </td>
                  </tr>
                ) : (
                  inspected?.items.map((node) => {
                    const aiUnlocked = ['openai', 'claude', 'gemini', 'copilot'].some(
                      (id) => node.health?.checks[id]?.ok,
                    );
                    const streamUnlocked = ['netflix', 'disney', 'youtube'].some(
                      (id) => node.health?.checks[id]?.ok,
                    );
                    return (
                      <tr
                        key={`${node.status}-${node.id}`}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                      >
                        <td data-label="洗后节点名称">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                              {node.name}
                            </span>
                            {node.multiplier !== undefined && node.multiplier > 1 && (
                              <SemanticBadge tone="amber">{node.multiplier}x</SemanticBadge>
                            )}
                          </div>
                        </td>
                        <td data-label="来源与协议">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-slate-600 dark:text-slate-300">
                              {node.sourceName}
                            </span>
                            <SemanticBadge tone="neutral">
                              {node.protocol.toUpperCase()}
                            </SemanticBadge>
                          </div>
                        </td>
                        <td data-label={statusTab === 'blocked' ? '拦截原因' : 'IP 属性与解锁'}>
                          {statusTab === 'blocked' ? (
                            <SemanticBadge tone="rose">
                              {node.blockReason ?? '已过滤'}
                            </SemanticBadge>
                          ) : (
                            <div className="flex flex-wrap items-center gap-1">
                              {node.isManual && <SemanticBadge tone="indigo">自建</SemanticBadge>}
                              {node.health?.ispType === 'residential' && (
                                <SemanticBadge tone="emerald">家宽</SemanticBadge>
                              )}
                              {node.health?.isNativeIp && (
                                <SemanticBadge tone="emerald">原生</SemanticBadge>
                              )}
                              {aiUnlocked && <SemanticBadge tone="violet">AI</SemanticBadge>}
                              {streamUnlocked && <SemanticBadge tone="sky">流媒体</SemanticBadge>}
                              {!node.isManual && !node.health && (
                                <span className="text-[11px] text-slate-400">—</span>
                              )}
                            </div>
                          )}
                        </td>
                        <td data-label="延迟状态" className="text-right">
                          <SignalBars
                            alive={node.health?.alive}
                            latencyMs={node.health?.latencyMs}
                          />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </section>
        </PanelCard>
      </div>

      {/* Import Subscription / Manual URI Dialog */}
      <V3Dialog open={importOpen} onOpenChange={setImportOpen} title="导入订阅源或自建节点">
        <form onSubmit={handleImportSubmit} className="space-y-3">
          <div className="flex gap-2">
            <V3Button
              variant={importMode === 'subscription' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setImportMode('subscription')}
            >
              机场订阅 URL
            </V3Button>
            <V3Button
              variant={importMode === 'manual_uri' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setImportMode('manual_uri')}
            >
              自建节点 URI
            </V3Button>
          </div>

          {importMode === 'subscription' ? (
            <>
              <div className="space-y-1">
                <label htmlFor="imp-src-name" className="block text-[11px] text-slate-500">
                  名称（留空自动探测）
                </label>
                <input
                  id="imp-src-name"
                  className="v3-input w-full"
                  value={importName}
                  onChange={(e) => setImportName(e.target.value)}
                  placeholder="例如：主力机场"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="imp-src-url" className="block text-[11px] text-slate-500">
                  订阅链接
                </label>
                <input
                  id="imp-src-url"
                  type="url"
                  required
                  className="v3-input w-full"
                  value={importUrl}
                  onChange={(e) => setImportUrl(e.target.value)}
                  placeholder="https://example.com/api/v1/client/subscribe?token=..."
                />
              </div>
            </>
          ) : (
            <div className="space-y-1">
              <label htmlFor="imp-uris" className="block text-[11px] text-slate-500">
                批量粘贴节点 URI（每行一条：vless:// / hysteria2:// / trojan:// / ss://）
              </label>
              <textarea
                id="imp-uris"
                rows={5}
                required
                className="w-full rounded-lg border border-slate-300 bg-transparent p-2.5 font-mono text-xs outline-none focus:border-indigo-500 dark:border-slate-700"
                value={importUris}
                onChange={(e) => setImportUris(e.target.value)}
                placeholder="vless://..."
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <V3Button variant="secondary" onClick={() => setImportOpen(false)}>
              取消
            </V3Button>
            <V3Button type="submit" variant="primary" disabled={importMut.isPending}>
              {importMut.isPending ? '正在导入...' : '确认导入'}
            </V3Button>
          </div>
        </form>
      </V3Dialog>

      {/* Virtual Node Pool Editor Dialog */}
      <V3Dialog
        open={poolDialogOpen}
        onOpenChange={setPoolDialogOpen}
        title={editingPool ? '编辑虚拟节点池' : '新建虚拟节点池'}
      >
        <form onSubmit={handlePoolSubmit} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="pool-name" className="block text-[11px] text-slate-500">
              节点池名称
            </label>
            <input
              id="pool-name"
              required
              className="v3-input w-full"
              value={poolName}
              onChange={(e) => setPoolName(e.target.value)}
              placeholder="例如：主力日常双机场池"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="pool-desc" className="block text-[11px] text-slate-500">
              说明
            </label>
            <input
              id="pool-desc"
              className="v3-input w-full"
              value={poolDesc}
              onChange={(e) => setPoolDesc(e.target.value)}
              placeholder="可选描述"
            />
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] text-slate-500">来源订阅（不勾选表示聚合全部启用源）</p>
            <div className="flex flex-wrap gap-1.5">
              {sources.map((s) => {
                const checked = poolSourceIds.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() =>
                      setPoolSourceIds((prev) =>
                        checked ? prev.filter((id) => id !== s.id) : [...prev, s.id],
                      )
                    }
                    className={cn(
                      'cursor-pointer rounded-md border px-2 py-1 text-xs transition-colors',
                      checked
                        ? 'border-indigo-500 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                        : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300',
                    )}
                  >
                    {s.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-1">
            <V3Switch
              checked={poolIncludeManual}
              label="纳入全部自建节点"
              onCheckedChange={setPoolIncludeManual}
            />
            <V3Switch
              checked={poolOnlyQuality}
              label="仅高纯净家宽 / 自建"
              onCheckedChange={setPoolOnlyQuality}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="pool-regions" className="block text-[11px] text-slate-500">
              地区白名单（ISO2 逗号分隔，留空不限，如 HK, JP, SG, US）
            </label>
            <input
              id="pool-regions"
              className="v3-input w-full font-mono"
              value={poolRegions}
              onChange={(e) => setPoolRegions(e.target.value)}
              placeholder="HK, JP, SG, US"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            {editingPool ? (
              <V3Button
                variant="danger"
                size="sm"
                onClick={() => {
                  deletePoolMut.mutate(editingPool.id);
                  setPoolDialogOpen(false);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>删除</span>
              </V3Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <V3Button variant="secondary" onClick={() => setPoolDialogOpen(false)}>
                取消
              </V3Button>
              <V3Button type="submit" variant="primary" disabled={savePoolMut.isPending}>
                <RefreshCw className={cn('h-3.5 w-3.5', savePoolMut.isPending && 'animate-spin')} />
                <span>保存节点池</span>
              </V3Button>
            </div>
          </div>
        </form>
      </V3Dialog>
    </div>
  );
}
