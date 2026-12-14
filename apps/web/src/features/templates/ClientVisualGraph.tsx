import type {
  ClientViewGroup,
  ClientViewSnapshot,
  Diagnostic,
  TargetRef,
  TemplateIRv1,
} from '@subdeck/shared';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  EyeOff,
  GitBranch,
  Globe,
  Layers,
  Link2,
  Loader2,
  Network,
  Plus,
  RefreshCcw,
  Server,
  Shield,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { TopologyGraphView } from '@/components/TopologyGraph';
import { Badge, Select } from '@/components/ui/Primitives';
import { buildLocalTopologyGraph } from '@/lib/ir-utils';

const TYPE_STYLE: Record<
  string,
  { border: string; bg: string; badgeTone: 'indigo' | 'emerald' | 'amber' | 'sky'; label: string }
> = {
  select: {
    border: 'border-l-indigo-500',
    bg: 'bg-indigo-50/35 dark:bg-indigo-950/20',
    badgeTone: 'indigo',
    label: '手动选择',
  },
  selector: {
    border: 'border-l-indigo-500',
    bg: 'bg-indigo-50/35 dark:bg-indigo-950/20',
    badgeTone: 'indigo',
    label: 'selector 手动',
  },
  'url-test': {
    border: 'border-l-emerald-500',
    bg: 'bg-emerald-50/35 dark:bg-emerald-950/20',
    badgeTone: 'emerald',
    label: '自动测速',
  },
  urltest: {
    border: 'border-l-emerald-500',
    bg: 'bg-emerald-50/35 dark:bg-emerald-950/20',
    badgeTone: 'emerald',
    label: 'urltest 测速',
  },
  fallback: {
    border: 'border-l-amber-500',
    bg: 'bg-amber-50/35 dark:bg-amber-950/20',
    badgeTone: 'amber',
    label: '故障转移',
  },
  'load-balance': {
    border: 'border-l-sky-500',
    bg: 'bg-sky-50/35 dark:bg-sky-950/20',
    badgeTone: 'sky',
    label: '负载均衡',
  },
};

function renderTypeIcon(type: string, editorKind: ClientViewGroup['editorKind']) {
  if (editorKind === 'relay-entry' || editorKind === 'relay-exit') {
    return <Link2 className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />;
  }
  switch (type) {
    case 'select':
    case 'selector':
      return <Globe className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />;
    case 'url-test':
    case 'urltest':
      return <Zap className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />;
    case 'fallback':
      return <RefreshCcw className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />;
    case 'load-balance':
      return <Network className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />;
    default:
      return <Layers className="h-3.5 w-3.5 text-slate-500" />;
  }
}

