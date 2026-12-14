import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  X,
  Copy,
  Download,
  Code,
  GitBranch,
  RefreshCw,
  Loader2,
  AlertCircle,
  Eye,
} from 'lucide-react';
import type {
  PreviewTemplateResponse,
  TargetFormat,
  TemplateIRv1,
} from '@subdeck/shared';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import {
  copyToClipboard,
  downloadTextFile,
  formatRelativeTime,
  TARGET_FORMAT_META,
} from '@/lib/format';
import { Badge, Button, Input, Select } from './ui/Primitives';
import { useToast } from './ui/Toast';
import { DiagnosticPanel } from './DiagnosticPanel';
import { TopologyGraphView } from './TopologyGraph';

export type PreviewDrawerState =
  | { open: false }
  | { open: true; mode: 'profile'; profileId: string }
  | { open: true; mode: 'template'; templateId: string; ir?: TemplateIRv1; title?: string };

const TARGETS: TargetFormat[] = [
  'mihomo',
  'mihomo-js',
  'singbox',
  'base64',
  'surge',
  'loon',
  'shadowrocket',
  'quanx',
];

export function PreviewDrawer({
  state,
  onClose,
}: {
  state: PreviewDrawerState;
  onClose: () => void;
}) {
  const toast = useToast();

  const [target, setTarget] = useState<TargetFormat>('mihomo');
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [sourcesInitialized, setSourcesInitialized] = useState(false);
  const [includeAllManualNodes, setIncludeAllManualNodes] = useState(true);
  const [ipv6Override, setIpv6Override] = useState<'' | 'true' | 'false'>('');
  const [thresholdOverride, setThresholdOverride] = useState('');
  const [groupEmojiOverride, setGroupEmojiOverride] = useState<'' | 'true' | 'false'>('');
  const [outputTab, setOutputTab] = useState<'code' | 'topology'>('code');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewResult, setPreviewResult] = useState<PreviewTemplateResponse | null>(null);

  const reqSeqRef = useRef(0);

  const sourcesQuery = useQuery({
    queryKey: queryKeys.sources.all(),
    queryFn: api.listSources,
    enabled: state.open,
  });

  const profilesQuery = useQuery({
    queryKey: queryKeys.profiles.all(),
    queryFn: api.listProfiles,
    enabled: state.open && state.mode === 'profile',
  });

  const templatesQuery = useQuery({
    queryKey: queryKeys.templates.all(),
    queryFn: api.listTemplates,
    enabled: state.open,
  });

  const sources = sourcesQuery.data ?? [];
  const profiles = profilesQuery.data ?? [];
  const templates = templatesQuery.data ?? [];

  const activeProfile = useMemo(() => {
    if (!state.open || state.mode !== 'profile') return null;
    return profiles.find((p) => p.id === state.profileId) ?? null;
  }, [state, profiles]);

  const activeTemplateName = useMemo(() => {
    if (!state.open) return '';
    if (state.mode === 'template') {
      return state.title || templates.find((t) => t.id === state.templateId)?.name || '策略模板';
    }
    if (activeProfile) {
      return (
        activeProfile.templateName ||
        templates.find((t) => t.id === activeProfile.templateId)?.name ||
        activeProfile.templateId
      );
    }
    return '';
  }, [state, templates, activeProfile]);

  const stateMode = state.open ? state.mode : null;
  const stateKey = state.open
    ? state.mode === 'profile'
      ? `profile:${state.profileId}`
      : `template:${state.templateId}`
    : 'closed';

  // Reset per-session controls when opening a different entity
  useEffect(() => {
    if (!state.open) return;
    setPreviewResult(null);
    setErrorMsg(null);
    setOutputTab('code');
    setIpv6Override('');
    setThresholdOverride('');
    setGroupEmojiOverride('');
    setIncludeAllManualNodes(true);
    setSourcesInitialized(false);
    if (state.mode === 'template') {
      setTarget('mihomo');
    }
  }, [stateKey]);

  // Set default target from profile once loaded
  useEffect(() => {
    if (state.open && stateMode === 'profile' && activeProfile) {
      setTarget(activeProfile.defaultTarget === 'auto' ? 'mihomo' : activeProfile.defaultTarget);
    }
  }, [state.open, stateMode, activeProfile?.id]);

  // Initialize enabled sources once loaded in template mode
  useEffect(() => {
    if (state.open && stateMode === 'template' && !sourcesInitialized && sourcesQuery.isSuccess) {
      setSelectedSourceIds(sources.filter((s) => s.enabled).map((s) => s.id));
      setSourcesInitialized(true);
    }
  }, [state.open, stateMode, sourcesInitialized, sourcesQuery.isSuccess, sources]);

  // ESC to close
  useEffect(() => {
    if (!state.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state.open, onClose]);

  const runPreview = useCallback(async () => {
    if (!state.open) return;

    let tplId = '';
    let ir: TemplateIRv1 | undefined;
    let sourceIds: string[] = [];
    let includeManual = true;
    let manualNodeIds: string[] = [];
    const queryOverrides: Record<string, unknown> = {};

    if (state.mode === 'profile') {
      if (!activeProfile) return;
      tplId = activeProfile.templateId;
      sourceIds = activeProfile.sourceIds;
      includeManual = activeProfile.includeAllManualNodes;
      manualNodeIds = activeProfile.manualNodeIds;
      Object.assign(queryOverrides, activeProfile.queryOverrides);
    } else {
      if (!sourcesInitialized) return;
      tplId = state.templateId;
      ir = state.ir;
      sourceIds = selectedSourceIds;
      includeManual = includeAllManualNodes;
      if (ipv6Override !== '') queryOverrides.ipv6 = ipv6Override === 'true';
      if (thresholdOverride !== '') {
        queryOverrides.threshold = Math.max(0, Number(thresholdOverride) || 0);
      }
      if (groupEmojiOverride !== '') queryOverrides.groupEmoji = groupEmojiOverride === 'true';
    }

    const seq = ++reqSeqRef.current;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await api.previewTemplate(tplId, {
        ...(ir ? { ir } : {}),
        sourceIds,
        includeAllManualNodes: includeManual,
        manualNodeIds,
        target,
        queryOverrides,
      });
      if (reqSeqRef.current === seq) {
        setPreviewResult(res);
      }
    } catch (err) {
      if (reqSeqRef.current === seq) {
        setErrorMsg(err instanceof Error ? err.message : '编译预览失败');
      }
    } finally {
      if (reqSeqRef.current === seq) {
        setLoading(false);
      }
    }
  }, [
    state,
    activeProfile,
    sourcesInitialized,
    selectedSourceIds,
    includeAllManualNodes,
    ipv6Override,
    thresholdOverride,
    groupEmojiOverride,
    target,
  ]);

  // Auto-run preview on open and whenever target/sources/overrides change
  useEffect(() => {
    if (!state.open) return;
    if (stateMode === 'profile' && !activeProfile) return;
    if (stateMode === 'template' && !sourcesInitialized) return;
    void runPreview();
  }, [state.open, stateMode, activeProfile, sourcesInitialized, runPreview]);

  if (!state.open) return null;

  const stats = previewResult?.stats;
  const headerTitle =
    state.mode === 'profile'
      ? activeProfile?.name ?? '分发配置预览'
      : activeTemplateName;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/45 backdrop-blur-[2px] dark:bg-slate-950/75"
        onClick={onClose}
      />

      {/* Slide-over panel */}
      <div className="relative z-10 flex h-full w-full max-w-4xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
                <Eye className="h-4 w-4" />
              </div>
              <h2 className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">
                {headerTitle}
              </h2>
              <Badge tone={state.mode === 'profile' ? 'emerald' : 'indigo'}>
                {state.mode === 'profile' ? 'Profile 分发预览' : '模板编译预览'}
              </Badge>
              {state.mode === 'template' && state.ir && (
                <Badge tone="amber">实时草稿</Badge>
              )}
            </div>
            <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
              {state.mode === 'profile' && activeProfile
                ? `关联模板: ${activeTemplateName} | 订阅源 ${activeProfile.sourceIds.length} 个 | 累计拉取 ${activeProfile.accessCount} 次 | 最近访问: ${formatRelativeTime(activeProfile.lastAccessAt)}`
                : '即时验证节点清洗、策略折叠、链式克隆与各客户端编译产物'}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button
              size="xs"
              variant="outline"
              loading={loading}
              onClick={() => void runPreview()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重新编译
            </Button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Target pills + mode-specific controls */}
        <div className="space-y-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/50">
          {/* 7 Target format pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              目标客户端:
            </span>
            {TARGETS.map((fmt) => {
              const active = target === fmt;
              return (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setTarget(fmt)}
                  className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-2xs dark:border-indigo-500 dark:bg-indigo-500'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:text-slate-100'
                  }`}
                >
                  {TARGET_FORMAT_META[fmt].shortLabel}
                </button>
              );
            })}
          </div>

          {/* Template mode: source picker & query overrides */}
          {state.mode === 'template' && (
            <div className="space-y-2.5 pt-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium text-slate-600 dark:text-slate-300">测试订阅源:</span>
                {sources.length === 0 ? (
                  <span className="text-slate-400 dark:text-slate-500">暂无订阅源</span>
                ) : (
                  sources.map((s) => {
                    const checked = selectedSourceIds.includes(s.id);
                    return (
                      <label
                        key={s.id}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors ${
                          checked
                            ? 'border-indigo-200 bg-indigo-50/70 text-indigo-700 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300'
                            : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedSourceIds((prev) =>
                              e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id),
                            )
                          }
                          className="rounded border-slate-300 text-indigo-600 dark:border-slate-600"
                        />
                        <span>{s.name}</span>
                      </label>
                    );
                  })
                )}
                <label className="inline-flex cursor-pointer items-center gap-1.5 border-l border-slate-200 pl-2.5 text-slate-700 dark:border-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={includeAllManualNodes}
                    onChange={(e) => setIncludeAllManualNodes(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 dark:border-slate-600"
                  />
                  <span>包含自建节点</span>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <Select
                  value={ipv6Override}
                  onChange={(e) => setIpv6Override(e.target.value as '' | 'true' | 'false')}
                  className="h-8 text-xs"
                >
                  <option value="">IPv6 覆写: 跟随模板</option>
                  <option value="true">IPv6 覆写: 强制开启</option>
                  <option value="false">IPv6 覆写: 强制关闭</option>
                </Select>
                <Select
                  value={groupEmojiOverride}
                  onChange={(e) => setGroupEmojiOverride(e.target.value as '' | 'true' | 'false')}
                  className="h-8 text-xs"
                >
                  <option value="">组名 Emoji: 跟随模板</option>
                  <option value="true">组名 Emoji: 开启</option>
                  <option value="false">组名 Emoji: 关闭</option>
                </Select>
                <Input
                  type="number"
                  min={0}
                  value={thresholdOverride}
                  onChange={(e) => setThresholdOverride(e.target.value)}
                  placeholder="弱地区折叠阈值 (留空跟随模板)"
                  className="h-8 text-xs"
                />
              </div>
            </div>
          )}

          {/* Profile mode metadata strip */}
          {state.mode === 'profile' && activeProfile && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <Badge tone={activeProfile.enabled ? 'emerald' : 'neutral'}>
                {activeProfile.enabled ? '已启用' : '已停用'}
              </Badge>
              <span>
                默认目标:{' '}
                <strong className="font-mono">
                  {activeProfile.defaultTarget === 'auto'
                    ? '自动 UA 识别'
                    : TARGET_FORMAT_META[activeProfile.defaultTarget].shortLabel}
                </strong>
              </span>
              {activeProfile.queryOverrides.ipv6 !== undefined && (
                <Badge tone="sky">IPv6: {activeProfile.queryOverrides.ipv6 ? '开' : '关'}</Badge>
              )}
              {activeProfile.queryOverrides.threshold !== undefined && (
                <Badge tone="sky">折叠阈值: {activeProfile.queryOverrides.threshold}</Badge>
              )}
              {activeProfile.queryOverrides.groupEmoji !== undefined && (
                <Badge tone="sky">
                  组名 Emoji: {activeProfile.queryOverrides.groupEmoji ? '开' : '关'}
                </Badge>
              )}
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          {loading && !previewResult && (
            <div className="flex h-56 items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600 dark:text-indigo-400" />
              正在编译输出与拓扑图...
            </div>
          )}

          {previewResult && (
            <>
              {/* Stats bar */}
              {stats && (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
                  <StatPill label="输入节点" value={stats.inputNodeCount} />
                  <StatPill label="存活节点" value={stats.survivingNodeCount} tone="emerald" />
                  <StatPill label="去重" value={stats.dedupedCount} />
                  <StatPill label="过滤" value={stats.filteredOutCount} />
                  <StatPill label="策略组" value={stats.emittedGroupCount} tone="indigo" />
                  <StatPill label="链式虚拟" value={stats.chainedVirtualNodeCount} tone="violet" />
                  <StatPill
                    label="规则集 / 规则"
                    value={`${stats.ruleSetCount} / ${stats.customRuleCount}`}
                  />
                </div>
              )}

              {/* Localized Diagnostics */}
              <DiagnosticPanel
                diagnostics={previewResult.diagnostics}
                emptyLabel="本次编译完全干净，无任何告警、降级或报错。"
                compact
              />

              {/* Code vs Topology Output Card */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setOutputTab('code')}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                        outputTab === 'code'
                          ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      <Code className="h-3.5 w-3.5" />
                      配置源码 ({TARGET_FORMAT_META[previewResult.target].shortLabel})
                    </button>
                    <button
                      type="button"
                      onClick={() => setOutputTab('topology')}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                        outputTab === 'topology'
                          ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      <GitBranch className="h-3.5 w-3.5" />
                      策略拓扑图
                    </button>
                    <Badge tone="neutral">{previewResult.contentType}</Badge>
                    {loading && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400">
                        <Loader2 className="h-3 w-3 animate-spin" /> 更新中
                      </span>
                    )}
                  </div>

                  {outputTab === 'code' && (
                    <div className="flex items-center gap-2">
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={async () => {
                          if (await copyToClipboard(previewResult.content)) {
                            toast.success('已复制完整配置内容');
                          }
                        }}
                      >
                        <Copy className="h-3 w-3" /> 复制
                      </Button>
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          const ext = TARGET_FORMAT_META[previewResult.target].ext;
                          downloadTextFile(
                            `subdeck-${previewResult.target}.${ext}`,
                            previewResult.content,
                          );
                        }}
                      >
                        <Download className="h-3 w-3" /> 下载
                      </Button>
                    </div>
                  )}
                </div>

                {outputTab === 'code' ? (
                  <pre className="max-h-[520px] overflow-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
                    {previewResult.content}
                  </pre>
                ) : (
                  <div className="p-4">
                    <TopologyGraphView graph={previewResult.topology} />
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function StatPill({
  label,
  value,
  tone = 'slate',
}: {
  label: string;
  value: number | string;
  tone?: 'slate' | 'emerald' | 'indigo' | 'violet';
}) {
  const color = {
    slate: 'text-slate-900 dark:text-slate-100',
    emerald: 'text-emerald-600 dark:text-emerald-400',
    indigo: 'text-indigo-600 dark:text-indigo-400',
    violet: 'text-violet-600 dark:text-violet-400',
  }[tone];

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
      <p className="text-[11px] text-slate-500 dark:text-slate-400">{label}</p>
      <p className={`mt-0.5 text-base font-bold tabular-nums ${color}`}>{value}</p>
    </div>
  );
}
