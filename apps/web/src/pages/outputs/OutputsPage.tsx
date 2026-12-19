import {
  BUILTIN_MULTIPORT_PACKS,
  type MultiPortPackId,
  type PlatformRole,
  type ProfileTarget,
  type QueryOverrides,
  type RuleMirror,
  type TargetFormat,
} from '@subdeck/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileCode2,
  KeyRound,
  LayoutGrid,
  MoreHorizontal,
  Network,
  Pencil,
  Play,
  Plus,
  QrCode,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useRoute } from 'wouter';
import { ApiError, api } from '@/api/client';
import { evaluatePoolChangeState } from './pool-change-diff';
import { queryKeys } from '@/api/query-keys';
import { useToast } from '@/components/ui/Toast';
import { ClientViewPreview } from '@/components/v3/ClientViewPreview';
import { V3CodeViewer } from '@/components/v3/CodeViewer';
import {
  PanelCard,
  PanelHead,
  SemanticBadge,
  V3Button,
  V3Dialog,
  V3Dropdown,
  V3Switch,
} from '@/components/v3/Primitives';
import { cn, copyToClipboard, formatRelativeTime } from '@/lib/format';

const PRIMARY_FORMATS: Array<{ value: TargetFormat; label: string; ext: string }> = [
  { value: 'mihomo', label: 'Mihomo YAML (Clash Meta)', ext: 'yaml' },
  { value: 'singbox', label: 'Sing-box JSON', ext: 'json' },
  { value: 'mihomo-js', label: 'Mihomo 覆写 JS', ext: 'js' },
  { value: 'shadowrocket-conf', label: 'Shadowrocket .conf（完整分流）', ext: 'conf' },
];

const COMPAT_FORMATS: Array<{ value: TargetFormat; label: string; ext: string }> = [
  { value: 'shadowrocket', label: 'Shadowrocket 节点订阅（纯 URI）', ext: 'txt' },
  { value: 'surge', label: 'Surge', ext: 'conf' },
  { value: 'loon', label: 'Loon', ext: 'conf' },
  { value: 'quanx', label: 'Quantumult X', ext: 'conf' },
  { value: 'base64', label: 'Base64 URI', ext: 'txt' },
];

const ALL_FORMAT_META = [...PRIMARY_FORMATS, ...COMPAT_FORMATS];

function formatLabel(target: ProfileTarget): string {
  if (target === 'auto') return '自动识别 (UA)';
  return ALL_FORMAT_META.find((f) => f.value === target)?.label ?? target;
}

function formatExt(target: TargetFormat): string {
  return ALL_FORMAT_META.find((f) => f.value === target)?.ext ?? 'txt';
}

const MULTIPORT_PACK_HINT = '可挂载到任意基础策略，无需单独选用多端口模板';

const MULTIPORT_PACK_LABELS: Record<MultiPortPackId, string> = {
  none: '关闭多端口 (none)',
  'ai-scraper-dual': '双端口 17890+27890 (ai-scraper-dual)',
  'ai-isolated-single': '单端口 17890 AI 隔离 (ai-isolated-single)',
};

const MULTIPORT_PACK_OPTIONS = BUILTIN_MULTIPORT_PACKS.map((pack) => ({
  id: pack.id,
  label: MULTIPORT_PACK_LABELS[pack.id],
  description: pack.description,
}));

function renderMultiPortPackBadge(pack?: MultiPortPackId) {
  if (!pack) return null;
  if (pack === 'ai-scraper-dual') {
    return <SemanticBadge tone="violet">双端口 17890/27890</SemanticBadge>;
  }
  if (pack === 'ai-isolated-single') {
    return <SemanticBadge tone="sky">AI 端口 17890</SemanticBadge>;
  }
  return <SemanticBadge tone="neutral">多端口已关闭</SemanticBadge>;
}