function ClientGroupIcon({
  icon,
  type,
  editorKind,
}: {
  icon?: string;
  type: string;
  editorKind: ClientViewGroup['editorKind'];
}) {
  const [hasError, setHasError] = useState(false);

  if (icon && !hasError) {
    return (
      <img
        src={icon}
        alt=""
        className="h-4 w-4 shrink-0 rounded object-contain"
        loading="lazy"
        onError={() => setHasError(true)}
      />
    );
  }

  return renderTypeIcon(type, editorKind);
}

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
  /** Format: `group:${id}` or `relay:${id}` */
  selectedEditorKey: string | null;
  highlightedGroupId: string | null;
  onSelectEditorItem: (kind: 'group' | 'relay', id: string) => void;
  onReorderNormalGroups: (fromGroupId: string, toGroupId: string) => void;
  onOpenRuleCatalogForTarget: (target: TargetRef) => void;
}) {
  const [targetClient, setTargetClient] = useState<'mihomo' | 'singbox'>('mihomo');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'cards' | 'topology'>('cards');
  const [expandedCards, setExpandedCards] = useState<Set<string>>(() => new Set());
  const [showPruned, setShowPruned] = useState(false);
  const [draggingGroupId, setDraggingGroupId] = useState<string | null>(null);
  const [dragOverGroupId, setDragOverGroupId] = useState<string | null>(null);

  // Debounce live preview compilation so typing doesn't spam API
  const [debouncedIr, setDebouncedIr] = useState<TemplateIRv1>(ir);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedIr(ir), 260);
    return () => window.clearTimeout(timer);
  }, [ir]);

  const sourcesQuery = useQuery({
    queryKey: queryKeys.sources.all(),
    queryFn: api.listSources,
  });
  const enabledSources = useMemo(
    () => (sourcesQuery.data ?? []).filter((s) => s.enabled),
    [sourcesQuery.data],
  );

  const previewQuery = useQuery({
    queryKey: queryKeys.templates.clientView(templateId, targetClient, sourceFilter, debouncedIr),
    queryFn: () =>
      api.previewTemplate(templateId!, {
        ir: debouncedIr,
        target: targetClient,
        sourceIds: sourceFilter === 'all' ? [] : [sourceFilter],
        includeAllManualNodes: true,
        manualNodeIds: [],
        queryOverrides: {},
      }),
    enabled: Boolean(templateId),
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

  const toggleExpandCard = (id: string) => {
    setExpandedCards((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAll = () => {
    if (!clientView) return;
    setExpandedCards(new Set(clientView.groups.map((g) => g.id)));
  };

  const collapseAll = () => {
    setExpandedCards(new Set());
  };

  const allExpanded = Boolean(
    clientView && clientView.groups.length > 0 && expandedCards.size >= clientView.groups.length,
  );

  return (
    <div className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
      {/* Sticky Header Bar */}
      <div className="space-y-2.5 border-b border-slate-100 p-3.5 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Layers className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                客户端实际策略视图
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                代理软件最终加载到的真实策略组、默认出口与节点命中
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {previewQuery.isFetching && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
            )}
            {clientView && (
              <>
                <Badge tone="indigo">{clientView.groups.length} 个策略组</Badge>
                <Badge tone="emerald">{clientView.survivingNodeCount} 节点</Badge>
              </>
            )}
          </div>
        </div>

        {/* Client, Source & View Toggle Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
              {(['mihomo', 'singbox'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setTargetClient(fmt)}
                  className={`cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    targetClient === fmt
                      ? 'bg-white text-indigo-600 shadow-2xs dark:bg-slate-900 dark:text-indigo-400'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {fmt === 'mihomo' ? 'Clash / Mihomo' : 'Sing-box 1.12+'}
                </button>
              ))}
            </div>

            <Select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="h-7 w-40 text-[11px]"
            >
              <option value="all">全部启用订阅源</option>
              {enabledSources.map((src) => (
                <option key={src.id} value={src.id}>
                  {src.name} ({src.nodeCount})
                </option>
              ))}
            </Select>
          </div>

          <div className="flex items-center gap-1.5">
            {viewMode === 'cards' && clientView && clientView.groups.length > 0 && (
              <button
                type="button"
                onClick={allExpanded ? collapseAll : expandAll}
                className="cursor-pointer rounded-lg border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {allExpanded ? '全部收起' : '全部展开'}
              </button>
            )}
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                  viewMode === 'cards'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                策略卡片
              </button>
              <button
                type="button"
                onClick={() => setViewMode('topology')}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                  viewMode === 'topology'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                <GitBranch className="h-3 w-3" /> DAG 拓扑
              </button>
            </div>
          </div>
        </div>

        {cycleDiagnostics.length > 0 && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            {cycleDiagnostics[0]!.message}
          </div>
        )}
      </div>

      {/* Body */}
      {viewMode === 'topology' ? (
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
            <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
              当前订阅源筛选下没有生成任何有效策略组（请检查左侧规则或切换到有节点的订阅源）
            </div>
          ) : (
            clientView.groups.map((group) => {
              const style =
                TYPE_STYLE[group.compiledType] ?? TYPE_STYLE[group.type] ?? TYPE_STYLE.select!;
              const isExpanded = expandedCards.has(group.id);
              const editorKey = `${group.editorKind === 'group' ? 'group' : 'relay'}:${group.editorId}`;
              const isSelected = selectedEditorKey === editorKey;
              const isHighlighted = highlightedGroupId === group.id;
              const canDrag = !readOnly && group.editorKind === 'group';
              const isRelayExit = group.editorKind === 'relay-exit';
              const isRelayEntry = group.editorKind === 'relay-entry';

              return (
                <div
                  key={group.id}
                  draggable={canDrag}
                  onDragStart={(e) => {
                    if (!canDrag) return;
                    setDraggingGroupId(group.editorId);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', group.editorId);
                  }}
                  onDragOver={(e) => {
                    if (!canDrag || !draggingGroupId || draggingGroupId === group.editorId) return;
                    e.preventDefault();
                    setDragOverGroupId(group.editorId);
                  }}
                  onDragLeave={() => {
                    if (dragOverGroupId === group.editorId) setDragOverGroupId(null);
                  }}
                  onDrop={(e) => {
                    if (!canDrag || !draggingGroupId || draggingGroupId === group.editorId) return;
                    e.preventDefault();
                    onReorderNormalGroups(draggingGroupId, group.editorId);
                    setDraggingGroupId(null);
                    setDragOverGroupId(null);
                  }}
                  onDragEnd={() => {
                    setDraggingGroupId(null);
                    setDragOverGroupId(null);
                  }}
                  onClick={() =>
                    onSelectEditorItem(
                      group.editorKind === 'group' ? 'group' : 'relay',
                      group.editorId,
                    )
                  }
                  className={`group cursor-pointer rounded-xl border border-l-4 p-2.5 transition-all ${
                    isRelayExit || isRelayEntry
                      ? 'border-l-amber-500 bg-amber-50/35 dark:bg-amber-950/20'
                      : `${style.border} ${style.bg}`
                  } ${
                    isSelected
                      ? 'border-indigo-500 ring-2 ring-indigo-500/20 dark:border-indigo-400'
                      : isHighlighted
                        ? 'border-amber-400 ring-2 ring-amber-400/25 dark:border-amber-400'
                        : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
                  } ${dragOverGroupId === group.editorId ? 'ring-2 ring-indigo-500' : ''}`}
                >
                  {/* Card Top Row */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleExpandCard(group.id);
                        }}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                        title={isExpanded ? '收起成员' : '展开客户端实际成员'}
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                      </button>

                      <ClientGroupIcon
                        icon={group.icon}
                        type={group.compiledType}
                        editorKind={group.editorKind}
                      />

                      <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {group.displayName}
                      </span>

                      <Badge tone={isRelayExit || isRelayEntry ? 'amber' : style.badgeTone}>
                        {isRelayEntry
                          ? `中转入口 (${style.label})`
                          : isRelayExit
                            ? '链式落地出口'
                            : style.label}
                      </Badge>

                      {group.hidden && (
                        <span title="在部分客户端隐藏">
                          <EyeOff className="h-3 w-3 text-slate-400" />
                        </span>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {group.defaultTarget && (
                        <span className="hidden max-w-[140px] truncate rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200/80 dark:bg-slate-900/80 dark:text-slate-300 dark:ring-slate-700 sm:inline-block">
                          默认 {group.defaultTarget}
                        </span>
                      )}
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {group.totalHitCount} 节点
                      </span>
                    </div>
                  </div>

                  {/* Relay Chain Visual Arrow Banner */}
                  {group.relayChain && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-amber-200/70 bg-white/75 px-2.5 py-1.5 text-[11px] dark:border-amber-800/40 dark:bg-slate-900/70">
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                        前置 {group.relayChain.entryName}
                      </span>
                      <ArrowRight className="h-3 w-3 text-amber-500" />
                      <span className="rounded bg-violet-100 px-1.5 py-0.5 font-medium text-violet-800 dark:bg-violet-950/60 dark:text-violet-300">
                        落地 {group.relayChain.landingCount} 个节点
                      </span>
                      {group.relayChain.relayTargetLabels.length > 0 && (
                        <span className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                          (经 {group.relayChain.relayTargetLabels.slice(0, 2).join(' / ')}
                          {group.relayChain.relayTargetLabels.length > 2 ? ' ...' : ''})
                        </span>
                      )}
                    </div>
                  )}

                  {/* Bound Rules Pills + Quick Bind */}
                  {(group.boundRules.length > 0 || !readOnly) && (
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {group.boundRules.slice(0, 6).map((rule) => (
                        <span
                          key={rule.id}
                          className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                            rule.kind === 'fallback'
                              ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                              : rule.kind === 'custom'
                                ? 'bg-amber-100/80 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                                : 'bg-white/80 text-slate-700 ring-1 ring-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700'
                          }`}
                        >
                          {rule.label}
                        </span>
                      ))}
                      {group.boundRules.length > 6 && (
                        <span className="text-[10px] text-slate-500 dark:text-slate-400">
                          +{group.boundRules.length - 6} 条规则
                        </span>
                      )}
                      {!readOnly && group.editorKind !== 'relay-entry' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenRuleCatalogForTarget({ kind: 'group', groupId: group.id });
                          }}
                          className="inline-flex cursor-pointer items-center gap-0.5 rounded-md border border-dashed border-slate-300 px-1.5 py-0.5 text-[10px] text-slate-500 hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:text-slate-400 dark:hover:border-indigo-500 dark:hover:text-indigo-400"
                        >
                          <Plus className="h-2.5 w-2.5" /> 绑规则
                        </button>
                      )}
                    </div>
                  )}

                  {/* Expanded Members Preview */}
                  {isExpanded && (
                    <div className="mt-2.5 space-y-1 border-t border-slate-200/70 pt-2 dark:border-slate-700/70">
                      <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        客户端实际成员列表 ({group.members.length})
                      </div>
                      <div className="flex max-h-44 flex-wrap gap-1 overflow-y-auto pr-1">
                        {group.members.map((m, idx) => (
                          <span
                            key={`${m.id}-${idx}`}
                            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] ${
                              m.kind === 'group'
                                ? 'bg-violet-100/80 text-violet-800 dark:bg-violet-950/50 dark:text-violet-300'
                                : m.kind === 'builtin'
                                  ? 'bg-slate-200/80 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                                  : m.isChainedClone
                                    ? 'bg-amber-100/80 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200'
                                    : 'bg-white text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700'
                            }`}
                          >
                            {m.kind === 'group' && <Layers className="h-2.5 w-2.5" />}
                            {m.kind === 'builtin' && <Shield className="h-2.5 w-2.5" />}
                            {m.kind === 'node' && <Server className="h-2.5 w-2.5" />}
                            <span className="max-w-[190px] truncate">{m.label}</span>
                            {m.protocol && (
                              <span className="font-mono text-[9px] uppercase opacity-65">
                                {m.protocol}
                              </span>
                            )}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}

          {/* Collapsed Pruned / Folded Groups + MATCH Footer */}
          {clientView && (
            <div className="space-y-2 pt-1">
              {clientView.prunedGroups.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40">
                  <button
                    type="button"
                    onClick={() => setShowPruned((v) => !v)}
                    className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-[11px] font-medium text-slate-600 dark:text-slate-300"
                  >
                    <span>
                      已自动清理 / 折叠 ({clientView.prunedGroups.length}{' '}
                      个空组或已转换组，客户端不显示)
                    </span>
                    {showPruned ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                  </button>
                  {showPruned && (
                    <div className="space-y-1 border-t border-slate-200/70 px-3 py-2 dark:border-slate-700/70">
                      {clientView.prunedGroups.map((pg) => (
                        <div
                          key={pg.id}
                          onClick={() =>
                            onSelectEditorItem(
                              pg.editorKind === 'group' ? 'group' : 'relay',
                              pg.editorId,
                            )
                          }
                          className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 text-[11px] hover:bg-white dark:hover:bg-slate-900"
                        >
                          <span className="font-medium text-slate-700 dark:text-slate-200">
                            {pg.name}
                          </span>
                          <span className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                            {pg.reason}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                <span>
                  最终兜底出口 (MATCH / final)：<strong>{clientView.finalTargetName}</strong>
                </span>
                {targetClient === 'singbox' && clientView.rejectedRuleCount > 0 && (
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                    已内置 {clientView.rejectedRuleCount} 条直出拦截路由规则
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
