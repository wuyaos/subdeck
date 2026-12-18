import type { ClientViewGroup, ClientViewPort, ClientViewSnapshot } from '@subdeck/shared';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  FolderTree,
  GitFork,
  Layers,
  LayoutGrid,
  Network,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { SemanticBadge } from '@/components/v3/Primitives';
import { cn } from '@/lib/format';

export type ClientPreviewTab = 'groups' | 'ports';

export interface ClientViewPreviewProps {
  clientView?: ClientViewSnapshot | null;
  loading?: boolean;
  emptyText?: string;
  activeTab?: ClientPreviewTab;
  onTabChange?: (tab: ClientPreviewTab) => void;
  hideInternalTabs?: boolean;
}

type GroupFilter = 'all' | 'select' | 'auto' | 'multiport' | 'relay';

function groupTypeMeta(type: ClientViewGroup['type']): {
  label: string;
  tone: 'indigo' | 'sky' | 'emerald' | 'violet';
} {
  switch (type) {
    case 'select':
      return { label: '手动', tone: 'indigo' };
    case 'url-test':
      return { label: '测速', tone: 'sky' };
    case 'fallback':
      return { label: '容灾', tone: 'emerald' };
    case 'load-balance':
      return { label: '均衡', tone: 'violet' };
  }
}

function cleanPortName(p: ClientViewPort): string {
  const prefix = String(p.port);
  const trimmed = p.name.trim();
  if (trimmed.startsWith(prefix)) {
    const rest = trimmed.slice(prefix.length).replace(/^[\s:·-]+/, '').trim();
    return rest || trimmed;
  }
  return trimmed;
}

function portModeMeta(mode: ClientViewPort['routingMode']): {
  label: string;
  tone: 'indigo' | 'violet' | 'emerald';
} {
  switch (mode) {
    case 'main-rules':
      return { label: '主分流规则', tone: 'indigo' };
    case 'sub-rules':
      return { label: '独立分流 (sub-rules)', tone: 'violet' };
    case 'direct-proxy':
      return { label: '纯代理直通', tone: 'emerald' };
  }
}

function ruleKindMeta(kind: ClientViewPort['rules'][number]['kind']): {
  label: string;
  tone: 'emerald' | 'sky' | 'violet' | 'indigo';
} {
  switch (kind) {
    case 'bypass':
      return { label: '绕行直连', tone: 'emerald' };
    case 'custom':
      return { label: '自定义', tone: 'violet' };
    case 'ruleset':
      return { label: '规则集', tone: 'sky' };
    case 'fallback':
      return { label: '兜底', tone: 'indigo' };
  }
}