export function OutputsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [, setLocation] = useLocation();
  const [, routeParams] = useRoute('/outputs/:profileId');
  const routeProfileId = routeParams?.profileId;

  const [previewTarget, setPreviewTarget] = useState<TargetFormat>('mihomo');
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [previewMode, setPreviewMode] = useState<'groups' | 'ports' | 'source'>('groups');

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPoolId, setNewPoolId] = useState<string>('');
  const [newTemplateId, setNewTemplateId] = useState<string>('');
  const [newTarget, setNewTarget] = useState<TargetFormat>('mihomo');
  const [newMultiPortPack, setNewMultiPortPack] = useState<MultiPortPackId | ''>('');

  const [qrOpen, setQrOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [simPullOpen, setSimPullOpen] = useState(false);
  const [simPullLoading, setSimPullLoading] = useState(false);
  const [simPullResult, setSimPullResult] = useState<{
    status: number;
    etag: string | null;
    contentType: string | null;
    targetHeader: string | null;
    nodesHeader: string | null;
    warningsHeader: string | null;
    userinfoHeader: string | null;
    bytes: number;
    error?: string;
  } | null>(null);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [editProfileName, setEditProfileName] = useState('');
  const [editProfileDesc, setEditProfileDesc] = useState('');
  const [editProfileMultiPortPack, setEditProfileMultiPortPack] = useState<MultiPortPackId | ''>(
    '',
  );
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [rotateConfirmOpen, setRotateConfirmOpen] = useState(false);

  const profilesQuery = useQuery({
    queryKey: queryKeys.profiles.all(),
    queryFn: api.listProfiles,
  });

  const poolsQuery = useQuery({
    queryKey: queryKeys.pools.all(),
    queryFn: api.listPools,
  });

  const templatesQuery = useQuery({
    queryKey: queryKeys.templates.all(),
    queryFn: api.listTemplates,
  });

  const sourcesQuery = useQuery({
    queryKey: queryKeys.sources.all(),
    queryFn: api.listSources,
  });

  const profiles = profilesQuery.data ?? [];
  const pools = poolsQuery.data ?? [];
  const templates = templatesQuery.data ?? [];
  const enabledSourceIds = useMemo(
    () => (sourcesQuery.data ?? []).filter((s) => s.enabled).map((s) => s.id),
    [sourcesQuery.data],
  );

  const activeProfileId = useMemo(() => {
    if (routeProfileId && profiles.some((p) => p.id === routeProfileId)) return routeProfileId;
    return profiles[0]?.id ?? null;
  }, [profiles, routeProfileId]);

  const detailQuery = useQuery({
    queryKey: ['profile-detail', activeProfileId],
    queryFn: () => api.getProfile(activeProfileId as string),
    enabled: Boolean(activeProfileId),
  });

  const activeProfile = detailQuery.data ?? profiles.find((p) => p.id === activeProfileId) ?? null;

  const activeIdForSync = activeProfile?.id ?? null;
  const activeDefaultTarget = activeProfile?.defaultTarget ?? 'auto';
  const [poolChange, setPoolChange] = useState<{ profileId: string; poolId: string | null } | null>(
    null,
  );
  useEffect(() => {
    setPoolChange(null);
    if (!activeIdForSync) return;
    setPreviewTarget(activeDefaultTarget !== 'auto' ? activeDefaultTarget : 'mihomo');
  }, [activeIdForSync, activeDefaultTarget]);

  const effectivePreviewSourceIds = useMemo(() => {
    if (!activeProfile) return enabledSourceIds;
    return activeProfile.sourceIds;
  }, [activeProfile, enabledSourceIds]);

  const previewRetry = (failureCount: number, err: unknown) => {
    if (err instanceof ApiError && err.status >= 400 && err.status < 500) return false;
    return failureCount < 2;
  };
  const previewFor = (poolId: string | null) => {
    if (!activeProfile) throw new Error('No active profile');
    return api.previewTemplate(activeProfile.templateId, {
      poolId,
      useGlobalCleaning: true,
      sourceIds: effectivePreviewSourceIds,
      includeAllManualNodes: activeProfile.includeAllManualNodes,
      manualNodeIds: activeProfile.manualNodeIds,
      target: previewTarget,
      queryOverrides: {
        ...activeProfile.queryOverrides,
        platform:
          activeProfile.defaultPlatform !== 'auto'
            ? activeProfile.defaultPlatform
            : activeProfile.queryOverrides.platform,
      },
    });
  };
  const previewQuery = useQuery({
    queryKey: [
      ...queryKeys.outputs.livePreviewAll(),
      activeProfile?.id,
      activeProfile?.templateId,
      activeProfile?.poolId ?? null,
      effectivePreviewSourceIds,
      activeProfile?.includeAllManualNodes ?? true,
      activeProfile?.manualNodeIds ?? [],
      previewTarget,
      activeProfile?.defaultPlatform ?? 'auto',
      activeProfile?.queryOverrides ?? {},
    ],
    queryFn: () => previewFor(activeProfile?.poolId ?? null),
    enabled: Boolean(activeProfile?.templateId),
    retry: previewRetry,
  });

  const comparing = !!poolChange && poolChange.profileId === activeProfile?.id;
  const comparison = useQuery({
    queryKey: [
      ...queryKeys.outputs.livePreviewAll(),
      'compare',
      activeProfile?.id,
      activeProfile?.templateId,
      poolChange?.poolId ?? null,
      effectivePreviewSourceIds,
      activeProfile?.includeAllManualNodes ?? true,
      activeProfile?.manualNodeIds ?? [],
      previewTarget,
      activeProfile?.defaultPlatform ?? 'auto',
      activeProfile?.queryOverrides ?? {},
      activeProfile?.updatedAt,
    ],
    enabled: comparing,
    queryFn: () => previewFor(poolChange?.poolId ?? null),
    staleTime: 0,
    gcTime: 0,
    retry: previewRetry,
  });
  const poolChangeState = evaluatePoolChangeState({
    beforeNodes: previewQuery.data?.previewNodes,
    afterNodes: comparison.data?.previewNodes,
    beforeError: previewQuery.error,
    afterError: comparison.error,
    isFetching: comparison.isFetching || previewQuery.isFetching,
  });
  const activeSubUrl = useMemo(() => {
    const detail = detailQuery.data;
    if (!detail) return '';
    const targetKey = detail.defaultTarget === 'auto' ? 'auto' : previewTarget;
    const byTarget =
      detail.urls[targetKey] || detail.urls.auto || Object.values(detail.urls)[0] || '';
    if (!byTarget) return '';
    if (byTarget.startsWith('http://') || byTarget.startsWith('https://')) return byTarget;
    if (typeof window !== 'undefined') return `${window.location.origin}${byTarget}`;
    return byTarget;
  }, [detailQuery.data, previewTarget]);

  const runLiveSimulatedPull = async () => {
    if (!activeSubUrl) return;
    setSimPullLoading(true);
    setSimPullResult(null);
    try {
      const pullUrl =
        activeProfile?.defaultTarget === 'auto'
          ? `${activeSubUrl}${activeSubUrl.includes('?') ? '&' : '?'}target=${encodeURIComponent(previewTarget)}`
          : activeSubUrl;
      const res = await fetch(pullUrl, { method: 'GET', cache: 'no-store' });
      const text = await res.text();
      setSimPullResult({
        status: res.status,
        etag: res.headers.get('etag'),
        contentType: res.headers.get('content-type'),
        targetHeader: res.headers.get('x-subdeck-target'),
        nodesHeader: res.headers.get('x-subdeck-nodes'),
        warningsHeader: res.headers.get('x-subdeck-warnings'),
        userinfoHeader: res.headers.get('subscription-userinfo'),
        bytes: new Blob([text]).size,
      });
    } catch (err) {
      setSimPullResult({
        status: 0,
        etag: null,
        contentType: null,
        targetHeader: null,
        nodesHeader: null,
        warningsHeader: null,
        userinfoHeader: null,
        bytes: 0,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSimPullLoading(false);
    }
  };

  useEffect(() => {
    if (!qrOpen || !activeSubUrl) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    void import('qrcode').then((QRCode) =>
      QRCode.toDataURL(activeSubUrl, { width: 220, margin: 2 }).then((url) => {
        if (!cancelled) setQrDataUrl(url);
      }),
    );
    return () => {
      cancelled = true;
    };
  }, [qrOpen, activeSubUrl]);

  const updateMut = useMutation({
    mutationFn: (patch: Parameters<typeof api.updateProfile>[1]) =>
      api.updateProfile(activeProfileId as string, patch),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.profiles.all() });
      void qc.invalidateQueries({ queryKey: ['profile-detail', activeProfileId] });
    },
    onError: (err) =>
      toast.error('更新输出配置失败', err instanceof Error ? err.message : String(err)),
  });

  const switchPoolMut = useMutation({
    mutationFn: ({ profileId, poolId }: { profileId: string; poolId: string | null }) =>
      api.updateProfile(profileId, { poolId }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: queryKeys.profiles.all() });
      void qc.invalidateQueries({ queryKey: ['profile-detail', vars.profileId] });
      void qc.invalidateQueries({ queryKey: queryKeys.outputs.livePreviewAll() });
    },
    onError: (err) =>
      toast.error('切换节点池失败', err instanceof Error ? err.message : String(err)),
  });

  const createMut = useMutation({
    mutationFn: () => {
      const tplId = newTemplateId || templates[0]?.id;
      if (!tplId) throw new Error('请先选择策略方案');
      return api.createProfile({
        name: newName.trim() || '新终端订阅',
        description: newDesc.trim(),
        templateId: tplId,
        poolId: newPoolId || null,
        sourceIds: [],
        includeAllManualNodes: true,
        manualNodeIds: [],
        defaultTarget: newTarget,
        queryOverrides: {
          dnsMode: 'fake-ip',
          ...(newMultiPortPack ? { multiPortPack: newMultiPortPack } : {}),
        },
        enabled: true,
        autoSyncOnFetch: false,
      });
    },
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: queryKeys.profiles.all() });
      setCreateOpen(false);
      setNewName('');
      setNewDesc('');
      setNewMultiPortPack('');
      setLocation(`/outputs/${created.id}`);
      toast.success('已创建输出配置', created.name);
    },
    onError: (err) => toast.error('创建失败', err instanceof Error ? err.message : String(err)),
  });

  const rotateMut = useMutation({
    mutationFn: () => api.rotateProfileToken(activeProfileId as string),
    onSuccess: () => {
      setRotateConfirmOpen(false);
      void qc.invalidateQueries({ queryKey: queryKeys.profiles.all() });
      void qc.invalidateQueries({ queryKey: ['profile-detail', activeProfileId] });
      toast.success('订阅 Token 已轮换', '旧订阅链接已立即失效');
    },
    onError: (err) => toast.error('轮换失败', err instanceof Error ? err.message : String(err)),
  });

  const deleteMut = useMutation({
    mutationFn: () => api.deleteProfile(activeProfileId as string),
    onSuccess: () => {
      setDeleteConfirmOpen(false);
      void qc.invalidateQueries({ queryKey: queryKeys.profiles.all() });
      setLocation('/outputs');
      toast.success('已删除输出配置');
    },
    onError: (err) => toast.error('删除失败', err instanceof Error ? err.message : String(err)),
  });

  const patchQueryOverrides = (partial: Partial<QueryOverrides>) => {
    if (!activeProfile) return;
    const merged: QueryOverrides = {
      ...activeProfile.queryOverrides,
      ...partial,
    };
    if ('multiPortPack' in partial && partial.multiPortPack === undefined) {
      delete merged.multiPortPack;
    }
    updateMut.mutate({
      queryOverrides: merged,
    });
  };

  const handleCopyUrl = async () => {
    if (!activeSubUrl) return;
    const ok = await copyToClipboard(activeSubUrl);
    if (ok) {
      setCopiedUrl(true);
      toast.success('订阅链接已复制');
      window.setTimeout(() => setCopiedUrl(false), 1800);
    }
  };

  const handleDownloadCompiled = () => {
    const data = previewQuery.data;
    if (!data?.content || !activeProfile) return;
    const blob = new Blob([data.content], { type: data.contentType || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeProfile.name.replace(/[^\w\u4e00-\u9fa5-]+/g, '_')}.${formatExt(previewTarget)}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="v3-master-detail">
      {/* Left column: Output profiles list */}
      <PanelCard className="h-fit">
        <PanelHead
          title="输出配置"
          count={profiles.length}
          actions={
            <V3Button
              size="xs"
              variant="primary"
              onClick={() => {
                setNewTemplateId(templates[0]?.id ?? '');
                setNewPoolId(pools[0]?.id ?? '');
                setNewMultiPortPack('');
                setCreateOpen(true);
              }}
            >
              <Plus className="h-3 w-3" />
              新增
            </V3Button>
          }
        />
        <div className="v3-master-scroll divide-y divide-slate-100 p-1.5 dark:divide-slate-800/80">
          {profiles.map((p) => {
            const active = p.id === activeProfileId;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setLocation(`/outputs/${p.id}`)}
                className={cn(
                  'w-full rounded-lg px-2.5 py-2 text-left transition-colors',
                  active
                    ? 'bg-indigo-50/90 ring-1 ring-indigo-200 dark:bg-indigo-950/50 dark:ring-indigo-800'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-slate-900 dark:text-slate-100">
                    <span
                      className={cn(
                        'h-1.5 w-1.5 shrink-0 rounded-full',
                        p.enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600',
                      )}
                    />
                    <span className="truncate">{p.name}</span>
                  </span>
                  <SemanticBadge tone={active ? 'indigo' : 'neutral'}>
                    {p.defaultTarget === 'auto' ? 'Auto' : p.defaultTarget}
                  </SemanticBadge>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="truncate">{p.poolName || '全部启用源'}</span>
                  <span>×</span>
                  <span className="truncate">{p.templateName || p.templateId}</span>
                </div>
                {p.queryOverrides.multiPortPack && (
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    {renderMultiPortPackBadge(p.queryOverrides.multiPortPack)}
                  </div>
                )}
                <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                  <span>拉取 {p.accessCount} 次</span>
                  <span>{p.lastAccessAt ? formatRelativeTime(p.lastAccessAt) : '尚未拉取'}</span>
                </div>
              </button>
            );
          })}

          {profiles.length === 0 && (
            <div className="px-3 py-10 text-center text-xs text-slate-400 dark:text-slate-500">
              {profilesQuery.isLoading ? '正在加载输出配置...' : '还没有输出配置，点击右上角新增。'}
            </div>
          )}
        </div>
      </PanelCard>

      {/* Right column: Orthogonal binding, distribution & live compiled code */}
      <div className="min-w-0 space-y-3">
        {!activeProfile ? (
          <PanelCard className="p-8 text-center text-xs text-slate-400 dark:text-slate-500">
            请从左侧选择或新建一个输出配置。
          </PanelCard>
        ) : (
          <>
            <PanelCard>
              <PanelHead
                title={activeProfile.name}
                badge={
                  <div className="flex items-center gap-1.5">
                    {activeProfile.enabled ? (
                      <SemanticBadge tone="emerald" dot>
                        在线分发
                      </SemanticBadge>
                    ) : (
                      <SemanticBadge tone="neutral">已停用</SemanticBadge>
                    )}
                    {renderMultiPortPackBadge(activeProfile.queryOverrides.multiPortPack)}
                  </div>
                }
                actions={
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      aria-label="切换预览编译格式"
                      title="仅切换下方预览格式；如需修改终端默认下发格式请在编译选项中调整"
                      value={previewTarget}
                      onChange={(e) => setPreviewTarget(e.target.value as TargetFormat)}
                      className="v3-select h-7 text-xs"
                    >
                      <optgroup label="主流客户端">
                        {PRIMARY_FORMATS.map((f) => (
                          <option key={f.value} value={f.value}>
                            {f.label}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="兼容格式">
                        {COMPAT_FORMATS.map((f) => (
                          <option key={f.value} value={f.value}>
                            {f.label}
                          </option>
                        ))}
                      </optgroup>
                    </select>

                    <V3Switch
                      checked={activeProfile.enabled}
                      onCheckedChange={(checked) => updateMut.mutate({ enabled: checked })}
                      ariaLabel="启用此输出配置"
                    />

                    <V3Dropdown
                      trigger={
                        <V3Button size="xs">
                          操作
                          <MoreHorizontal className="h-3.5 w-3.5" />
                        </V3Button>
                      }
                      items={[
                        {
                          label: '订阅二维码',
                          icon: <QrCode className="h-3.5 w-3.5" />,
                          onSelect: () => setQrOpen(true),
                        },
                        {
                          label: '下载编译配置',
                          icon: <Download className="h-3.5 w-3.5" />,
                          onSelect: handleDownloadCompiled,
                          disabled: !previewQuery.data?.content,
                        },
                        {
                          label: '编辑终端配置',
                          icon: <Pencil className="h-3.5 w-3.5" />,
                          onSelect: () => {
                            setEditProfileName(activeProfile.name);
                            setEditProfileDesc(activeProfile.description);
                            setEditProfileMultiPortPack(
                              activeProfile.queryOverrides.multiPortPack ?? '',
                            );
                            setEditProfileOpen(true);
                          },
                        },
                        {
                          label: '真实模拟拉取 (/sub)',
                          icon: <Play className="h-3.5 w-3.5" />,
                          onSelect: () => {
                            setSimPullOpen(true);
                            void runLiveSimulatedPull();
                          },
                        },
                        {
                          label: '轮换订阅 Token',
                          icon: <KeyRound className="h-3.5 w-3.5" />,
                          onSelect: () => setRotateConfirmOpen(true),
                        },
                        {
                          label: '删除终端',
                          icon: <Trash2 className="h-3.5 w-3.5" />,
                          danger: true,
                          onSelect: () => setDeleteConfirmOpen(true),
                        },
                      ]}
                    />
                  </div>
                }
              />

              <div className="space-y-3 p-3">
                {/* Orthogonal Binding Row: [Virtual Node Pool × Strategy Scheme × Platform × Multi-Port Pack] */}
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label
                      htmlFor="output-pool-select"
                      className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400"
                    >
                      节点池
                    </label>
                    <select
                      id="output-pool-select"
                      value={activeProfile.poolId ?? ''}
                      onChange={(e) => {
                        void previewQuery.refetch();
                        setPoolChange({
                          profileId: activeProfile.id,
                          poolId: e.target.value || null,
                        });
                      }}
                      className="v3-select h-8 w-full text-xs"
                    >
                      {activeProfile.poolId &&
                        !pools.some((p) => p.id === activeProfile.poolId) && (
                          <option value={activeProfile.poolId} disabled>
                            已失效节点池（请重新绑定）
                          </option>
                        )}
                      <option value="">
                        {activeProfile.sourceIds.length
                          ? '终端指定源 · 全局清洗'
                          : '全部启用源 · 全局清洗'}
                      </option>
                      {pools.map((pool) => (
                        <option key={pool.id} value={pool.id}>
                          {pool.name}
                          {pool.onlyQuality ? ' · 仅优选' : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="output-scheme-select"
                      className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400"
                    >
                      策略方案
                    </label>
                    <select
                      id="output-scheme-select"
                      value={activeProfile.templateId}
                      onChange={(e) => updateMut.mutate({ templateId: e.target.value })}
                      className="v3-select h-8 w-full text-xs"
                    >
                      {templates.map((tpl) => (
                        <option key={tpl.id} value={tpl.id}>
                          {tpl.name} {tpl.isBuiltin ? '[内置]' : '[自定义]'}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="output-platform-select"
                      className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400"
                    >
                      目标平台
                    </label>
                    <select
                      id="output-platform-select"
                      value={activeProfile.defaultPlatform}
                      onChange={(e) =>
                        updateMut.mutate({ defaultPlatform: e.target.value as PlatformRole })
                      }
                      className="v3-select h-8 w-full text-xs"
                    >
                      <option value="auto">自动识别 (Auto)</option>
                      <option value="router">软路由 (OpenClash / Router)</option>
                      <option value="desktop">桌面端 (Desktop)</option>
                      <option value="mobile">移动端 (Mobile)</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="output-multiport-pack-select"
                      className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400"
                    >
                      多端口套件
                    </label>
                    <select
                      id="output-multiport-pack-select"
                      value={activeProfile.queryOverrides.multiPortPack ?? ''}
                      onChange={(e) =>
                        patchQueryOverrides({
                          multiPortPack: (e.target.value || undefined) as
                            | MultiPortPackId
                            | undefined,
                        })
                      }
                      className="v3-select h-8 w-full text-xs"
                    >
                      <option value="">默认跟随策略</option>
                      {MULTIPORT_PACK_OPTIONS.map((pack) => (
                        <option key={pack.id} value={pack.id} title={pack.description}>
                          {pack.label}
                        </option>
                      ))}
                    </select>
                    <p className="mt-1 text-[10px] text-slate-400 dark:text-slate-500">
                      {MULTIPORT_PACK_HINT}
                    </p>
                  </div>
                </div>

                {/* Subscription URL bar */}
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    aria-label="订阅分发 URL"
                    value={activeSubUrl || '正在生成订阅链接...'}
                    onFocus={(e) => e.currentTarget.select()}
                    className="v3-input h-8 min-w-[200px] flex-1 bg-slate-50 font-mono text-[11px] text-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  />
                  <V3Button
                    size="sm"
                    variant={copiedUrl ? 'secondary' : 'primary'}
                    onClick={handleCopyUrl}
                    disabled={!activeSubUrl}
                    className={cn(
                      copiedUrl &&
                        'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
                    )}
                  >
                    {copiedUrl ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        已复制
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        复制订阅
                      </>
                    )}
                  </V3Button>
                </div>

                {/* Collapsible compile options + immutable empty-guard badge */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800/80">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setOptionsOpen((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <SlidersHorizontal className="h-3 w-3" />
                      编译选项
                      {optionsOpen ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )}
                    </button>
                    <SemanticBadge tone="emerald">
                      <ShieldCheck className="h-3 w-3" />
                      空组防断网已锁定 (empty-guard)
                    </SemanticBadge>
                    {previewQuery.data?.stats && (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        节点 {previewQuery.data.stats.survivingNodeCount}/
                        {previewQuery.data.stats.inputNodeCount} · 代理分组{' '}
                        {previewQuery.data.stats.emittedGroupCount} · 规则集{' '}
                        {previewQuery.data.stats.ruleSetCount}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-400">
                    Token 前缀 <code className="font-mono">{activeProfile.tokenPrefix}</code>
                  </span>
                </div>

                {optionsOpen && (
                  <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 sm:grid-cols-2 lg:grid-cols-5 dark:border-slate-800 dark:bg-slate-900/50">
                    <div>
                      <label
                        htmlFor="opt-default-target"
                        className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400"
                      >
                        终端默认下发格式
                      </label>
                      <select
                        id="opt-default-target"
                        value={activeProfile.defaultTarget}
                        onChange={(e) => {
                          const next = e.target.value as ProfileTarget;
                          updateMut.mutate({ defaultTarget: next });
                          if (next !== 'auto') setPreviewTarget(next);
                        }}
                        className="v3-select h-7 w-full text-xs"
                      >
                        <option value="auto">自动识别 (UA 自适应)</option>
                        <optgroup label="主流客户端">
                          {PRIMARY_FORMATS.map((f) => (
                            <option key={f.value} value={f.value}>
                              {f.label}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="兼容格式">
                          {COMPAT_FORMATS.map((f) => (
                            <option key={f.value} value={f.value}>
                              {f.label}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="opt-dns-mode"
                        className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400"
                      >
                        DNS 覆写模式
                      </label>
                      <select
                        id="opt-dns-mode"
                        value={activeProfile.queryOverrides.dnsMode ?? ''}
                        onChange={(e) =>
                          patchQueryOverrides({
                            dnsMode: (e.target.value || undefined) as
                              | 'fake-ip'
                              | 'redir-host'
                              | undefined,
                          })
                        }
                        className="v3-select h-7 w-full text-xs"
                      >
                        <option value="">跟随方案默认</option>
                        <option value="fake-ip">Fake-IP（推荐）</option>
                        <option value="redir-host">Redir-Host</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="opt-rule-mirror"
                        className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400"
                      >
                        规则集镜像覆写
                      </label>
                      <select
                        id="opt-rule-mirror"
                        value={activeProfile.queryOverrides.ruleMirror ?? ''}
                        onChange={(e) =>
                          patchQueryOverrides({
                            ruleMirror: (e.target.value || undefined) as RuleMirror | undefined,
                          })
                        }
                        className="v3-select h-7 w-full text-xs"
                      >
                        <option value="">跟随系统默认</option>
                        <option value="jsdelivr-testingcf">jsDelivr CF</option>
                        <option value="jsdelivr">jsDelivr</option>
                        <option value="jsdelivr-fastly">jsDelivr Fastly</option>
                        <option value="ghproxy">GHProxy</option>
                        <option value="off">直连 GitHub</option>
                      </select>
                    </div>

                    <div className="flex flex-col justify-center gap-2">
                      <V3Switch
                        label="多端口并发监听"
                        checked={activeProfile.queryOverrides.multiPortEnabled ?? true}
                        onCheckedChange={(checked) =>
                          patchQueryOverrides({ multiPortEnabled: checked })
                        }
                      />
                      <V3Switch
                        label="启用 IPv6"
                        checked={Boolean(activeProfile.queryOverrides.ipv6)}
                        onCheckedChange={(checked) => patchQueryOverrides({ ipv6: checked })}
                      />
                    </div>

                    <div className="flex flex-col justify-center gap-2">
                      <V3Switch
                        label="阻断 QUIC (防 AI 断流)"
                        checked={activeProfile.queryOverrides.blockQuic ?? true}
                        onCheckedChange={(checked) => patchQueryOverrides({ blockQuic: checked })}
                      />
                      <V3Switch
                        label="拉取时自动同步上游"
                        checked={activeProfile.autoSyncOnFetch}
                        onCheckedChange={(checked) =>
                          updateMut.mutate({ autoSyncOnFetch: checked })
                        }
                      />
                    </div>
                  </div>
                )}

                {/* Diagnostics warnings if any */}
                {previewQuery.data && previewQuery.data.diagnostics.length > 0 && (
                  <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50/60 p-2.5 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                    {previewQuery.data.diagnostics.slice(0, 4).map((d) => (
                      <div key={`${d.code}-${d.message}`} className="flex items-start gap-1.5">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          <strong>[{d.code}]</strong> {d.message}
                          {d.hint ? ` — ${d.hint}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </PanelCard>

            {/* Live Preview Panel: Flat 3-Tab Switcher (Groups | Per-Port Rules | Source) */}
            <PanelCard>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/60 px-3 py-2 dark:border-slate-800/80 dark:bg-slate-900/40">
                <div
                  role="tablist"
                  aria-label="输出配置预览模式"
                  className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200/80 bg-white/90 p-0.5 dark:border-slate-800 dark:bg-slate-950/70"
                >
                  <button
                    role="tab"
                    aria-selected={previewMode === 'groups'}
                    type="button"
                    onClick={() => setPreviewMode('groups')}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                      previewMode === 'groups'
                        ? 'bg-indigo-600 text-white shadow-xs dark:bg-indigo-500'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100',
                    )}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    <span>
                      代理分组
                      {previewQuery.data?.clientView
                        ? ` (${previewQuery.data.clientView.groups.length})`
                        : ''}
                    </span>
                  </button>
                  <button
                    role="tab"
                    aria-selected={previewMode === 'ports'}
                    type="button"
                    onClick={() => setPreviewMode('ports')}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                      previewMode === 'ports'
                        ? 'bg-indigo-600 text-white shadow-xs dark:bg-indigo-500'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100',
                    )}
                  >
                    <Network className="h-3.5 w-3.5" />
                    <span>
                      分端口规则
                      {previewQuery.data?.clientView?.ports?.length
                        ? ` (${previewQuery.data.clientView.ports.length})`
                        : ''}
                    </span>
                  </button>
                  <button
                    role="tab"
                    aria-selected={previewMode === 'source'}
                    type="button"
                    onClick={() => setPreviewMode('source')}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                      previewMode === 'source'
                        ? 'bg-indigo-600 text-white shadow-xs dark:bg-indigo-500'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100',
                    )}
                  >
                    <FileCode2 className="h-3.5 w-3.5" />
                    <span>配置文件源码</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <SemanticBadge tone="sky">{formatLabel(previewTarget)}</SemanticBadge>
                  {previewQuery.data?.cleaningSource && (
                    <SemanticBadge tone="neutral">
                      {previewQuery.data.cleaningSource === 'global' ? '全局清洗' : '方案内建清洗'}
                    </SemanticBadge>
                  )}
                  {activeProfile.queryOverrides.multiPortEnabled !== false &&
                    activeProfile.queryOverrides.multiPortPack &&
                    activeProfile.queryOverrides.multiPortPack !== 'none' &&
                    renderMultiPortPackBadge(activeProfile.queryOverrides.multiPortPack)}
                </div>
              </div>

              {previewMode !== 'source' ? (
                <div className="p-3">
                  {previewQuery.data?.clientView &&
                  previewQuery.data.clientView.groups.length === 0 &&
                  (previewTarget === 'base64' || previewTarget === 'shadowrocket') ? (
                    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <p>
                        当前目标格式（{formatLabel(previewTarget)}
                        ）为纯节点订阅列表，不包含代理分组结构。
                      </p>
                      <V3Button
                        size="xs"
                        variant="secondary"
                        onClick={() => setPreviewMode('source')}
                      >
                        <FileCode2 className="h-3 w-3" />
                        <span>查看纯节点源码</span>
                      </V3Button>
                    </div>
                  ) : (
                    <ClientViewPreview
                      key={activeProfile.id}
                      clientView={previewQuery.data?.clientView}
                      loading={previewQuery.isFetching}
                      activeTab={previewMode}
                      onTabChange={(next) => setPreviewMode(next)}
                      hideInternalTabs
                      emptyText="暂无可预览的代理分组，请检查节点池或策略方案。"
                    />
                  )}
                </div>
              ) : (
                <div className="p-2">
                  <V3CodeViewer
                    label={`${formatLabel(previewTarget)} 实时编译源码`}
                    content={previewQuery.data?.content ?? ''}
                    filename={`${activeProfile.name}.${formatExt(previewTarget)}`}
                    loading={previewQuery.isFetching}
                    maxHeightClass="max-h-[520px]"
                  />
                </div>
              )}
            </PanelCard>
          </>
        )}
      </div>

      {/* Create Output Profile Dialog */}
      <V3Dialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="新增输出配置"
        description="组合绑定节点池、策略方案与多端口套件，独立分配订阅 Token。"
        footer={
          <>
            <V3Button size="sm" onClick={() => setCreateOpen(false)}>
              取消
            </V3Button>
            <V3Button
              size="sm"
              variant="primary"
              disabled={createMut.isPending}
              onClick={() => createMut.mutate()}
            >
              {createMut.isPending ? '创建中...' : '立即创建'}
            </V3Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label htmlFor="new-prof-name" className="mb-1 block text-xs font-medium">
              终端名称
            </label>
            <input
              id="new-prof-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="例如：iStoreOS 软路由 / iPhone 小火箭"
              className="v3-input h-8 w-full text-xs"
            />
          </div>
          <div>
            <label htmlFor="new-prof-desc" className="mb-1 block text-xs font-medium">
              备注说明（可选）
            </label>
            <input
              id="new-prof-desc"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="例如：家宽优选 + 2026 标准分流"
              className="v3-input h-8 w-full text-xs"
            />
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <div>
              <label htmlFor="new-prof-pool" className="mb-1 block text-xs font-medium">
                绑定虚拟节点池
              </label>
              <select
                id="new-prof-pool"
                value={newPoolId}
                onChange={(e) => setNewPoolId(e.target.value)}
                className="v3-select h-8 w-full text-xs"
              >
                <option value="">全部洗后可用池（全部启用源 · 全局清洗）</option>
                {pools.map((pool) => (
                  <option key={pool.id} value={pool.id}>
                    {pool.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="new-prof-tpl" className="mb-1 block text-xs font-medium">
                策略方案
              </label>
              <select
                id="new-prof-tpl"
                value={newTemplateId}
                onChange={(e) => setNewTemplateId(e.target.value)}
                className="v3-select h-8 w-full text-xs"
              >
                {templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="new-prof-target" className="mb-1 block text-xs font-medium">
              默认输出格式
            </label>
            <select
              id="new-prof-target"
              value={newTarget}
              onChange={(e) => setNewTarget(e.target.value as TargetFormat)}
              className="v3-select h-8 w-full text-xs"
            >
              <optgroup label="主流客户端">
                {PRIMARY_FORMATS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="兼容格式">
                {COMPAT_FORMATS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
          <div>
            <label htmlFor="new-prof-multiport" className="mb-1 block text-xs font-medium">
              多端口正交套件
            </label>
            <select
              id="new-prof-multiport"
              value={newMultiPortPack}
              onChange={(e) => setNewMultiPortPack(e.target.value as MultiPortPackId | '')}
              className="v3-select h-8 w-full text-xs"
            >
              <option value="">默认跟随策略</option>
              {MULTIPORT_PACK_OPTIONS.map((pack) => (
                <option key={pack.id} value={pack.id} title={pack.description}>
                  {pack.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {MULTIPORT_PACK_HINT}
            </p>
          </div>
        </div>
      </V3Dialog>

      {/* QR Code Dialog */}
      <V3Dialog
        open={qrOpen}
        onOpenChange={setQrOpen}
        title="订阅二维码"
        description={activeProfile?.name}
      >
        <div className="flex flex-col items-center gap-3 py-2">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt="订阅二维码"
              className="h-[220px] w-[220px] rounded-lg border border-slate-200 bg-white p-2"
            />
          ) : (
            <div className="flex h-[220px] w-[220px] items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-400">
              正在生成二维码...
            </div>
          )}
          <code className="max-w-full break-all rounded bg-slate-100 px-2 py-1 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {activeSubUrl}
          </code>
        </div>
      </V3Dialog>

      {/* Edit Profile Name, Description & Multi-Port Pack Dialog */}
      <V3Dialog
        open={editProfileOpen}
        onOpenChange={setEditProfileOpen}
        title="编辑终端配置"
        footer={
          <>
            <V3Button size="sm" onClick={() => setEditProfileOpen(false)}>
              取消
            </V3Button>
            <V3Button
              size="sm"
              variant="primary"
              disabled={updateMut.isPending || !editProfileName.trim()}
              onClick={() => {
                if (!activeProfile) return;
                const nextOverrides: QueryOverrides = {
                  ...activeProfile.queryOverrides,
                };
                if (editProfileMultiPortPack) {
                  nextOverrides.multiPortPack = editProfileMultiPortPack;
                } else {
                  delete nextOverrides.multiPortPack;
                }
                updateMut.mutate(
                  {
                    name: editProfileName.trim(),
                    description: editProfileDesc.trim(),
                    queryOverrides: nextOverrides,
                  },
                  {
                    onSuccess: () => {
                      setEditProfileOpen(false);
                      toast.success('终端信息已更新');
                    },
                  },
                );
              }}
            >
              保存
            </V3Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label htmlFor="edit-prof-name" className="mb-1 block text-xs font-medium">
              终端名称
            </label>
            <input
              id="edit-prof-name"
              value={editProfileName}
              onChange={(e) => setEditProfileName(e.target.value)}
              className="v3-input h-8 w-full text-xs"
            />
          </div>
          <div>
            <label htmlFor="edit-prof-desc" className="mb-1 block text-xs font-medium">
              备注说明
            </label>
            <input
              id="edit-prof-desc"
              value={editProfileDesc}
              onChange={(e) => setEditProfileDesc(e.target.value)}
              className="v3-input h-8 w-full text-xs"
            />
          </div>
          <div>
            <label htmlFor="edit-prof-multiport" className="mb-1 block text-xs font-medium">
              多端口正交套件
            </label>
            <select
              id="edit-prof-multiport"
              value={editProfileMultiPortPack}
              onChange={(e) => setEditProfileMultiPortPack(e.target.value as MultiPortPackId | '')}
              className="v3-select h-8 w-full text-xs"
            >
              <option value="">默认跟随策略</option>
              {MULTIPORT_PACK_OPTIONS.map((pack) => (
                <option key={pack.id} value={pack.id} title={pack.description}>
                  {pack.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {MULTIPORT_PACK_HINT}
            </p>
          </div>
        </div>
      </V3Dialog>

      {/* Real /sub/:token Simulate Pull Dialog */}
      <V3Dialog
        open={simPullOpen}
        onOpenChange={setSimPullOpen}
        title="真实模拟客户端拉取诊断 (/sub/:token)"
        description={`目标格式：${formatLabel(previewTarget)}`}
        footer={
          <V3Button
            size="sm"
            variant="primary"
            disabled={simPullLoading}
            onClick={() => void runLiveSimulatedPull()}
          >
            {simPullLoading ? '拉取中...' : '重新拉取'}
          </V3Button>
        }
      >
        <div className="space-y-2.5 text-xs">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-[11px] dark:border-slate-800 dark:bg-slate-900">
            <div className="break-all">GET {activeSubUrl}</div>
            {simPullLoading ? (
              <div className="mt-2 text-slate-400">正在向 /sub/:token 发起真实请求...</div>
            ) : simPullResult?.error ? (
              <div className="mt-2 text-rose-600 dark:text-rose-400">
                请求失败：{simPullResult.error}
              </div>
            ) : simPullResult ? (
              <div className="mt-1.5 space-y-0.5 text-slate-600 dark:text-slate-300">
                <div>HTTP Status: {simPullResult.status}</div>
                <div>Content-Type: {simPullResult.contentType ?? '—'}</div>
                <div>ETag: {simPullResult.etag ?? '—'}</div>
                <div>X-SubDeck-Target: {simPullResult.targetHeader ?? '—'}</div>
                <div>X-SubDeck-Nodes: {simPullResult.nodesHeader ?? '—'}</div>
                <div>X-SubDeck-Warnings: {simPullResult.warningsHeader ?? '0'}</div>
                {simPullResult.userinfoHeader && (
                  <div className="break-all">
                    Subscription-Userinfo: {simPullResult.userinfoHeader}
                  </div>
                )}
                <div>Payload Size: {simPullResult.bytes.toLocaleString()} bytes</div>
              </div>
            ) : null}
          </div>
        </div>
      </V3Dialog>

      <V3Dialog
        open={comparing}
        onOpenChange={(open) => {
          if (!open) setPoolChange(null);
        }}
        title="确认节点池变更"
        description={`${activeProfile?.name ?? ''} · ${formatLabel(previewTarget)} · ${
          poolChange?.poolId
            ? (pools.find((p) => p.id === poolChange.poolId)?.name ?? poolChange.poolId)
            : activeProfile?.sourceIds.length
              ? '终端指定源 · 全局清洗'
              : '全部启用源 · 全局清洗'
        }`}
        footer={
          <>
            <V3Button size="sm" onClick={() => setPoolChange(null)}>
              取消
            </V3Button>
            {poolChangeState.fatalErrorMessage && (
              <V3Button
                size="sm"
                variant="secondary"
                disabled={poolChangeState.busy}
                onClick={() => {
                  void previewQuery.refetch();
                  void comparison.refetch();
                }}
              >
                重试预览
              </V3Button>
            )}
            <V3Button
              size="sm"
              variant="primary"
              disabled={!poolChangeState.canConfirm || switchPoolMut.isPending}
              onClick={() =>
                poolChange &&
                switchPoolMut.mutate(
                  { profileId: poolChange.profileId, poolId: poolChange.poolId },
                  { onSuccess: () => setPoolChange(null) },
                )
              }
            >
              确认切换
            </V3Button>
          </>
        }
      >
        {poolChangeState.busy ? (
          '正在对比两份配置…'
        ) : poolChangeState.fatalErrorMessage ? (
          <div className="space-y-2 text-xs">
            <p className="text-rose-600 dark:text-rose-300">
              目标配置预览失败：{poolChangeState.fatalErrorMessage}
            </p>
            <p className="text-slate-500 dark:text-slate-400">
              请检查策略方案与目标节点池后点击“重试预览”。
            </p>
          </div>
        ) : (
          <div className="space-y-3 text-xs">
            {poolChangeState.degradedBefore && (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-amber-700 dark:text-amber-300">
                原配置预览失败（{poolChangeState.beforeErrorMessage}
                ），无法计算增删差异。确认后将按目标池下发 {poolChangeState.after.length}{' '}
                个节点以恢复绑定。
              </p>
            )}
            {previewTarget === 'mihomo-js' && (
              <p className="text-slate-500 dark:text-slate-400">
                Mihomo JS 仅输出覆写脚本，不直接内嵌代理节点。
              </p>
            )}
            {activeProfile &&
              previewTarget !== 'mihomo-js' &&
              (activeProfile.defaultTarget === 'auto' ||
                previewTarget !== activeProfile.defaultTarget) && (
                <p className="text-slate-500 dark:text-slate-400">
                  当前对比按「{formatLabel(previewTarget)}
                  」格式过滤，若终端同时用于其他客户端，请一并核对协议支持差异。
                </p>
              )}
            <div className="flex flex-wrap items-center gap-2">
              <strong>
                {poolChangeState.degradedBefore
                  ? `目标池 ${poolChangeState.after.length} 个节点`
                  : `${poolChangeState.before.length} → ${poolChangeState.after.length} 个节点`}
              </strong>
              {!poolChangeState.degradedBefore && (
                <>
                  <SemanticBadge tone="emerald">新增 {poolChangeState.added.length}</SemanticBadge>
                  <SemanticBadge tone="rose">移除 {poolChangeState.removed.length}</SemanticBadge>
                </>
              )}
            </div>
            {!poolChangeState.degradedBefore && poolChangeState.added.length > 0 && (
              <p className="text-amber-600 dark:text-amber-300">
                原订阅链接将包含新增节点，请核对来源。
              </p>
            )}
            {!poolChangeState.after.length && previewTarget !== 'mihomo-js' && (
              <p>目标池没有可分发节点。</p>
            )}
            {poolChangeState.degradedBefore
              ? poolChangeState.after.length > 0 && (
                  <details open>
                    <summary className="cursor-pointer font-medium">
                      目标池节点 ·{' '}
                      {[...new Set(poolChangeState.after.map((n) => n.source))].join('、')}
                    </summary>
                    <ul className="mt-2 max-h-36 overflow-auto rounded-lg bg-slate-500/5 p-2">
                      {poolChangeState.after.map((n) => (
                        <li className="break-all py-0.5" key={n.key}>
                          {n.source} · {n.name}
                        </li>
                      ))}
                    </ul>
                  </details>
                )
              : [poolChangeState.added, poolChangeState.removed].map(
                  (list, i) =>
                    list.length > 0 && (
                      <details key={i === 0 ? 'added' : 'removed'} open>
                        <summary className="cursor-pointer font-medium">
                          {i === 0 ? '新增' : '移除'} ·{' '}
                          {[...new Set(list.map((n) => n.source))].join('、')}
                        </summary>
                        <ul className="mt-2 max-h-36 overflow-auto rounded-lg bg-slate-500/5 p-2">
                          {list.map((n) => (
                            <li className="break-all py-0.5" key={n.key}>
                              {n.source} · {n.name}
                            </li>
                          ))}
                        </ul>
                      </details>
                    ),
                )}
            {!poolChangeState.degradedBefore &&
              !poolChangeState.added.length &&
              !poolChangeState.removed.length &&
              previewTarget !== 'mihomo-js' && <p>两个节点池在当前目标格式下的节点相同。</p>}
          </div>
        )}
      </V3Dialog>
      {/* Rotate Token Confirm */}
      <V3Dialog
        open={rotateConfirmOpen}
        onOpenChange={setRotateConfirmOpen}
        title="确认轮换订阅 Token？"
        description="轮换后该终端的旧订阅 URL 将立刻返回 404，需在客户端更新链接。"
        footer={
          <>
            <V3Button size="sm" onClick={() => setRotateConfirmOpen(false)}>
              取消
            </V3Button>
            <V3Button
              size="sm"
              variant="danger"
              disabled={rotateMut.isPending}
              onClick={() => rotateMut.mutate()}
            >
              {rotateMut.isPending ? '轮换中...' : '确认轮换'}
            </V3Button>
          </>
        }
      >
        <p className="text-xs text-slate-600 dark:text-slate-300">
          终端「{activeProfile?.name}」的节点池与分流绑定保持不变。
        </p>
      </V3Dialog>

      {/* Delete Confirm */}
      <V3Dialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
        title="确认删除输出配置？"
        description="删除后该订阅链接将永久失效，不影响节点池与策略方案。"
        footer={
          <>
            <V3Button size="sm" onClick={() => setDeleteConfirmOpen(false)}>
              取消
            </V3Button>
            <V3Button
              size="sm"
              variant="danger"
              disabled={deleteMut.isPending}
              onClick={() => deleteMut.mutate()}
            >
              {deleteMut.isPending ? '删除中...' : '确认删除'}
            </V3Button>
          </>
        }
      >
        <p className="text-xs text-slate-600 dark:text-slate-300">
          将删除输出配置「{activeProfile?.name}」。
        </p>
      </V3Dialog>
    </div>
  );
}
