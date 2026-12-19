import {
  BUILTIN_CLEANING_PRESETS,
  BUILTIN_POOL_TEMPLATES,
  type BuiltinPoolTemplate,
  type CanonicalRenameStyle,
  DEFAULT_PROBE_PLUGIN_IDS,
  type InPlaceCleaningConfig,
  type ManualNodeDto,
  type NodePoolDto,
  normalizeRenameStyle,
  PROBE_DIMENSIONS,
  PROBE_PLUGIN_CATALOG,
  type ProbeSourceResponse,
  type SourceSummaryDto,
} from '@subdeck/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Eye,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Square,
  Trash2,
} from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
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
import { cn, formatBytes, formatRelativeTime } from '@/lib/format';
import { NodeHealthBadges } from './NodeHealthBadges';

const SOURCE_UA_PRESETS: ReadonlyArray<{ label: string; value: string }> = [
  { label: '全局默认', value: '' },
  { label: 'Clash Verge (推荐)', value: 'clash-verge/v2.2.3' },
  { label: 'Mihomo Party', value: 'mihomo.party/v2.0.5 (clash.meta)' },
  { label: 'Shadowrocket', value: 'Shadowrocket/2100' },
  { label: 'v2rayN (Base64)', value: 'v2rayN/6.60' },
];

