import type { PreviewTemplateResponse, TargetFormat, TemplateIRv1 } from '@subdeck/shared';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { DiagnosticPanel } from '../DiagnosticPanel';
import { useToast } from '../ui/Toast';
import { PreviewCodePane, PreviewDrawerHeader, PreviewStatsBar } from './PreviewCodePane';
import { PreviewControlsBar, PreviewDiffToolbar } from './PreviewDiffToolbar';

export type PreviewDrawerState =
  | { open: false }
  | { open: true; mode: 'profile'; profileId: string }
  | { open: true; mode: 'template'; templateId: string; ir?: TemplateIRv1; title?: string };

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
    state.mode === 'profile' ? (activeProfile?.name ?? '分发配置预览') : activeTemplateName;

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
        <PreviewDrawerHeader
          mode={state.mode}
          headerTitle={headerTitle}
          activeProfile={activeProfile}
          activeTemplateName={activeTemplateName}
          ir={state.mode === 'template' ? state.ir : undefined}
          loading={loading}
          onRerun={() => void runPreview()}
          onClose={onClose}
        />

        {/* Target pills + mode-specific controls */}
        <PreviewControlsBar
          state={state}
          target={target}
          setTarget={setTarget}
          sources={sources}
          selectedSourceIds={selectedSourceIds}
          setSelectedSourceIds={setSelectedSourceIds}
          includeAllManualNodes={includeAllManualNodes}
          setIncludeAllManualNodes={setIncludeAllManualNodes}
          ipv6Override={ipv6Override}
          setIpv6Override={setIpv6Override}
          thresholdOverride={thresholdOverride}
          setThresholdOverride={setThresholdOverride}
          groupEmojiOverride={groupEmojiOverride}
          setGroupEmojiOverride={setGroupEmojiOverride}
          activeProfile={activeProfile}
        />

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
              {stats && <PreviewStatsBar stats={stats} />}

              {/* Localized Diagnostics */}
              <DiagnosticPanel
                diagnostics={previewResult.diagnostics}
                emptyLabel="本次编译完全干净，无任何告警、降级或报错。"
                compact
              />

              {/* Code vs Topology Output Card */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <PreviewDiffToolbar
                  outputTab={outputTab}
                  setOutputTab={setOutputTab}
                  previewResult={previewResult}
                  loading={loading}
                />

                <PreviewCodePane outputTab={outputTab} previewResult={previewResult} />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default PreviewDrawer;