export function ClientViewPreview({
  clientView,
  loading = false,
  emptyText = '暂无可预览的客户端分组数据，请先同步订阅源或检查筛选条件。',
  activeTab: controlledTab,
  onTabChange,
  hideInternalTabs = false,
}: ClientViewPreviewProps) {
  const [internalTab, setInternalTab] = useState<ClientPreviewTab>('groups');
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (next: ClientPreviewTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  const [selectedPortId, setSelectedPortId] = useState<string>('main');
  const [portRuleSearch, setPortRuleSearch] = useState('');
  const [portGroupsExpandedOverride, setPortGroupsExpandedOverride] = useState<
    Record<string, boolean>
  >({});
  const [highlightedPortGroupId, setHighlightedPortGroupId] = useState<string | null>(null);
  const [jumpedFromPort, setJumpedFromPort] = useState<{
    portLabel: string;
    groupName: string;
  } | null>(null);

  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<GroupFilter>('all');
  const [selectedChoice, setSelectedChoice] = useState<Record<string, string>>({});
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [prunedOpen, setPrunedOpen] = useState(false);

  const groups = clientView?.groups ?? [];
  const prunedGroups = clientView?.prunedGroups ?? [];
  const ports = clientView?.ports ?? [];

  useEffect(() => {
    if (ports.length > 0 && !ports.some((p) => p.id === selectedPortId)) {
      setSelectedPortId(ports[0]?.id ?? 'main');
    }
  }, [ports, selectedPortId]);

  const activePort = useMemo(
    () => ports.find((p) => p.id === selectedPortId) ?? ports[0] ?? null,
    [ports, selectedPortId],
  );

  // Groups referenced by any secondary port (or port-scoped group IDs)
  const multiPortGroupIds = useMemo(() => {
    const ids = new Set<string>();
    for (const p of ports) {
      if (p.id === 'main') continue;
      if (p.defaultTargetGroupId) ids.add(p.defaultTargetGroupId);
      for (const r of p.rules) {
        if (r.targetGroupId) ids.add(r.targetGroupId);
      }
    }
    for (const g of groups) {
      if (/^(port-|direct-\d)/.test(g.id) || /17890|27890/.test(g.displayName)) {
        ids.add(g.id);
      }
    }
    return ids;
  }, [ports, groups]);

  // Groups directly routed to by the currently selected port
  const activePortGroups = useMemo(() => {
    if (!activePort) return [];
    const referenced = new Set<string>();
    if (activePort.defaultTargetGroupId) referenced.add(activePort.defaultTargetGroupId);
    for (const r of activePort.rules) {
      if (r.targetGroupId) referenced.add(r.targetGroupId);
    }
    return groups.filter((g) => referenced.has(g.id));
  }, [activePort, groups]);

  const isPortGroupsExpanded = useMemo(() => {
    if (!activePort) return false;
    const override = portGroupsExpandedOverride[activePort.id];
    if (override !== undefined) return override;
    // Secondary ports (typically 1-5 groups) stay expanded by default; main port (>6 groups) folds cleanly
    return activePortGroups.length <= 6;
  }, [activePort, activePortGroups.length, portGroupsExpandedOverride]);

  const filteredPortRules = useMemo(() => {
    if (!activePort) return [];
    const q = portRuleSearch.trim().toLowerCase();
    if (!q) return activePort.rules;
    return activePort.rules.filter(
      (r) =>
        r.label.toLowerCase().includes(q) ||
        (r.detail ?? '').toLowerCase().includes(q) ||
        r.targetName.toLowerCase().includes(q),
    );
  }, [activePort, portRuleSearch]);

  const counts = useMemo(() => {
    let selectCount = 0;
    let autoCount = 0;
    let relayCount = 0;
    let multiportCount = 0;
    for (const g of groups) {
      if (g.relayChain || g.editorKind !== 'group') relayCount += 1;
      if (multiPortGroupIds.has(g.id)) multiportCount += 1;
      if (g.type === 'select') selectCount += 1;
      else autoCount += 1;
    }
    return {
      all: groups.length,
      select: selectCount,
      auto: autoCount,
      multiport: multiportCount,
      relay: relayCount,
    };
  }, [groups, multiPortGroupIds]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groups.filter((grp) => {
      if (groupFilter === 'select' && grp.type !== 'select') return false;
      if (groupFilter === 'auto' && grp.type === 'select') return false;
      if (groupFilter === 'multiport' && !multiPortGroupIds.has(grp.id)) return false;
      if (groupFilter === 'relay' && !grp.relayChain && grp.editorKind === 'group') return false;
      if (!q) return true;
      if (grp.displayName.toLowerCase().includes(q)) return true;
      if (grp.members.some((m) => m.label.toLowerCase().includes(q))) return true;
      if (grp.boundRules.some((r) => r.label.toLowerCase().includes(q))) return true;
      return false;
    });
  }, [groups, groupFilter, multiPortGroupIds, search]);

  if (loading && !clientView) {
    return (
      <div className="flex items-center justify-center rounded-lg border border-dashed border-slate-200 py-10 text-xs text-slate-400 dark:border-slate-800">
        正在编译客户端分组预览...
      </div>
    );
  }

  if (!clientView || groups.length === 0) {
    return (
      <div className="flex items-center justify-center rounded-lg border border-dashed border-slate-200 py-10 text-xs text-slate-400 dark:border-slate-800">
        {emptyText}
      </div>
    );
  }

  const queryLower = search.trim().toLowerCase();

  const renderGroupCard = (
    grp: ClientViewGroup,
    options?: { highlighted?: boolean; searchQuery?: string },
  ) => {
    const typeMeta = groupTypeMeta(grp.type);
    const currentChoice =
      selectedChoice[grp.id] ?? grp.defaultTarget ?? grp.members[0]?.label ?? '';
    const cardQuery = options?.searchQuery ?? '';
    const isExpanded = Boolean(expandedGroups[grp.id]) || Boolean(cardQuery);
    const visibleMembers = isExpanded ? grp.members : grp.members.slice(0, 8);
    const hiddenCount = Math.max(0, grp.members.length - visibleMembers.length);
    const boundTitle = grp.boundRules.map((r) => r.label).join('、');

    return (
      <div
        key={grp.id}
        className={cn(
          'flex flex-col justify-between rounded-lg border bg-white p-2.5 transition-colors dark:bg-slate-900/70',
          options?.highlighted
            ? 'border-indigo-500 ring-2 ring-indigo-500/35'
            : 'border-slate-200/90 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700',
        )}
      >
        <div>
          {/* Card Header */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {grp.displayName}
                </span>
                {grp.hidden && (
                  <span className="rounded bg-slate-200/70 px-1 text-[9px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    隐藏
                  </span>
                )}
              </div>
              {grp.relayChain && (
                <p className="mt-0.5 flex items-center gap-1 text-[10px] text-violet-600 dark:text-violet-300">
                  <GitFork className="h-2.5 w-2.5 shrink-0" />
                  <span className="truncate">
                    入口 {grp.relayChain.entryName} → 落地 {grp.relayChain.landingCount} 节点
                  </span>
                </p>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <SemanticBadge tone={typeMeta.tone}>{typeMeta.label}</SemanticBadge>
              <span
                title={`共 ${grp.members.length} 个成员`}
                className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:bg-slate-800 dark:text-slate-400"
              >
                {grp.members.length}
              </span>
            </div>
          </div>

          {/* Bound Rules Summary Strip */}
          {grp.boundRules.length > 0 && (
            <div
              title={`绑定规则：${boundTitle}`}
              className="mt-1.5 flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400"
            >
              <Layers className="h-2.5 w-2.5 shrink-0 text-slate-400" />
              <span className="truncate">
                {grp.boundRules.length} 条规则：
                {grp.boundRules
                  .slice(0, 3)
                  .map((r) => r.label)
                  .join(' · ')}
                {grp.boundRules.length > 3 ? ' …' : ''}
              </span>
            </div>
          )}

          {/* Members Chips (internally scrollable when expanded so 3-col grid stays balanced) */}
          <div
            className={cn(
              'mt-2 flex flex-wrap gap-1',
              isExpanded && grp.members.length > 10 && 'max-h-56 overflow-y-auto pr-1',
            )}
          >
            {visibleMembers.map((m) => {
              const isSelectActive = grp.type === 'select' && currentChoice === m.label;
              const matchesSearch =
                Boolean(cardQuery) && m.label.toLowerCase().includes(cardQuery);

              const chipClass = cn(
                'inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] transition-colors',
                grp.type === 'select' && 'cursor-pointer',
                isSelectActive
                  ? 'border-indigo-500 bg-indigo-500/12 font-medium text-indigo-700 dark:text-indigo-300'
                  : matchesSearch
                    ? 'border-amber-400 bg-amber-500/15 font-medium text-amber-800 dark:text-amber-200'
                    : m.kind === 'builtin'
                      ? m.label === 'DIRECT'
                        ? 'border-emerald-300/60 bg-emerald-500/8 text-emerald-700 dark:border-emerald-800/60 dark:text-emerald-300'
                        : 'border-rose-300/60 bg-rose-500/8 text-rose-700 dark:border-rose-800/60 dark:text-rose-300'
                      : m.kind === 'group'
                        ? 'border-sky-300/60 bg-sky-500/8 text-sky-700 dark:border-sky-800/60 dark:text-sky-300'
                        : 'border-slate-200 bg-slate-50/70 text-slate-700 dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-slate-200',
              );

              return (
                <button
                  key={`${grp.id}-${m.kind}-${m.id}-${m.label}`}
                  type="button"
                  title={
                    m.kind === 'group'
                      ? `引用子代理分组：${m.label}`
                      : m.protocol
                        ? `${m.label} (${m.protocol})`
                        : m.label
                  }
                  onClick={() =>
                    grp.type === 'select' &&
                    setSelectedChoice((prev) => ({
                      ...prev,
                      [grp.id]: m.label,
                    }))
                  }
                  className={chipClass}
                >
                  {m.kind === 'group' && (
                    <FolderTree className="h-2.5 w-2.5 shrink-0 opacity-75" />
                  )}
                  <span className="truncate">{m.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Expand / Collapse Footer */}
        {grp.members.length > 8 && !cardQuery && (
          <div className="mt-2 border-t border-slate-100 pt-1.5 dark:border-slate-800/80">
            <button
              type="button"
              onClick={() =>
                setExpandedGroups((prev) => ({
                  ...prev,
                  [grp.id]: !prev[grp.id],
                }))
              }
              className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
            >
              {isExpanded ? (
                <>
                  <ChevronDown className="h-3 w-3" />
                  <span>收起列表</span>
                </>
              ) : (
                <>
                  <ChevronRight className="h-3 w-3" />
                  <span>展开剩余 {hiddenCount} 项（共 {grp.members.length}）</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* Compact Toolbar: optional internal tabs (hidden when parent flattens them) + filters + summary */}
      {(!hideInternalTabs || activeTab === 'groups' || prunedGroups.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/40">
          <div className="flex flex-wrap items-center gap-2">
            {!hideInternalTabs && ports.length > 0 && (
              <div
                role="tablist"
                aria-label="预览维度切换"
                className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-950/80"
              >
                <button
                  role="tab"
                  aria-selected={activeTab === 'groups'}
                  type="button"
                  onClick={() => setActiveTab('groups')}
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors',
                    activeTab === 'groups'
                      ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100',
                  )}
                >
                  <LayoutGrid className="h-3 w-3" />
                  <span>代理分组 ({groups.length})</span>
                </button>
                <button
                  role="tab"
                  aria-selected={activeTab === 'ports'}
                  type="button"
                  onClick={() => setActiveTab('ports')}
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors',
                    activeTab === 'ports'
                      ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100',
                  )}
                >
                  <Network className="h-3 w-3" />
                  <span>分端口规则 ({ports.length})</span>
                </button>
              </div>
            )}

            {activeTab === 'groups' && (
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `全部 ${counts.all}` },
                    { id: 'select', label: `手动 ${counts.select}` },
                    { id: 'auto', label: `自动/容灾 ${counts.auto}` },
                    ...(counts.multiport > 0
                      ? [{ id: 'multiport' as const, label: `多端口 ${counts.multiport}` }]
                      : []),
                    ...(counts.relay > 0
                      ? [{ id: 'relay' as const, label: `中转链 ${counts.relay}` }]
                      : []),
                  ] as const
                ).map((pill) => {
                  const active = groupFilter === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setGroupFilter(pill.id)}
                      className={cn(
                        'cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors',
                        active
                          ? 'border-indigo-500 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                      )}
                    >
                      {pill.label}
                    </button>
                  );
                })}

                <div className="relative ml-0.5">
                  <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      if (!e.target.value.trim()) setJumpedFromPort(null);
                    }}
                    placeholder="搜索分组、节点或绑定规则..."
                    className="v3-input h-6.5 w-44 pl-6 text-[11px] sm:w-52"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <SemanticBadge tone="neutral">兜底 → {clientView.finalTargetName}</SemanticBadge>
            <span className="font-mono">{clientView.survivingNodeCount} 存活节点</span>
            {prunedGroups.length > 0 && (
              <button
                type="button"
                onClick={() => setPrunedOpen((v) => !v)}
                className="inline-flex cursor-pointer items-center gap-1 rounded border border-amber-400/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
              >
                <ShieldAlert className="h-3 w-3" />
                <span>已剪枝 {prunedGroups.length} 空组</span>
                {prunedOpen ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Quick Return Banner when jumped from Per-Port Rules */}
      {activeTab === 'groups' && jumpedFromPort && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-300/60 bg-indigo-500/8 px-3 py-1.5 text-xs text-indigo-700 dark:border-indigo-500/40 dark:text-indigo-200">
          <span>
            已从「{jumpedFromPort.portLabel}」定位到分组{' '}
            <strong>{jumpedFromPort.groupName}</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab('ports');
                setJumpedFromPort(null);
                setSearch('');
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded border border-indigo-400/50 bg-white/80 px-2 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-white dark:border-indigo-500/50 dark:bg-slate-900 dark:text-indigo-200"
            >
              <ArrowLeft className="h-3 w-3" />
              <span>返回分端口规则</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setJumpedFromPort(null);
                setSearch('');
              }}
              className="inline-flex cursor-pointer items-center gap-0.5 text-[11px] opacity-80 hover:opacity-100"
            >
              <X className="h-3 w-3" />
              <span>清除筛选</span>
            </button>
          </div>
        </div>
      )}

      {/* Expandable pruned groups notice */}
      {prunedOpen && prunedGroups.length > 0 && (
        <div className="rounded-lg border border-amber-200/80 bg-amber-50/50 p-2.5 text-[11px] dark:border-amber-900/50 dark:bg-amber-950/20">
          <p className="mb-1.5 font-medium text-amber-800 dark:text-amber-300">
            以下分组因当前节点池无匹配存活节点而被安全剪枝（empty-guard 自动回退，不会导致断网）：
          </p>
          <div className="flex flex-wrap gap-1.5">
            {prunedGroups.map((pg) => (
              <span
                key={pg.id}
                title={pg.reason}
                className="inline-flex items-center gap-1 rounded border border-amber-300/60 bg-white/80 px-2 py-0.5 text-[10px] text-amber-800 dark:border-amber-800/60 dark:bg-slate-900/80 dark:text-amber-300"
              >
                <span className="font-medium">{pg.name}</span>
                <span className="text-amber-600/80 dark:text-amber-400/80">· {pg.reason}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: Per-Port Compiled Rules + Linked Proxy Groups View */}
      {activeTab === 'ports' && activePort && (
        <div className="space-y-3">
          {/* Port Selector Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {ports.map((p) => {
              const selected = p.id === activePort.id;
              const mode = portModeMeta(p.routingMode);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setSelectedPortId(p.id);
                    setHighlightedPortGroupId(null);
                  }}
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors',
                    selected
                      ? 'border-indigo-500 bg-indigo-500/12 text-indigo-700 ring-1 ring-indigo-500/30 dark:text-indigo-200'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-700',
                  )}
                >
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-100">
                    :{p.port}
                  </span>
                  <span className="font-semibold">{cleanPortName(p)}</span>
                  <SemanticBadge tone={mode.tone}>
                    {p.routingMode === 'direct-proxy' ? '直通' : `${p.rules.length} 条`}
                  </SemanticBadge>
                </button>
              );
            })}
          </div>

          {/* Linked Proxy Groups Used by This Port */}
          {activePortGroups.length > 0 && (
            <div className="rounded-lg border border-slate-200/90 bg-slate-50/50 p-2.5 dark:border-slate-800 dark:bg-slate-950/30">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setPortGroupsExpandedOverride((prev) => ({
                      ...prev,
                      [activePort.id]: !isPortGroupsExpanded,
                    }))
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
                >
                  {isPortGroupsExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                  )}
                  <LayoutGrid className="h-3.5 w-3.5 text-indigo-500" />
                  <span>
                    本端口关联的代理分组 ({activePortGroups.length})
                  </span>
                </button>

                {!isPortGroupsExpanded && (
                  <div className="flex flex-wrap items-center gap-1">
                    {activePortGroups.slice(0, 6).map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          setPortGroupsExpandedOverride((prev) => ({
                            ...prev,
                            [activePort.id]: true,
                          }));
                          setHighlightedPortGroupId(g.id);
                        }}
                        className="cursor-pointer rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      >
                        {g.displayName} ({g.members.length})
                      </button>
                    ))}
                    {activePortGroups.length > 6 && (
                      <span className="text-[10px] text-slate-400">
                        +{activePortGroups.length - 6} 组
                      </span>
                    )}
                  </div>
                )}
              </div>

              {isPortGroupsExpanded && (
                <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                  {activePortGroups.map((grp) =>
                    renderGroupCard(grp, { highlighted: highlightedPortGroupId === grp.id }),
                  )}
                </div>
              )}
            </div>
          )}

          {/* Active Port Compiled Rule Pipeline Card */}
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-mono font-bold text-indigo-600 dark:text-indigo-300">
                  :{activePort.port}
                </span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {cleanPortName(activePort)}
                </span>
                <SemanticBadge tone={portModeMeta(activePort.routingMode).tone}>
                  {portModeMeta(activePort.routingMode).label}
                </SemanticBadge>
                <SemanticBadge tone="neutral">{activePort.protocol}</SemanticBadge>
                {activePort.routingMode !== 'main-rules' && (
                  <SemanticBadge tone={activePort.bypassLanAndCn ? 'emerald' : 'neutral'}>
                    {activePort.bypassLanAndCn ? '绕行局域网/国内' : '不绕行国内'}
                  </SemanticBadge>
                )}
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={portRuleSearch}
                  onChange={(e) => setPortRuleSearch(e.target.value)}
                  placeholder="筛选此端口规则或目标..."
                  className="v3-input h-6.5 w-44 pl-6 text-[11px] sm:w-52"
                />
              </div>
            </div>

            <div className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/80">
              {filteredPortRules.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-400">
                  此端口下没有匹配「{portRuleSearch}」的规则
                </p>
              ) : (
                filteredPortRules.map((rule, idx) => {
                  const km = ruleKindMeta(rule.kind);
                  const canHighlightInPort = Boolean(
                    rule.targetGroupId &&
                      activePortGroups.some((g) => g.id === rule.targetGroupId),
                  );
                  const isHighlighted =
                    Boolean(rule.targetGroupId) && highlightedPortGroupId === rule.targetGroupId;

                  return (
                    <div
                      key={rule.id}
                      className={cn(
                        'flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs transition-colors',
                        isHighlighted
                          ? 'bg-indigo-500/8 dark:bg-indigo-500/12'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40',
                      )}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <span className="w-6 shrink-0 text-right font-mono text-[10px] text-slate-400">
                          {idx + 1}
                        </span>
                        <SemanticBadge tone={km.tone}>{km.label}</SemanticBadge>
                        <div className="min-w-0">
                          <span className="font-medium text-slate-800 dark:text-slate-100">
                            {rule.label}
                          </span>
                          {rule.detail && (
                            <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                              {rule.detail}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <ArrowRight className="h-3 w-3 text-slate-400" />
                        {rule.targetGroupId ? (
                          <button
                            type="button"
                            title={
                              canHighlightInPort
                                ? `点击高亮上方「${rule.targetName}」代理分组卡片（再次点击跳至全部代理分组）`
                                : `点击跳转到「代理分组」查看 ${rule.targetName} 内的存活节点`
                            }
                            onClick={() => {
                              if (canHighlightInPort && !isHighlighted) {
                                setPortGroupsExpandedOverride((prev) => ({
                                  ...prev,
                                  [activePort.id]: true,
                                }));
                                setHighlightedPortGroupId(rule.targetGroupId ?? null);
                              } else {
                                setGroupFilter('all');
                                setSearch(rule.targetName);
                                setJumpedFromPort({
                                  portLabel: `:${activePort.port} ${cleanPortName(activePort)}`,
                                  groupName: rule.targetName,
                                });
                                setActiveTab('groups');
                              }
                            }}
                            className={cn(
                              'inline-flex cursor-pointer items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors',
                              isHighlighted
                                ? 'border-indigo-500 bg-indigo-600 text-white dark:bg-indigo-500'
                                : 'border-indigo-400/50 bg-indigo-500/10 text-indigo-700 hover:bg-indigo-500/20 dark:text-indigo-300',
                            )}
                          >
                            <FolderTree className="h-2.5 w-2.5 shrink-0" />
                            <span>{rule.targetName}</span>
                          </button>
                        ) : (
                          <SemanticBadge
                            tone={
                              rule.targetName.toUpperCase() === 'DIRECT'
                                ? 'emerald'
                                : rule.targetName.toUpperCase().includes('REJECT')
                                  ? 'rose'
                                  : 'neutral'
                            }
                          >
                            {rule.targetName}
                          </SemanticBadge>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: Proxy Group Cards Grid */}
      {activeTab === 'groups' &&
        (filteredGroups.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-400">
            没有匹配「{search}」的代理分组或节点
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {filteredGroups.map((grp) => renderGroupCard(grp, { searchQuery: queryLower }))}
          </div>
        ))}
    </div>
  );
}