function SourceProbeResultBox({
  result,
  error,
}: {
  result?: ProbeSourceResponse | null;
  error?: string | null;
}) {
  if (error) {
    return (
      <div className="space-y-1 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-[11px] text-rose-700 dark:text-rose-300">
        <div className="flex items-center gap-1.5 font-medium">
          <SemanticBadge tone="rose">探测失败</SemanticBadge>
          <span className="truncate font-mono">{error}</span>
        </div>
        <div className="text-[10px] opacity-85">
          可尝试切换 Clash Verge UA 或开启「使用全局上游代理拉取」后再测。
        </div>
      </div>
    );
  }
  if (!result) return null;
  const protoText = result.protocolCounts
    ? Object.entries(result.protocolCounts)
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `${k.toUpperCase()} ×${v}`)
        .join(' · ')
    : '';
  const fmtTone =
    result.format === 'clash-yaml'
      ? 'emerald'
      : result.format === 'base64-uri'
        ? 'amber'
        : 'indigo';
  return (
    <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/80 p-2.5 text-[11px] dark:border-slate-700 dark:bg-slate-900/60">
      <div className="flex flex-wrap items-center gap-1.5">
        <SemanticBadge tone={fmtTone}>{result.format}</SemanticBadge>
        <SemanticBadge tone="neutral">HTTP {result.httpStatus}</SemanticBadge>
        <SemanticBadge tone="indigo">{result.nodeCount} 节点</SemanticBadge>
        {result.effectiveUserAgent && (
          <span className="truncate font-mono text-[10px] text-slate-500">
            UA: {result.effectiveUserAgent}
          </span>
        )}
      </div>
      {protoText && (
        <div className="font-mono text-[10px] text-slate-600 dark:text-slate-300">{protoText}</div>
      )}
      {result.warnings.length > 0 && (
        <ul className="space-y-0.5 text-[10px] text-amber-700 dark:text-amber-300">
          {result.warnings.slice(0, 4).map((w) => (
            <li key={w}>• {w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function formatExpireDays(expireSec: number | null | undefined): string {
  if (!expireSec) return '长期';
  const days = Math.ceil((expireSec * 1000 - Date.now()) / 86_400_000);
  if (days <= 0) return '已过期';
  return `剩 ${days} 天`;
}

const CANONICAL_RENAME_OPTIONS: ReadonlyArray<{
  value: CanonicalRenameStyle;
  label: string;
}> = [
  { value: 'standard', label: '标准精简（普通用户）' },
  { value: 'ai_focused', label: 'AI 能力标注（推荐默认）' },
  { value: 'geek_full', label: '极客全量（协议/线路/全解锁）' },
  { value: 'raw', label: '原样直通（保留原名）' },
];

const POOL_TIP_TEXT =
  '节点池用于终端物理裁剪/隔离；主路由若同时用日常与 AI，建议用主力综合池并由策略组内分流';

function matchesCleaningPreset(cfg: InPlaceCleaningConfig, preset: InPlaceCleaningConfig): boolean {
  return (
    cfg.stripInfoNodes === preset.stripInfoNodes &&
    cfg.stripDeadNodes === preset.stripDeadNodes &&
    cfg.dedupIp === preset.dedupIp &&
    cfg.maxRate === preset.maxRate &&
    normalizeRenameStyle(cfg.renameStyle) === normalizeRenameStyle(preset.renameStyle) &&
    cfg.preserveManualName === preset.preserveManualName
  );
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
  const [statusTab, setStatusTab] = useState<'available' | 'blocked' | 'manual'>('available');
  const [keyword, setKeyword] = useState('');
  const [cleaningOpen, setCleaningOpen] = useState(false);
  const [showOriginalName, setShowOriginalName] = useState(true);

  // Sync URL query params when navigating from another page (?pool=... / ?source=...)
  useEffect(() => {
    const p = urlParams.get('pool');
    const s = urlParams.get('source');
    if (p) {
      setSelectedPoolId(p);
      setSelectedSourceId(null);
    } else if (s) {
      setSelectedSourceId(s);
      setSelectedPoolId(null);
    }
  }, [urlParams]);

  // Import modal
  const [importOpen, setImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<'subscription' | 'manual_uri'>('subscription');
  const [importName, setImportName] = useState('');
  const [importPrefix, setImportPrefix] = useState('');
  const [importUrl, setImportUrl] = useState('');
  const [importUa, setImportUa] = useState('');
  const [importProxy, setImportProxy] = useState(false);
  const [importUris, setImportUris] = useState('');
  const [importProbeResult, setImportProbeResult] = useState<ProbeSourceResponse | null>(null);
  const [importProbeError, setImportProbeError] = useState<string | null>(null);

  // Edit source modal
  const [editingSource, setEditingSource] = useState<SourceSummaryDto | null>(null);
  const [editSrcName, setEditSrcName] = useState('');
  const [editSrcUrl, setEditSrcUrl] = useState('');
  const [editSrcUa, setEditSrcUa] = useState('');
  const [editSrcPrefix, setEditSrcPrefix] = useState('');
  const [editSrcInterval, setEditSrcInterval] = useState(360);
  const [editSrcProxy, setEditSrcProxy] = useState(false);
  const [editProbeResult, setEditProbeResult] = useState<ProbeSourceResponse | null>(null);
  const [editProbeError, setEditProbeError] = useState<string | null>(null);
  const [syncingSourceId, setSyncingSourceId] = useState<string | null>(null);

  // Edit manual node modal
  const [editingManual, setEditingManual] = useState<ManualNodeDto | null>(null);
  const [editManualName, setEditManualName] = useState('');
  const [editManualServer, setEditManualServer] = useState('');
  const [editManualPort, setEditManualPort] = useState(443);
  const [editManualEnabled, setEditManualEnabled] = useState(true);

  // Pool editor modal
  const [poolDialogOpen, setPoolDialogOpen] = useState(false);
  const [editingPool, setEditingPool] = useState<NodePoolDto | null>(null);
  const [poolName, setPoolName] = useState('');
  const [poolDesc, setPoolDesc] = useState('');
  const [poolSourceIds, setPoolSourceIds] = useState<string[]>([]);
  const [poolIncludeManual, setPoolIncludeManual] = useState(true);
  const [poolOnlyQuality, setPoolOnlyQuality] = useState(false);
  const [poolRegions, setPoolRegions] = useState('');
  const [poolExcludeRegions, setPoolExcludeRegions] = useState('');

  // Probe options dialog
  const [probeOptsOpen, setProbeOptsOpen] = useState(false);
  const [selectedPlugins, setSelectedPlugins] = useState<string[]>([...DEFAULT_PROBE_PLUGIN_IDS]);
  const [probeSpeedTest, setProbeSpeedTest] = useState(false);

  const { probing, stopping, progress, runProbe, stop } = useProbeStream();
  const syncLockRef = useRef(false);
  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  useEffect(() => {
    onProbingChange?.(probing);
  }, [probing, onProbingChange]);

  useEffect(() => () => onProbingChange?.(false), [onProbingChange]);

  const sourcesQuery = useQuery({
    queryKey: queryKeys.sources.all(),
    queryFn: api.listSources,
  });

  const manualNodesQuery = useQuery({
    queryKey: queryKeys.manualNodes.all(),
    queryFn: api.listManualNodes,
  });

  const poolsQuery = useQuery({
    queryKey: queryKeys.pools.all(),
    queryFn: api.listPools,
  });

  const cleaningQuery = useQuery({
    queryKey: queryKeys.cleaning.config(),
    queryFn: api.getCleaningConfig,
  });

  const probeSettingsQuery = useQuery({
    queryKey: queryKeys.settings.probe(),
    queryFn: api.getProbeSettings,
  });

  useEffect(() => {
    const saved = probeSettingsQuery.data?.config.enabledPlugins;
    if (saved && saved.length > 0) {
      setSelectedPlugins(saved);
    }
  }, [probeSettingsQuery.data?.config.enabledPlugins]);

  // All-available baseline snapshot used to compute per-pool live counts & missing-health badges
  const allAvailableQuery = useQuery({
    queryKey: queryKeys.pools.inspect({ status: 'available', limit: 1000 }),
    queryFn: () => api.inspectNodes({ status: 'available', limit: 1000 }),
  });

  const isUnfilteredAvailable =
    !selectedPoolId && !selectedSourceId && statusTab === 'available' && !keyword.trim();

  const inspectParams = useMemo(
    () => ({
      ...(selectedPoolId ? { poolId: selectedPoolId } : {}),
      ...(selectedSourceId ? { sourceId: selectedSourceId } : {}),
      status: statusTab === 'blocked' ? ('blocked' as const) : ('available' as const),
      ...(keyword.trim() ? { keyword: keyword.trim() } : {}),
      limit: 500,
    }),
    [selectedPoolId, selectedSourceId, statusTab, keyword],
  );

  const inspectQuery = useQuery({
    queryKey: queryKeys.pools.inspect(inspectParams),
    queryFn: () => api.inspectNodes(inspectParams),
    enabled: statusTab !== 'manual' && !isUnfilteredAvailable,
  });

  const toggleSourceMut = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      api.updateSource(id, { enabled }),
    onSuccess: () => invalidateNodePoolQueries(qc),
    onError: (err) =>
      toast.error('更新订阅源失败', err instanceof Error ? err.message : String(err)),
  });

  const editSourceMut = useMutation({
    mutationFn: async () => {
      if (!editingSource) return;
      return api.updateSource(editingSource.id, {
        name: editSrcName.trim() || editingSource.name,
        ...(editSrcUrl.trim() ? { url: editSrcUrl.trim() } : {}),
        customUserAgent: editSrcUa.trim() || null,
        prefixTag: editSrcPrefix.trim() || null,
        syncIntervalMin: Math.max(5, Number(editSrcInterval) || 360),
        useUpstreamProxy: editSrcProxy,
      });
    },
    onSuccess: () => {
      invalidateNodePoolQueries(qc);
      void qc.invalidateQueries({ queryKey: ['output-live-preview'] });
      setEditingSource(null);
      toast.success('订阅源配置已更新');
    },
    onError: (err) => toast.error('更新失败', err instanceof Error ? err.message : String(err)),
  });

  const [batch, setBatch] = useState<{ done: number; total: number; failed: number } | null>(null);
  const syncSourceMut = useMutation({
    mutationFn: (id: string) => api.syncSource(id),
    onSuccess: (res) => {
      invalidateNodePoolQueries(qc);
      if (res.status === 'fallback') {
        toast.warn(
          '订阅拉取失败，已保留旧快照',
          `继续使用旧快照（${res.nodeCount} 个节点）· ${res.error ?? '请稍后重试'}`,
        );
      } else if (res.status === 'error') {
        toast.error('订阅同步失败', res.error ?? `HTTP ${res.httpStatus ?? '-'}`);
      } else {
        toast.success('订阅同步完成', `${res.nodeCount} 个节点 · HTTP ${res.httpStatus ?? '-'}`);
      }
    },
    onError: (err) => toast.error('同步失败', err instanceof Error ? err.message : String(err)),
    onSettled: (_data, _err, id) => {
      syncLockRef.current = false;
      if (!unmountedRef.current) {
        setSyncingSourceId((cur) => (cur === id ? null : cur));
      }
    },
  });

  const triggerSingleSync = (id: string) => {
    if (syncLockRef.current || batch || syncSourceMut.isPending) return;
    syncLockRef.current = true;
    setSyncingSourceId(id);
    syncSourceMut.mutate(id);
  };

  const probeImportMut = useMutation({
    mutationFn: () =>
      api.probeSource({
        url: importUrl.trim(),
        customUserAgent: importUa.trim() || null,
        useUpstreamProxy: importProxy,
      }),
    onSuccess: (res) => {
      setImportProbeError(null);
      setImportProbeResult(res);
      if (!importName.trim() && res.name) setImportName(res.name);
      toast.success('探测成功', `格式 ${res.format} · ${res.nodeCount} 节点`);
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : String(err);
      setImportProbeResult(null);
      setImportProbeError(msg);
      toast.error('探测失败', msg);
    },
  });

  const probeEditMut = useMutation({
    mutationFn: () => {
      if (!editingSource) throw new Error('未选中订阅源');
      return api.probeExistingSource(editingSource.id, {
        ...(editSrcUrl.trim() ? { url: editSrcUrl.trim() } : {}),
        customUserAgent: editSrcUa.trim() || null,
        useUpstreamProxy: editSrcProxy,
      });
    },
    onSuccess: (res) => {
      setEditProbeError(null);
      setEditProbeResult(res);
      toast.success('探测成功', `格式 ${res.format} · ${res.nodeCount} 节点`);
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : String(err);
      setEditProbeResult(null);
      setEditProbeError(msg);
      toast.error('探测失败', msg);
    },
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

  const updateManualMut = useMutation({
    mutationFn: async () => {
      if (!editingManual) return;
      const detail = await api.getManualNode(editingManual.id);
      if (!detail.config) {
        return api.updateManualNode(editingManual.id, { enabled: editManualEnabled });
      }
      return api.updateManualNode(editingManual.id, {
        enabled: editManualEnabled,
        config: {
          ...detail.config,
          name: editManualName.trim() || detail.name,
          server: editManualServer.trim() || detail.server,
          port: Math.min(65535, Math.max(1, Number(editManualPort) || detail.port)),
        },
      });
    },
    onSuccess: () => {
      invalidateNodePoolQueries(qc);
      setEditingManual(null);
      toast.success('自建节点已更新');
    },
    onError: (err) =>
      toast.error('更新自建节点失败', err instanceof Error ? err.message : String(err)),
  });

  const toggleManualMut = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      api.updateManualNode(id, { enabled }),
    onSuccess: () => invalidateNodePoolQueries(qc),
    onError: (err) => toast.error('更新失败', err instanceof Error ? err.message : String(err)),
  });

  const deleteManualMut = useMutation({
    mutationFn: (id: string) => api.deleteManualNode(id),
    onSuccess: () => {
      invalidateNodePoolQueries(qc);
      toast.success('已删除自建节点');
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
        // Backend `createSource` already performs the initial sync automatically
        await api.createSource({
          name: importName.trim() || undefined,
          kind: 'subscription',
          url: importUrl.trim(),
          customUserAgent: importUa.trim() || null,
          prefixTag: importPrefix.trim() || null,
          enabled: true,
          syncIntervalMin: 360,
          useUpstreamProxy: importProxy,
          sortOrder: 0,
        });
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
      setImportPrefix('');
      setImportUrl('');
      setImportUa('');
      setImportProxy(false);
      setImportUris('');
      setImportProbeResult(null);
      setImportProbeError(null);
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
        excludeRegions: poolExcludeRegions
          .split(/[,\s]+/)
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean),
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
    onSuccess: () => {
      invalidateNodePoolQueries(qc);
      void qc.invalidateQueries({ queryKey: queryKeys.profiles.all() });
      setSelectedPoolId(null);
      setPoolDialogOpen(false);
      toast.success('已删除节点池');
    },
    onError: (err) => toast.error('删除失败', err instanceof Error ? err.message : String(err)),
  });

  const sources = sourcesQuery.data ?? [];
  const manualNodes = manualNodesQuery.data ?? [];
  const pools = poolsQuery.data ?? [];
  const cleaning = cleaningQuery.data?.config;
  const inspected = isUnfilteredAvailable ? allAvailableQuery.data : inspectQuery.data;
  const isInspectLoading = isUnfilteredAvailable
    ? allAvailableQuery.isLoading
    : inspectQuery.isLoading;

  // Compute live available node count & missing-health warning for EVERY pool card
  const poolStatsById = useMemo(() => {
    const items = allAvailableQuery.data?.items ?? [];
    const map = new Map<string, { count: number; missingHealth: number }>();
    for (const pool of pools) {
      const srcAllow = new Set(pool.sourceIds);
      const regAllow = new Set(pool.regions.map((r) => r.toUpperCase()));
      const regEx = new Set(pool.excludeRegions.map((r) => r.toUpperCase()));
      let count = 0;
      let missingHealth = 0;
      for (const n of items) {
        if (n.isManual) {
          if (!pool.includeAllManualNodes && !pool.manualNodeIds.includes(n.id)) continue;
        } else if (srcAllow.size > 0 && !srcAllow.has(n.sourceId)) {
          continue;
        }
        const region = (n.region ?? '').toUpperCase();
        if (regAllow.size > 0 && (!region || !regAllow.has(region))) continue;
        if (regEx.size > 0 && region && regEx.has(region)) continue;
        if (pool.onlyQuality && !n.isManual) {
          if (!n.health?.ispType) {
            missingHealth += 1;
            continue;
          }
          if (n.health.ispType !== 'residential') continue;
        }
        count += 1;
      }
      map.set(pool.id, { count, missingHealth });
    }
    return map;
  }, [pools, allAvailableQuery.data?.items]);

  const filteredManualNodes = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return manualNodes;
    return manualNodes.filter(
      (m) =>
        m.name.toLowerCase().includes(kw) ||
        m.server.toLowerCase().includes(kw) ||
        m.protocol.toLowerCase().includes(kw),
    );
  }, [manualNodes, keyword]);

  const activeCleanSwitches = cleaning
    ? [
        cleaning.stripInfoNodes,
        cleaning.stripDeadNodes,
        cleaning.dedupIp,
        cleaning.preserveManualName,
      ].filter(Boolean).length
    : 0;

  const openEditSource = (src: SourceSummaryDto) => {
    setEditingSource(src);
    setEditSrcName(src.name);
    setEditSrcUrl('');
    setEditSrcUa(src.customUserAgent ?? '');
    setEditSrcPrefix(src.prefixTag ?? '');
    setEditSrcInterval(src.syncIntervalMin);
    setEditSrcProxy(src.useUpstreamProxy);
    setEditProbeResult(null);
    setEditProbeError(null);
  };

  const openEditManual = (mn: ManualNodeDto) => {
    setEditingManual(mn);
    setEditManualName(mn.name);
    setEditManualServer(mn.server);
    setEditManualPort(mn.port);
    setEditManualEnabled(mn.enabled);
  };

  const applyPoolTemplate = (tpl: BuiltinPoolTemplate) => {
    setEditingPool(null);
    setPoolName(tpl.spec.name);
    setPoolDesc(tpl.spec.description);
    setPoolSourceIds([...tpl.spec.sourceIds]);
    setPoolIncludeManual(tpl.spec.includeAllManualNodes);
    setPoolOnlyQuality(tpl.spec.onlyQuality);
    setPoolRegions(tpl.spec.regions.join(', '));
    setPoolExcludeRegions(tpl.spec.excludeRegions.join(', '));
  };

  const openCreatePool = () => {
    setEditingPool(null);
    setPoolName('');
    setPoolDesc('');
    setPoolSourceIds([]);
    setPoolIncludeManual(true);
    setPoolOnlyQuality(false);
    setPoolRegions('');
    setPoolExcludeRegions('');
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
    setPoolExcludeRegions(pool.excludeRegions.join(', '));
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

  const togglePlugin = (id: string) => {
    setSelectedPlugins((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const triggerProbe = (sourceIds?: string[], totalHint?: number) => {
    const plugins = selectedPlugins.length > 0 ? selectedPlugins : [...DEFAULT_PROBE_PLUGIN_IDS];
    void runProbe(
      {
        ...(sourceIds ? { sourceIds } : {}),
        speedTest: probeSpeedTest,
      },
      plugins,
      totalHint ?? inspected?.counts.available ?? 0,
    );
  };

  const reasons: Record<string, string> = {
    info_node: '提示信息',
    dead_node: '失效',
    high_rate: '高倍率',
    region_excluded: '地区排除',
    dedup_endpoint: '重复地址',
    dedup_exit_ip: '重复出口',
  };
  const syncTargets = sources.filter((s) => s.enabled && s.kind === 'subscription');
  const syncAll = async () => {
    if (syncLockRef.current || batch || syncSourceMut.isPending || !syncTargets.length) return;
    syncLockRef.current = true;
    const total = syncTargets.length;
    let done = 0,
      failed = 0;
    setBatch({ total, done, failed });
    try {
      for (const source of syncTargets) {
        if (unmountedRef.current) break;
        setSyncingSourceId(source.id);
        try {
          const result = await api.syncSource(source.id);
          if (result.status === 'fallback' || result.status === 'error') failed++;
        } catch {
          failed++;
        }
        if (!unmountedRef.current) {
          setBatch({ total, done: ++done, failed });
        }
      }
      if (!unmountedRef.current) {
        if (failed) toast.warn('同步结束', `${failed} 个源异常或回退，请查看源状态`);
        else toast.success('全部同步完成', `${total} 个订阅源`);
      }
    } finally {
      syncLockRef.current = false;
      invalidateNodePoolQueries(qc);
      if (!unmountedRef.current) {
        setBatch(null);
        setSyncingSourceId(null);
      }
    }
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
              <>
                {syncTargets.length > 0 && (
                  <V3Button
                    variant="secondary"
                    size="xs"
                    disabled={!!batch || syncSourceMut.isPending}
                    onClick={() => void syncAll()}
                  >
                    全部同步
                  </V3Button>
                )}
                <V3Button variant="primary" size="xs" onClick={() => setImportOpen(true)}>
                  <Plus className="h-3 w-3" />
                  <span>导入</span>
                </V3Button>
              </>
            }
          />
          {batch && (
            <div className="task-strip">
              <span>
                已同步 {batch.done}/{batch.total} · 异常 {batch.failed}
              </span>
              <progress
                aria-label="批量同步"
                aria-valuetext={`已同步 ${batch.done} / ${batch.total}`}
                value={batch.done}
                max={batch.total}
              />
            </div>
          )}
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
                          if (statusTab === 'manual') setStatusTab('available');
                        }}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                      >
                        <span
                          className={cn(
                            'h-1.5 w-1.5 shrink-0 rounded-full',
                            !src.enabled
                              ? 'bg-slate-400'
                              : src.lastStatus === 'error'
                                ? 'bg-rose-500'
                                : src.lastStatus === 'never'
                                  ? 'bg-slate-400'
                                  : isFallback
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500',
                          )}
                        />
                        <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {src.name}
                        </span>
                        {src.prefixTag && (
                          <span
                            title={`节点名中的来源简称：[${src.prefixTag}]（点击「编辑订阅源」修改）`}
                            className="shrink-0 rounded bg-indigo-500/10 px-1 py-0.5 font-mono text-[10px] font-medium text-indigo-600 dark:text-indigo-300"
                          >
                            [{src.prefixTag}]
                          </span>
                        )}
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        {src.kind === 'subscription' && (
                          <V3Button
                            variant="secondary"
                            size="xs"
                            className={
                              isFallback
                                ? 'border-amber-500/40 text-amber-700 dark:text-amber-300'
                                : undefined
                            }
                            disabled={!!batch || syncSourceMut.isPending}
                            onClick={() => triggerSingleSync(src.id)}
                            title="立即同步此订阅源"
                          >
                            <RefreshCw
                              className={cn(
                                'h-3 w-3',
                                syncingSourceId === src.id && 'animate-spin',
                              )}
                            />
                            {syncingSourceId === src.id
                              ? '同步中'
                              : isFallback || src.lastStatus === 'error'
                                ? '重试'
                                : '同步'}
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
                          { label: '编辑订阅源', onSelect: () => openEditSource(src) },
                          {
                            label: '立即同步',
                            disabled: !!batch || syncSourceMut.isPending,
                            onSelect: () => triggerSingleSync(src.id),
                          },
                          {
                            label: '仅测活此源',
                            onSelect: () => triggerProbe([src.id], src.nodeCount),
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

                    <div
                      className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400"
                      title={
                        src.lastSuccessAt ? new Date(src.lastSuccessAt).toLocaleString() : undefined
                      }
                    >
                      {isFallback ? '快照回退 · 上次成功' : '最近成功'} ·{' '}
                      {formatRelativeTime(src.lastSuccessAt)}
                    </div>
                    {syncingSourceId === src.id && (
                      <progress className="sync-pulse" aria-label="正在同步" />
                    )}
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
            <button
              type="button"
              onClick={() => {
                setSelectedPoolId(null);
                setSelectedSourceId(null);
                if (statusTab === 'manual') setStatusTab('available');
              }}
              className={cn(
                'flex cursor-pointer items-center justify-between rounded-lg border px-2.5 py-2 text-left transition-colors',
                !selectedPoolId && !selectedSourceId && statusTab !== 'manual'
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
              <SemanticBadge tone="indigo">
                {allAvailableQuery.data?.counts.available ?? 0}
              </SemanticBadge>
            </button>

            {pools.map((pool) => {
              const active = selectedPoolId === pool.id;
              const stats = poolStatsById.get(pool.id);
              const showMissingHealth =
                pool.onlyQuality &&
                ((stats?.missingHealth ?? 0) > 0 ||
                  (active && (inspected?.poolMissingHealthCount ?? 0) > 0));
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
                        if (statusTab === 'manual') setStatusTab('available');
                      }}
                      className="min-w-0 flex-1 cursor-pointer text-left"
                    >
                      <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {pool.name}
                      </p>
                    </button>
                    <span className="font-mono text-[11px] text-slate-500">
                      {stats?.count ?? 0}
                    </span>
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
                    {pool.excludeRegions.length > 0 && (
                      <SemanticBadge tone="amber">
                        排除 {pool.excludeRegions.join('/')}
                      </SemanticBadge>
                    )}
                    {showMissingHealth && (
                      <SemanticBadge tone="amber">▲ 缺少体检数据</SemanticBadge>
                    )}
                  </div>
                </div>
              );
            })}

            {pools.length === 0 && (
              <p className="px-2 py-1.5 text-[11px] leading-relaxed text-slate-400 dark:text-slate-500">
                暂无自定义虚拟池，点击右上角「新建池」可从推荐模板快速创建。
              </p>
            )}
          </div>
        </PanelCard>
      </div>

      {/* Right Detail Column: Collapsible Cleaning Bar + 4-Column Node Table */}
      <div className="v3-detail-container space-y-3">
        <PanelCard>
          <PanelHead
            title={
              statusTab === 'manual'
                ? '自建节点管理'
                : selectedPoolObj
                  ? `节点池 · ${selectedPoolObj.name}`
                  : selectedSourceId
                    ? `订阅源 · ${sources.find((s) => s.id === selectedSourceId)?.name ?? ''}`
                    : '全部洗后节点'
            }
            count={
              statusTab === 'manual'
                ? manualNodes.length
                : inspected
                  ? `${inspected.counts.available}/${inspected.counts.input}`
                  : '...'
            }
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

                <V3Button
                  variant="ghost"
                  size="xs"
                  title="选择测活插件与测速选项"
                  onClick={() => setProbeOptsOpen(true)}
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  <span>插件 ({selectedPlugins.length})</span>
                </V3Button>

                {probing ? (
                  <V3Button
                    variant="danger"
                    size="xs"
                    disabled={stopping}
                    onClick={() => void stop()}
                  >
                    <Square className="h-3 w-3" />
                    <span>{stopping ? '停止中…' : '停止'}</span>
                  </V3Button>
                ) : (
                  <V3Button
                    variant="primary"
                    size="xs"
                    onClick={() =>
                      triggerProbe(
                        selectedSourceId ? [selectedSourceId] : undefined,
                        inspected?.counts.available ?? 0,
                      )
                    }
                  >
                    <Activity className="h-3 w-3" />
                    <span>{selectedSourceId ? '测活此源' : '全量测活'}</span>
                  </V3Button>
                )}
              </div>
            }
          />

          {probing && progress && (
            <div className="task-strip">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SemanticBadge tone="indigo">
                  {progress.phase === 1 ? '01 · 连接测活' : '02 · 深度检测'}
                </SemanticBadge>
                <span className="font-mono tabular-nums">
                  {progress.completed} / {progress.total} ·{' '}
                  {progress.total
                    ? `${Math.min(100, Math.floor((progress.completed * 100) / progress.total))}%`
                    : '准备中'}
                </span>
              </div>
              <progress
                aria-label={progress.phase === 1 ? '连接测活' : '深度检测'}
                max={progress.total || 1}
                value={progress.total ? progress.completed : undefined}
              />
              <div className="flex gap-3">
                <span className="shrink-0">
                  存活 {progress.alive}
                  {progress.phase === 1 && progress.completed > 0
                    ? ` · ${Math.round((progress.alive * 100) / progress.completed)}%`
                    : ''}
                </span>
                <span className="truncate">{progress.current}</span>
              </div>
            </div>
          )}
          {inspected && statusTab !== 'manual' && !selectedSourceId && !keyword.trim() && (
            <div className="flex flex-wrap items-center gap-2 px-3 pt-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span>清洗前 {inspected.counts.input}</span>
              <SemanticBadge tone="neutral">过滤 {inspected.counts.filteredOut}</SemanticBadge>
              <SemanticBadge tone="neutral">去重 {inspected.counts.deduped}</SemanticBadge>
              {selectedPoolId &&
                (() => {
                  const cleanedCount = Math.max(
                    0,
                    inspected.counts.input -
                      inspected.counts.filteredOut -
                      inspected.counts.deduped,
                  );
                  const poolFiltered = Math.max(0, cleanedCount - inspected.counts.available);
                  return <SemanticBadge tone="neutral">池筛除 {poolFiltered}</SemanticBadge>;
                })()}
              <SemanticBadge tone="emerald">
                {selectedPoolId ? '池内' : '清洗后'} {inspected.counts.available}
              </SemanticBadge>
              {inspected.counts.blocked > 0 && (
                <details className="w-full">
                  <summary className="cursor-pointer">
                    拦截原因 · {inspected.counts.blocked}
                  </summary>
                  <div className="flex flex-wrap gap-1 py-1">
                    {Object.entries(inspected.counts.blockReasons ?? {}).map(([key, count]) => (
                      <SemanticBadge key={key} tone="amber">
                        {reasons[key] ?? key} {count}
                      </SemanticBadge>
                    ))}
                  </div>
                </details>
              )}
            </div>
          )}
          {/* Toolbar: [可用 | 已拦截 | 自建] + Search */}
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
                可用 ({inspected?.counts.available ?? allAvailableQuery.data?.counts.available ?? 0}
                )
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
                已拦截 ({inspected?.counts.blocked ?? allAvailableQuery.data?.counts.blocked ?? 0})
              </button>
              <button
                type="button"
                onClick={() => setStatusTab('manual')}
                className={cn(
                  'cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                  statusTab === 'manual'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400',
                )}
              >
                自建 ({manualNodes.length})
              </button>
            </div>

            <div className="flex flex-1 items-center justify-end gap-1.5">
              {statusTab !== 'manual' && (
                <button
                  type="button"
                  onClick={() => setShowOriginalName((v) => !v)}
                  title="切换节点名称列是否显示重命名前原名对比"
                  className={cn(
                    'inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors',
                    showOriginalName
                      ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                      : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400',
                  )}
                >
                  <Eye className="h-3 w-3" />
                  <span>原名对比</span>
                </button>
              )}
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
          </div>

          {/* Collapsible In-Place Cleaning Strip (default collapsed) */}
          {cleaningOpen && cleaning && (
            <div className="space-y-2.5 border-b border-slate-200 bg-slate-50/80 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
              {/* Persona Presets Row */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  场景预设：
                </span>
                {BUILTIN_CLEANING_PRESETS.map((preset) => {
                  const active = matchesCleaningPreset(cleaning, preset.config);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={patchCleaningMut.isPending}
                      title={preset.description}
                      onClick={() => patchCleaningMut.mutate(preset.config)}
                      className={cn(
                        'inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-50',
                        active
                          ? 'border-indigo-500 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-600',
                      )}
                    >
                      <span>{preset.label}</span>
                      <span
                        className={cn(
                          'rounded px-1 text-[10px]',
                          active
                            ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-200'
                            : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
                        )}
                      >
                        {preset.audience}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Granular Controls Row */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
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
                  label="跨源同 IP 去重"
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
                    <option value="1.5">≤ 1.5x</option>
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
                    value={normalizeRenameStyle(cleaning.renameStyle)}
                    onChange={(e) =>
                      patchCleaningMut.mutate({
                        renameStyle: e.target.value as InPlaceCleaningConfig['renameStyle'],
                      })
                    }
                  >
                    {CANONICAL_RENAME_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Live Rename Preview Strip */}
              {inspected && inspected.items.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-slate-200/80 bg-white/80 px-2.5 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900/70">
                  <span className="shrink-0 font-medium text-slate-500 dark:text-slate-400">
                    重命名预览：
                  </span>
                  {(inspected.items.filter((i) => i.originalName && i.originalName !== i.name)
                    .length > 0
                    ? inspected.items.filter((i) => i.originalName && i.originalName !== i.name)
                    : inspected.items
                  )
                    .slice(0, 2)
                    .map((sample) => (
                      <span
                        key={sample.id}
                        className="inline-flex min-w-0 max-w-full items-center gap-1 font-mono text-[11px]"
                        title={`${sample.originalName} → ${sample.name}`}
                      >
                        <span className="max-w-[180px] truncate text-slate-400 dark:text-slate-500">
                          {sample.originalName}
                        </span>
                        <span className="text-slate-400">→</span>
                        <span className="max-w-[220px] truncate font-medium text-slate-800 dark:text-slate-200">
                          {sample.name}
                        </span>
                      </span>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* Diagnostics warning banner */}
          {statusTab !== 'manual' && inspected && inspected.diagnostics.length > 0 && (
            <div className="space-y-1 border-b border-amber-500/25 bg-amber-500/8 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              {inspected.diagnostics.map((d) => (
                <p key={`${d.code}-${d.message}`}>
                  ▲ {d.message}
                  {d.hint ? `（${d.hint}）` : ''}
                </p>
              ))}
            </div>
          )}

          {/* Manual Nodes Management Table */}
          {statusTab === 'manual' ? (
            <section className="v3-table-wrap max-h-[68vh]" aria-label="自建节点管理表">
              <table className="v3-table">
                <thead>
                  <tr>
                    <th>自建节点名称</th>
                    <th>协议与地址</th>
                    <th>启停</th>
                    <th className="text-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredManualNodes.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-xs text-slate-400">
                        暂无自建节点，可点击左侧「导入 → 自建节点 URI」批量添加。
                      </td>
                    </tr>
                  ) : (
                    filteredManualNodes.map((mn) => (
                      <tr key={mn.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td data-label="自建节点名称" className="font-medium">
                          {mn.name}
                        </td>
                        <td data-label="协议与地址">
                          <div className="flex items-center gap-1.5">
                            <SemanticBadge tone="neutral">
                              {mn.protocol.toUpperCase()}
                            </SemanticBadge>
                            <code className="font-mono text-[11px] text-slate-500">
                              {mn.server}:{mn.port}
                            </code>
                          </div>
                        </td>
                        <td data-label="启停">
                          <V3Switch
                            checked={mn.enabled}
                            ariaLabel={`启停自建节点 ${mn.name}`}
                            onCheckedChange={(enabled) =>
                              toggleManualMut.mutate({ id: mn.id, enabled })
                            }
                          />
                        </td>
                        <td data-label="操作" className="text-right">
                          <div className="inline-flex items-center gap-1">
                            <V3Button variant="ghost" size="xs" onClick={() => openEditManual(mn)}>
                              <Pencil className="h-3 w-3" />
                              <span>编辑</span>
                            </V3Button>
                            <V3Button
                              variant="danger"
                              size="xs"
                              onClick={() => deleteManualMut.mutate(mn.id)}
                            >
                              <Trash2 className="h-3 w-3" />
                            </V3Button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </section>
          ) : (
            /* 4-Column High-Signal Node Table */
            <section className="v3-table-wrap max-h-[68vh]" aria-label="清洗后节点明细表">
              <table className="v3-table">
                <thead>
                  <tr>
                    <th>节点名称</th>
                    <th>来源与协议</th>
                    <th>{statusTab === 'blocked' ? '拦截原因' : 'IP 属性与解锁'}</th>
                    <th className="text-right">延迟状态</th>
                  </tr>
                </thead>
                <tbody>
                  {isInspectLoading ? (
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
                      const hasDiffOriginal =
                        Boolean(node.originalName) && node.originalName !== node.name;
                      return (
                        <tr
                          key={`${node.status}-${node.id}`}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                        >
                          <td data-label="节点名称">
                            <div className="min-w-0">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span
                                  className="truncate font-medium text-slate-900 dark:text-slate-100"
                                  title={node.name}
                                >
                                  {node.name}
                                </span>
                                {node.multiplier !== undefined && node.multiplier > 1 && (
                                  <SemanticBadge tone="amber">{node.multiplier}x</SemanticBadge>
                                )}
                                {node.multiplier !== undefined && node.multiplier < 1 && (
                                  <SemanticBadge tone="sky">{node.multiplier}x</SemanticBadge>
                                )}
                              </div>
                              {showOriginalName && hasDiffOriginal && (
                                <p
                                  className="mt-0.5 truncate font-mono text-[11px] text-slate-400 dark:text-slate-500"
                                  title={node.originalName}
                                >
                                  原名：{node.originalName}
                                </p>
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
                                {reasons[node.blockReason?.split(':')[0] ?? ''] ??
                                  node.blockReason ??
                                  '已过滤'}
                              </SemanticBadge>
                            ) : (
                              <NodeHealthBadges node={node} />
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
          )}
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
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="imp-src-name" className="block text-[11px] text-slate-500">
                    订阅源名称（留空自动探测）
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
                  <label htmlFor="imp-src-prefix" className="block text-[11px] text-slate-500">
                    节点展示简称（可选）
                  </label>
                  <input
                    id="imp-src-prefix"
                    className="v3-input w-full"
                    value={importPrefix}
                    onChange={(e) => setImportPrefix(e.target.value)}
                    placeholder="留空用订阅源名，如：主力"
                  />
                </div>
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
                  onChange={(e) => {
                    setImportUrl(e.target.value);
                    setImportProbeResult(null);
                  }}
                  placeholder="https://example.com/api/v1/client/subscribe?token=..."
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="imp-src-ua" className="block text-[11px] text-slate-500">
                  拉取 User-Agent（留空跟随全局；推荐优先测 Clash Verge 获取完整 YAML）
                </label>
                <input
                  id="imp-src-ua"
                  className="v3-input w-full font-mono"
                  value={importUa}
                  onChange={(e) => {
                    setImportUa(e.target.value);
                    setImportProbeResult(null);
                  }}
                  placeholder="留空跟随全局默认"
                />
                <div className="flex flex-wrap gap-1">
                  {SOURCE_UA_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setImportUa(preset.value);
                        setImportProbeResult(null);
                      }}
                      className={cn(
                        'cursor-pointer rounded border px-1.5 py-0.5 text-[10px] transition-colors',
                        importUa === preset.value
                          ? 'border-indigo-500/50 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                          : 'border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:text-slate-300',
                      )}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <V3Switch
                  checked={importProxy}
                  label="使用全局上游代理拉取"
                  onCheckedChange={(v) => {
                    setImportProxy(v);
                    setImportProbeResult(null);
                  }}
                />
                <V3Button
                  variant="secondary"
                  size="xs"
                  disabled={!importUrl.trim() || probeImportMut.isPending}
                  onClick={() => probeImportMut.mutate()}
                >
                  <RefreshCw
                    className={cn('h-3 w-3', probeImportMut.isPending && 'animate-spin')}
                  />
                  {probeImportMut.isPending ? '测试中...' : '测试拉取'}
                </V3Button>
              </div>
              {(importProbeResult || importProbeError) && (
                <SourceProbeResultBox result={importProbeResult} error={importProbeError} />
              )}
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

      {/* Edit Existing Subscription Source Dialog */}
      <V3Dialog
        open={Boolean(editingSource)}
        onOpenChange={(open) => {
          if (!open) setEditingSource(null);
        }}
        title="编辑订阅源"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            editSourceMut.mutate();
          }}
          className="space-y-3"
        >
          <div className="space-y-1">
            <label htmlFor="edit-src-name" className="block text-[11px] text-slate-500">
              订阅源名称
            </label>
            <input
              id="edit-src-name"
              required
              className="v3-input w-full"
              value={editSrcName}
              onChange={(e) => setEditSrcName(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="edit-src-url" className="block text-[11px] text-slate-500">
              替换订阅链接（留空保留原加密链接）
            </label>
            <input
              id="edit-src-url"
              type="url"
              className="v3-input w-full font-mono"
              value={editSrcUrl}
              onChange={(e) => setEditSrcUrl(e.target.value)}
              placeholder="留空则保持不变"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label htmlFor="edit-src-prefix" className="block text-[11px] text-slate-500">
                节点展示简称（可选）
              </label>
              <input
                id="edit-src-prefix"
                className="v3-input w-full"
                value={editSrcPrefix}
                onChange={(e) => setEditSrcPrefix(e.target.value)}
                placeholder="留空则使用上方订阅源名称"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="edit-src-interval" className="block text-[11px] text-slate-500">
                自动同步间隔（分钟）
              </label>
              <input
                id="edit-src-interval"
                type="number"
                min={5}
                max={43200}
                className="v3-input w-full font-mono"
                value={editSrcInterval}
                onChange={(e) => setEditSrcInterval(Number(e.target.value))}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-md border border-slate-200/80 bg-slate-50/80 px-2.5 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900/60">
            <span className="text-slate-500 dark:text-slate-400">
              节点名来源标预览（保存后即时生效）
            </span>
            <code className="font-mono text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
              🇺🇸 美国 01 [{editSrcPrefix.trim() || editSrcName.trim() || '来源'}] | AI全
            </code>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="edit-src-ua" className="block text-[11px] text-slate-500">
              自定义 User-Agent（留空跟随全局；部分机场仅对 Clash UA 下发完整 YAML）
            </label>
            <input
              id="edit-src-ua"
              className="v3-input w-full font-mono"
              value={editSrcUa}
              onChange={(e) => {
                setEditSrcUa(e.target.value);
                setEditProbeResult(null);
              }}
              placeholder="留空跟随全局默认"
            />
            <div className="flex flex-wrap gap-1">
              {SOURCE_UA_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setEditSrcUa(preset.value);
                    setEditProbeResult(null);
                  }}
                  className={cn(
                    'cursor-pointer rounded border px-1.5 py-0.5 text-[10px] transition-colors',
                    editSrcUa === preset.value
                      ? 'border-indigo-500/50 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                      : 'border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:text-slate-300',
                  )}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <V3Switch
            checked={editSrcProxy}
            label="拉取此源时使用全局上游代理"
            onCheckedChange={(v) => {
              setEditSrcProxy(v);
              setEditProbeResult(null);
            }}
          />
          {(editProbeResult || editProbeError) && (
            <SourceProbeResultBox result={editProbeResult} error={editProbeError} />
          )}
          <div className="flex items-center justify-between gap-2 pt-2">
            <V3Button
              variant="secondary"
              disabled={probeEditMut.isPending}
              onClick={() => probeEditMut.mutate()}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', probeEditMut.isPending && 'animate-spin')} />
              {probeEditMut.isPending ? '测试中...' : '测试拉取'}
            </V3Button>
            <div className="flex gap-2">
              <V3Button variant="secondary" onClick={() => setEditingSource(null)}>
                取消
              </V3Button>
              <V3Button type="submit" variant="primary" disabled={editSourceMut.isPending}>
                {editSourceMut.isPending ? '保存中...' : '保存修改'}
              </V3Button>
            </div>
          </div>
        </form>
      </V3Dialog>

      {/* Edit Manual Node Dialog */}
      <V3Dialog
        open={Boolean(editingManual)}
        onOpenChange={(open) => {
          if (!open) setEditingManual(null);
        }}
        title="编辑自建节点"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateManualMut.mutate();
          }}
          className="space-y-3"
        >
          <div className="space-y-1">
            <label htmlFor="edit-mn-name" className="block text-[11px] text-slate-500">
              节点名称
            </label>
            <input
              id="edit-mn-name"
              required
              className="v3-input w-full"
              value={editManualName}
              onChange={(e) => setEditManualName(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2 space-y-1">
              <label htmlFor="edit-mn-srv" className="block text-[11px] text-slate-500">
                服务器地址
              </label>
              <input
                id="edit-mn-srv"
                required
                className="v3-input w-full font-mono"
                value={editManualServer}
                onChange={(e) => setEditManualServer(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="edit-mn-port" className="block text-[11px] text-slate-500">
                端口
              </label>
              <input
                id="edit-mn-port"
                type="number"
                min={1}
                max={65535}
                required
                className="v3-input w-full font-mono"
                value={editManualPort}
                onChange={(e) => setEditManualPort(Number(e.target.value))}
              />
            </div>
          </div>
          <V3Switch
            checked={editManualEnabled}
            label="启用此自建节点"
            onCheckedChange={setEditManualEnabled}
          />
          <div className="flex justify-end gap-2 pt-2">
            <V3Button variant="secondary" onClick={() => setEditingManual(null)}>
              取消
            </V3Button>
            <V3Button type="submit" variant="primary" disabled={updateManualMut.isPending}>
              {updateManualMut.isPending ? '保存中...' : '保存修改'}
            </V3Button>
          </div>
        </form>
      </V3Dialog>

      {/* Probe Plugin Options Dialog */}
      <V3Dialog
        open={probeOptsOpen}
        onOpenChange={setProbeOptsOpen}
        title="测活插件与测速选项"
        description="选择手动触发测活时启用的解锁与诊断插件集。"
      >
        <div className="space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <V3Switch
              checked={probeSpeedTest}
              label="附带带宽测速（仅手动生效，定时巡检始终关闭）"
              onCheckedChange={setProbeSpeedTest}
            />
            <V3Button
              size="xs"
              variant="ghost"
              onClick={() => setSelectedPlugins([...DEFAULT_PROBE_PLUGIN_IDS])}
            >
              恢复默认
            </V3Button>
          </div>
          <div className="max-h-[300px] space-y-2 overflow-y-auto pr-1">
            {PROBE_DIMENSIONS.map((dim) => {
              const items = PROBE_PLUGIN_CATALOG.filter((p) => p.category === dim.id);
              if (items.length === 0) return null;
              return (
                <div key={dim.id} className="space-y-1">
                  <p className="text-[11px] font-semibold text-slate-500">{dim.label}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {items.map((p) => {
                      const active = selectedPlugins.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => togglePlugin(p.id)}
                          className={cn(
                            'cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors',
                            active
                              ? 'border-indigo-500 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300',
                          )}
                        >
                          {p.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <V3Button variant="secondary" onClick={() => setProbeOptsOpen(false)}>
              完成
            </V3Button>
          </div>
        </div>
      </V3Dialog>

      {/* Virtual Node Pool Editor Dialog */}
      <V3Dialog
        open={poolDialogOpen}
        onOpenChange={setPoolDialogOpen}
        title={editingPool ? '编辑虚拟节点池' : '新建虚拟节点池'}
      >
        <form onSubmit={handlePoolSubmit} className="space-y-3">
          {!editingPool && (
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  推荐节点池模板（点击一键预填，可再微调）
                </p>
                {poolName && (
                  <button
                    type="button"
                    onClick={openCreatePool}
                    className="cursor-pointer text-[10px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    清空重填
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {BUILTIN_POOL_TEMPLATES.map((tpl) => {
                  const selected = poolName === tpl.spec.name;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      title={`${tpl.description}\n适用：${tpl.recommendedFor}`}
                      onClick={() => applyPoolTemplate(tpl)}
                      className={cn(
                        'flex cursor-pointer flex-col items-start gap-0.5 rounded-md border px-2.5 py-1.5 text-left transition-colors',
                        selected
                          ? 'border-indigo-500 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-400 hover:bg-indigo-50/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-500/60',
                      )}
                    >
                      <div className="flex w-full items-center justify-between gap-1.5">
                        <span className="text-[11px] font-semibold">{tpl.name}</span>
                        <span className="shrink-0 rounded bg-indigo-500/10 px-1 py-0.5 text-[10px] font-medium text-indigo-600 dark:text-indigo-300">
                          {tpl.badge}
                        </span>
                      </div>
                      <span className="line-clamp-1 text-[10px] text-slate-500 dark:text-slate-400">
                        {tpl.recommendedFor}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                {POOL_TIP_TEXT}
              </p>
            </div>
          )}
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

          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="pool-regions" className="block text-[11px] text-slate-500">
                地区白名单（ISO2 逗号分隔，留空不限）
              </label>
              <input
                id="pool-regions"
                className="v3-input w-full font-mono"
                value={poolRegions}
                onChange={(e) => setPoolRegions(e.target.value)}
                placeholder="HK, JP, SG, US"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="pool-exclude-regions" className="block text-[11px] text-slate-500">
                排除地区（ISO2 逗号分隔，可选）
              </label>
              <input
                id="pool-exclude-regions"
                className="v3-input w-full font-mono"
                value={poolExcludeRegions}
                onChange={(e) => setPoolExcludeRegions(e.target.value)}
                placeholder="HK, MO, CN, RU"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            {editingPool ? (
              <V3Button
                variant="danger"
                size="sm"
                onClick={() => {
                  deletePoolMut.mutate(editingPool.id);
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
