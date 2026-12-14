import type {
  BuiltinTarget,
  GroupMemberRef,
  ManualNodeDto,
  NodeMatcher,
  ProxyGroupSpec,
  SourceSummaryDto,
} from '@subdeck/shared';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Layers,
  Plus,
  Server,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Button, ChipInput, FieldLabel, Input, Select, Switch } from '@/components/ui/Primitives';
import { COMMON_REGIONS } from '@/lib/ir-utils';
import { createEmptyMatcher, PROTOCOLS } from './strategy-utils';

type StaticMemberRef = Exclude<GroupMemberRef, { kind: 'dynamic' }>;

type MemberSegment =
  | { kind: 'static-run'; items: Array<{ member: StaticMemberRef; index: number }> }
  | { kind: 'dynamic'; member: Extract<GroupMemberRef, { kind: 'dynamic' }>; index: number };

function formatDynamicSummary(matcher: NodeMatcher, sources: readonly SourceSummaryDto[]): string {
  const parts: string[] = [];
  if (matcher.includeAll) {
    parts.push('全部存活节点');
  } else {
    if (matcher.regions.length > 0) parts.push(`地区 ${matcher.regions.join(', ')}`);
    if (matcher.excludeRegions.length > 0)
      parts.push(`排除地区 ${matcher.excludeRegions.join(', ')}`);
    if (matcher.keywords.length > 0) parts.push(`关键词 ${matcher.keywords.join(', ')}`);
  }
  if (matcher.excludeKeywords.length > 0) {
    parts.push(`排除 ${matcher.excludeKeywords.join(', ')}`);
  }
  if (matcher.protocols.length > 0) {
    parts.push(`协议 ${matcher.protocols.join(', ')}`);
  }
  if (matcher.sourceIds.length > 0) {
    const sourceMap = new Map(sources.map((s) => [s.id, s.name]));
    const names = matcher.sourceIds.map((id) =>
      id === 'manual' ? '自建节点' : (sourceMap.get(id) ?? id),
    );
    parts.push(`来源 ${names.join(', ')}`);
  }
  if (matcher.maxMultiplier !== undefined) {
    parts.push(`倍率 <= ${matcher.maxMultiplier}`);
  }
  if (matcher.rawRegex) {
    parts.push(`正则 ${matcher.rawRegex}`);
  }
  if (matcher.rawExcludeRegex) {
    parts.push(`排除正则 ${matcher.rawExcludeRegex}`);
  }
  return parts.length > 0 ? parts.join(' / ') : '未配置条件';
}

export function GroupMemberBuilder({
  group,
  allGroups,
  sources,
  manualNodes,
  readOnly,
  title,
  subtitle,
  allowSubGroups = true,
  allowedBuiltins = ['DIRECT', 'REJECT'],
  onChangeMembers,
  onChangeQualitySort,
}: {
  group: ProxyGroupSpec;
  allGroups: readonly ProxyGroupSpec[];
  sources: readonly SourceSummaryDto[];
  manualNodes: readonly ManualNodeDto[];
  readOnly: boolean;
  title?: string;
  subtitle?: string;
  allowSubGroups?: boolean;
  allowedBuiltins?: BuiltinTarget[];
  onChangeMembers: (nextMembers: GroupMemberRef[]) => void;
  onChangeQualitySort?: (qualitySort: ProxyGroupSpec['qualitySort']) => void;
}) {
  const [pickGroupId, setPickGroupId] = useState('');
  const [pickNodeId, setPickNodeId] = useState('');
  const [expandedDynamicIndices, setExpandedDynamicIndices] = useState<Set<number>>(
    () => new Set(),
  );
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const otherGroups = allGroups.filter((g) => g.id !== group.id);
  const groupNameMap = new Map(allGroups.map((g) => [g.id, g.name]));
  const manualNodeMap = new Map(manualNodes.map((n) => [n.id, n]));

  const existingGroupIds = new Set(
    group.members.filter((m) => m.kind === 'group').map((m) => m.groupId),
  );
  const existingBuiltins = new Set(
    group.members.filter((m) => m.kind === 'builtin').map((m) => m.target),
  );

  const reorderMember = (fromIndex: number, toIndex: number) => {
    if (readOnly || fromIndex === toIndex) return;
    if (fromIndex < 0 || fromIndex >= group.members.length) return;
    if (toIndex < 0 || toIndex >= group.members.length) return;
    const arr = [...group.members];
    const [item] = arr.splice(fromIndex, 1);
    if (!item) return;
    arr.splice(toIndex, 0, item);
    onChangeMembers(arr);

    setExpandedDynamicIndices((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<number>();
      for (const idx of prev) {
        if (idx === fromIndex) {
          next.add(toIndex);
        } else if (fromIndex < toIndex && idx > fromIndex && idx <= toIndex) {
          next.add(idx - 1);
        } else if (fromIndex > toIndex && idx >= toIndex && idx < fromIndex) {
          next.add(idx + 1);
        } else {
          next.add(idx);
        }
      }
      return next;
    });
  };

  const moveMember = (index: number, delta: -1 | 1) => {
    reorderMember(index, index + delta);
  };

  const removeMember = (index: number) => {
    if (readOnly) return;
    onChangeMembers(group.members.filter((_, i) => i !== index));
    setExpandedDynamicIndices((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<number>();
      for (const idx of prev) {
        if (idx < index) next.add(idx);
        else if (idx > index) next.add(idx - 1);
      }
      return next;
    });
  };

  const updateMember = (index: number, next: GroupMemberRef) => {
    if (readOnly) return;
    onChangeMembers(group.members.map((item, i) => (i === index ? next : item)));
  };

  const toggleDynamicExpanded = (index: number) => {
    setExpandedDynamicIndices((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const toggleBuiltinChip = (target: BuiltinTarget) => {
    if (readOnly) return;
    if (existingBuiltins.has(target)) {
      const removeIdx = group.members.findIndex((m) => m.kind === 'builtin' && m.target === target);
      if (removeIdx >= 0) removeMember(removeIdx);
    } else {
      onChangeMembers([...group.members, { kind: 'builtin', target }]);
    }
  };

  const addSelectedSubGroup = (gid: string) => {
    if (readOnly || !gid) return;
    if (existingGroupIds.has(gid)) return;
    onChangeMembers([...group.members, { kind: 'group', groupId: gid }]);
    setPickGroupId('');
  };

  const addSelectedManualNode = (nid: string) => {
    if (readOnly || !nid) return;
    onChangeMembers([...group.members, { kind: 'node', nodeId: nid }]);
    setPickNodeId('');
  };

  const addDynamicFilter = () => {
    if (readOnly) return;
    const nextIndex = group.members.length;
    onChangeMembers([...group.members, { kind: 'dynamic', matcher: createEmptyMatcher() }]);
    setExpandedDynamicIndices((prev) => {
      const next = new Set(prev);
      next.add(nextIndex);
      return next;
    });
  };

  const availableGroupsToAdd = otherGroups.filter((g) => !existingGroupIds.has(g.id));

  const segments: MemberSegment[] = [];
  group.members.forEach((member, index) => {
    if (member.kind === 'dynamic') {
      segments.push({ kind: 'dynamic', member, index });
      return;
    }
    const last = segments[segments.length - 1];
    if (last && last.kind === 'static-run') {
      last.items.push({ member, index });
    } else {
      segments.push({ kind: 'static-run', items: [{ member, index }] });
    }
  });

  const makeDragProps = (index: number) => ({
    draggable: !readOnly,
    onDragStart: (e: React.DragEvent) => {
      if (readOnly) return;
      setDragIdx(index);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(index));
    },
    onDragOver: (e: React.DragEvent) => {
      if (readOnly) return;
      e.preventDefault();
      if (dragOverIdx !== index) setDragOverIdx(index);
    },
    onDragLeave: () => {
      if (dragOverIdx === index) setDragOverIdx(null);
    },
    onDrop: (e: React.DragEvent) => {
      if (readOnly) return;
      e.preventDefault();
      const raw = e.dataTransfer.getData('text/plain');
      const from = dragIdx !== null ? dragIdx : raw ? Number(raw) : NaN;
      if (Number.isInteger(from)) {
        reorderMember(from, index);
      }
      setDragIdx(null);
      setDragOverIdx(null);
    },
    onDragEnd: () => {
      setDragIdx(null);
      setDragOverIdx(null);
    },
  });

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {title ?? '成员编排'} ({group.members.length})
          </h4>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {subtitle ??
              '按优先级顺序组合子策略组、DIRECT/REJECT 与零正则动态节点筛选器，支持拖拽调序'}
          </p>
        </div>
        {onChangeQualitySort && (
          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-200/80 bg-amber-50/70 px-2 py-1 text-[11px] font-medium text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300">
            <input
              type="checkbox"
              disabled={readOnly}
              checked={Boolean(group.qualitySort?.enabled)}
              onChange={(e) =>
                onChangeQualitySort({
                  enabled: e.target.checked,
                  prioritizeResidential: group.qualitySort?.prioritizeResidential ?? true,
                  preferredChecks: group.qualitySort?.preferredChecks ?? [],
                })
              }
              className="h-3.5 w-3.5 accent-amber-600"
            />
            黄金节点自动置顶
          </label>
        )}
      </div>

      {/* Compact single-row quick-add strip */}
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-800/40">
          {allowedBuiltins.map((target) => {
            const active = existingBuiltins.has(target);
            return (
              <button
                key={target}
                type="button"
                onClick={() => toggleBuiltinChip(target)}
                className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors ${
                  active
                    ? 'border-indigo-500 bg-indigo-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-600'
                }`}
              >
                <Shield className="h-3 w-3" />
                {target}
                {active && <X className="h-3 w-3 opacity-80" />}
              </button>
            );
          })}

          {allowSubGroups && availableGroupsToAdd.length > 0 && (
            <Select
              value={pickGroupId}
              onChange={(e) => {
                const val = e.target.value;
                setPickGroupId(val);
                if (val) addSelectedSubGroup(val);
              }}
              className="h-7 w-36 text-[11px]"
            >
              <option value="">+ 子策略组...</option>
              {availableGroupsToAdd.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
          )}

          {manualNodes.length > 0 && (
            <Select
              value={pickNodeId}
              onChange={(e) => {
                const val = e.target.value;
                setPickNodeId(val);
                if (val) addSelectedManualNode(val);
              }}
              className="h-7 w-36 text-[11px]"
            >
              <option value="">+ 自建节点...</option>
              {manualNodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name} ({n.protocol})
                </option>
              ))}
            </Select>
          )}

          <Button
            size="xs"
            variant="outline"
            onClick={addDynamicFilter}
            className="ml-auto h-7 text-[11px]"
          >
            <Plus className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
            <Sparkles className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
            添加动态节点筛选
          </Button>
        </div>
      )}

      {/* Member flow + dynamic matchers */}
      {group.members.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400 dark:border-slate-700">
          当前策略组尚无成员，可通过上方快捷栏添加子策略组、DIRECT/REJECT 或动态节点筛选器
        </div>
      ) : (
        <div className="space-y-2">
          {segments.map((seg, sIdx) => {
            if (seg.kind === 'static-run') {
              return (
                <div
                  key={`static-run-${sIdx}`}
                  className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50/45 p-2 dark:border-slate-800 dark:bg-slate-800/30"
                >
                  {seg.items.map(({ member, index }) => {
                    const isDragging = dragIdx === index;
                    const isDragTarget = dragOverIdx === index && dragIdx !== index;

                    let label = '';
                    let pillTone = '';
                    let icon = <Shield className="h-3 w-3 shrink-0" />;

                    if (member.kind === 'group') {
                      label = groupNameMap.get(member.groupId) ?? member.groupId;
                      icon = (
                        <Layers className="h-3 w-3 shrink-0 text-violet-600 dark:text-violet-400" />
                      );
                      pillTone =
                        'border-violet-200 bg-violet-50/80 text-violet-900 dark:border-violet-800/70 dark:bg-violet-950/50 dark:text-violet-200';
                    } else if (member.kind === 'node') {
                      const foundNode = manualNodeMap.get(member.nodeId);
                      label = foundNode ? foundNode.name : member.nodeId;
                      icon = <Server className="h-3 w-3 shrink-0 text-sky-600 dark:text-sky-400" />;
                      pillTone =
                        'border-sky-200 bg-sky-50/80 text-sky-900 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-sky-200';
                    } else {
                      label = member.target;
                      const isDirect = member.target === 'DIRECT';
                      icon = (
                        <Shield
                          className={`h-3 w-3 shrink-0 ${
                            isDirect
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        />
                      );
                      pillTone = isDirect
                        ? 'border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-200'
                        : 'border-rose-200 bg-rose-50/80 text-rose-900 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200';
                    }

                    return (
                      <div
                        key={`${member.kind}-${index}`}
                        {...makeDragProps(index)}
                        title={readOnly ? label : `${label} (拖拽调整优先级)`}
                        className={`inline-flex max-w-full items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium transition-all ${pillTone} ${
                          !readOnly ? 'cursor-grab active:cursor-grabbing' : ''
                        } ${isDragging ? 'opacity-45' : ''} ${
                          isDragTarget ? 'ring-2 ring-indigo-500/70' : ''
                        }`}
                      >
                        <span className="font-mono text-[10px] opacity-65">#{index + 1}</span>
                        {icon}
                        <span className="max-w-[160px] truncate">{label}</span>
                        {!readOnly && (
                          <button
                            type="button"
                            title="移除成员"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeMember(index);
                            }}
                            className="ml-0.5 rounded p-0.5 opacity-65 transition-colors hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/15"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            }

            const { member, index } = seg;
            return (
              <DynamicMemberCard
                key={`dynamic-${index}`}
                member={member}
                index={index}
                total={group.members.length}
                sources={sources}
                readOnly={readOnly}
                isExpanded={expandedDynamicIndices.has(index)}
                isDragging={dragIdx === index}
                isDragTarget={dragOverIdx === index && dragIdx !== index}
                dragProps={makeDragProps(index)}
                onToggleExpand={() => toggleDynamicExpanded(index)}
                onMove={(delta) => moveMember(index, delta)}
                onRemove={() => removeMember(index)}
                onChange={(nextMember) => updateMember(index, nextMember)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

function DynamicMemberCard({
  member,
  index,
  total,
  sources,
  readOnly,
  isExpanded,
  isDragging,
  isDragTarget,
  dragProps,
  onToggleExpand,
  onMove,
  onRemove,
  onChange,
}: {
  member: Extract<GroupMemberRef, { kind: 'dynamic' }>;
  index: number;
  total: number;
  sources: readonly SourceSummaryDto[];
  readOnly: boolean;
  isExpanded: boolean;
  isDragging: boolean;
  isDragTarget: boolean;
  dragProps: Record<string, unknown>;
  onToggleExpand: () => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
  onChange: (next: GroupMemberRef) => void;
}) {
  const [showMoreRegions, setShowMoreRegions] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(
    Boolean(
      member.matcher.maxMultiplier ||
        member.matcher.rawRegex ||
        member.matcher.rawExcludeRegex ||
        member.matcher.excludeRegions.length > 0,
    ),
  );

  const visibleRegions = showMoreRegions ? COMMON_REGIONS : COMMON_REGIONS.slice(0, 14);
  const summary = formatDynamicSummary(member.matcher, sources);
  const candidateSourceCount =
    member.matcher.sourceIds.length > 0
      ? sources
          .filter((s) => member.matcher.sourceIds.includes(s.id))
          .reduce((acc, s) => acc + (s.nodeCount ?? 0), 0)
      : sources.reduce((acc, s) => acc + (s.enabled ? (s.nodeCount ?? 0) : 0), 0);

  return (
    <div
      {...dragProps}
      className={`rounded-xl border border-slate-200 bg-slate-50/55 transition-all dark:border-slate-700/80 dark:bg-slate-800/45 ${
        isDragging ? 'opacity-45' : ''
      } ${isDragTarget ? 'ring-2 ring-indigo-500/70' : ''}`}
    >
      {/* Compact 1-line summary bar */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {!readOnly && (
            <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-slate-300 dark:text-slate-600" />
          )}
          <span className="shrink-0 font-mono text-[10px] text-slate-400">#{index + 1}</span>
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <button
            type="button"
            onClick={onToggleExpand}
            title={summary}
            className="min-w-0 flex-1 cursor-pointer truncate text-left text-xs text-slate-700 hover:text-indigo-600 dark:text-slate-200 dark:hover:text-indigo-400"
          >
            <span className="font-semibold">动态筛选:</span>{' '}
            <span className="text-slate-600 dark:text-slate-300">{summary}</span>
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <span className="rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
            池内 {candidateSourceCount} 节点
          </span>
          <button
            type="button"
            onClick={onToggleExpand}
            className="cursor-pointer rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-indigo-600 hover:border-indigo-300 hover:bg-indigo-50/50 dark:border-slate-700 dark:bg-slate-900 dark:text-indigo-400 dark:hover:border-indigo-700"
          >
            {isExpanded ? '[收起]' : '[展开编辑]'}
          </button>

          {!readOnly && (
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                title="上移"
                disabled={index === 0}
                onClick={() => onMove(-1)}
                className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-700 dark:hover:text-slate-200"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="下移"
                disabled={index === total - 1}
                onClick={() => onMove(1)}
                className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-700 dark:hover:text-slate-200"
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="移除成员"
                onClick={onRemove}
                className="rounded p-1 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-950/60"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Expandable Dynamic Matcher Editor */}
      {isExpanded && (
        <div className="space-y-3 border-t border-slate-200/70 p-3 dark:border-slate-700/70">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Switch
              disabled={readOnly}
              checked={member.matcher.includeAll}
              onChange={(v) =>
                onChange({ kind: 'dynamic', matcher: { ...member.matcher, includeAll: v } })
              }
              label="匹配全部存活节点"
            />
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400"
            >
              <Sliders className="h-3 w-3" />
              {showAdvanced ? '收起高级选项' : '倍率与高级筛选'}
              {showAdvanced ? (
                <ChevronUp className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
          </div>

          {!member.matcher.includeAll && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  按地区筛选 (点选即匹配)
                </span>
                <button
                  type="button"
                  onClick={() => setShowMoreRegions((v) => !v)}
                  className="cursor-pointer text-[11px] text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  {showMoreRegions ? '收起部分地区' : `展开全部 (${COMMON_REGIONS.length})`}
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {visibleRegions.map((r) => {
                  const selected = member.matcher.regions.includes(r.code);
                  return (
                    <button
                      key={r.code}
                      type="button"
                      disabled={readOnly}
                      onClick={() => {
                        const next = selected
                          ? member.matcher.regions.filter((c) => c !== r.code)
                          : [...member.matcher.regions, r.code];
                        onChange({
                          kind: 'dynamic',
                          matcher: { ...member.matcher, regions: next },
                        });
                      }}
                      className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
                        selected
                          ? 'border-indigo-500 bg-indigo-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      {r.flag} {r.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldLabel label="包含关键词">
              <ChipInput
                disabled={readOnly}
                values={member.matcher.keywords}
                placeholder="如 家宽、IPLC、原生..."
                onChange={(next) =>
                  onChange({ kind: 'dynamic', matcher: { ...member.matcher, keywords: next } })
                }
              />
            </FieldLabel>
            <FieldLabel label="排除关键词">
              <ChipInput
                disabled={readOnly}
                tone="rose"
                values={member.matcher.excludeKeywords}
                placeholder="如 高倍率、维护、官网..."
                onChange={(next) =>
                  onChange({
                    kind: 'dynamic',
                    matcher: { ...member.matcher, excludeKeywords: next },
                  })
                }
              />
            </FieldLabel>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                限定节点来源 (留空不限)
              </span>
              <div className="mt-1 flex flex-wrap gap-1">
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    const has = member.matcher.sourceIds.includes('manual');
                    const next = has
                      ? member.matcher.sourceIds.filter((s) => s !== 'manual')
                      : [...member.matcher.sourceIds, 'manual'];
                    onChange({ kind: 'dynamic', matcher: { ...member.matcher, sourceIds: next } });
                  }}
                  className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] ${
                    member.matcher.sourceIds.includes('manual')
                      ? 'border-indigo-500 bg-indigo-600 text-white'
                      : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  自建节点
                </button>
                {sources.map((src) => {
                  const has = member.matcher.sourceIds.includes(src.id);
                  return (
                    <button
                      key={src.id}
                      type="button"
                      disabled={readOnly}
                      onClick={() => {
                        const next = has
                          ? member.matcher.sourceIds.filter((s) => s !== src.id)
                          : [...member.matcher.sourceIds, src.id];
                        onChange({
                          kind: 'dynamic',
                          matcher: { ...member.matcher, sourceIds: next },
                        });
                      }}
                      className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] ${
                        has
                          ? 'border-indigo-500 bg-indigo-600 text-white'
                          : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {src.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                限定协议 (留空不限)
              </span>
              <div className="mt-1 flex flex-wrap gap-1">
                {PROTOCOLS.map((proto) => {
                  const has = member.matcher.protocols.includes(proto);
                  return (
                    <button
                      key={proto}
                      type="button"
                      disabled={readOnly}
                      onClick={() => {
                        const next = has
                          ? member.matcher.protocols.filter((p) => p !== proto)
                          : [...member.matcher.protocols, proto];
                        onChange({
                          kind: 'dynamic',
                          matcher: { ...member.matcher, protocols: next },
                        });
                      }}
                      className={`cursor-pointer rounded-md border px-1.5 py-0.5 text-[11px] ${
                        has
                          ? 'border-indigo-500 bg-indigo-600 text-white'
                          : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {proto}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Quality-driven filter pills (with automatic graceful degradation) */}
          <div className="space-y-1.5 border-t border-slate-200/70 pt-2.5 dark:border-slate-700/70">
            <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
              体检质量过滤（自动防空组软降级）
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  {
                    label: '仅存活',
                    active: Boolean(member.matcher.onlyAlive),
                    toggle: () =>
                      onChange({
                        kind: 'dynamic',
                        matcher: { ...member.matcher, onlyAlive: !member.matcher.onlyAlive },
                      }),
                  },
                  {
                    label: '防送中',
                    active: Boolean(member.matcher.excludeCnRedirect),
                    toggle: () =>
                      onChange({
                        kind: 'dynamic',
                        matcher: {
                          ...member.matcher,
                          excludeCnRedirect: !member.matcher.excludeCnRedirect,
                        },
                      }),
                  },
                  {
                    label: '排除CF拉黑',
                    active: Boolean(member.matcher.excludeCfBlocked),
                    toggle: () =>
                      onChange({
                        kind: 'dynamic',
                        matcher: {
                          ...member.matcher,
                          excludeCfBlocked: !member.matcher.excludeCfBlocked,
                        },
                      }),
                  },
                  {
                    label: '仅家宽',
                    active: Boolean(member.matcher.ispTypes?.includes('residential')),
                    toggle: () =>
                      onChange({
                        kind: 'dynamic',
                        matcher: {
                          ...member.matcher,
                          ispTypes: member.matcher.ispTypes?.includes('residential')
                            ? undefined
                            : ['residential'],
                        },
                      }),
                  },
                  {
                    label: '解锁 AI',
                    active: Boolean(member.matcher.requireAnyCheck?.includes('openai')),
                    toggle: () =>
                      onChange({
                        kind: 'dynamic',
                        matcher: {
                          ...member.matcher,
                          requireAnyCheck: member.matcher.requireAnyCheck?.includes('openai')
                            ? undefined
                            : ['openai', 'claude', 'gemini'],
                        },
                      }),
                  },
                  {
                    label: '解锁流媒体',
                    active: Boolean(member.matcher.requireAnyCheck?.includes('netflix')),
                    toggle: () =>
                      onChange({
                        kind: 'dynamic',
                        matcher: {
                          ...member.matcher,
                          requireAnyCheck: member.matcher.requireAnyCheck?.includes('netflix')
                            ? undefined
                            : ['netflix', 'disney', 'youtube'],
                        },
                      }),
                  },
                  {
                    label: '按真实落地国',
                    active: Boolean(member.matcher.preferActualRegion),
                    toggle: () =>
                      onChange({
                        kind: 'dynamic',
                        matcher: {
                          ...member.matcher,
                          preferActualRegion: !member.matcher.preferActualRegion,
                        },
                      }),
                  },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.label}
                  type="button"
                  disabled={readOnly}
                  onClick={pill.toggle}
                  className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
                    pill.active
                      ? 'border-emerald-500 bg-emerald-600 text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          {showAdvanced && (
            <div className="grid grid-cols-1 gap-3 border-t border-slate-200/70 pt-2.5 dark:border-slate-700/70 sm:grid-cols-3">
              <FieldLabel label="最大倍率上限">
                <Input
                  type="number"
                  step="0.5"
                  min={0.1}
                  disabled={readOnly}
                  value={member.matcher.maxMultiplier ?? ''}
                  onChange={(e) =>
                    onChange({
                      kind: 'dynamic',
                      matcher: {
                        ...member.matcher,
                        maxMultiplier: e.target.value ? Number(e.target.value) : undefined,
                      },
                    })
                  }
                  placeholder="不限"
                />
              </FieldLabel>
              <FieldLabel label="兼容正则 (可选)">
                <Input
                  disabled={readOnly}
                  value={member.matcher.rawRegex ?? ''}
                  onChange={(e) =>
                    onChange({
                      kind: 'dynamic',
                      matcher: { ...member.matcher, rawRegex: e.target.value || undefined },
                    })
                  }
                  placeholder="通常无需填写"
                  className="font-mono text-xs"
                />
              </FieldLabel>
              <FieldLabel label="排除正则 (可选)">
                <Input
                  disabled={readOnly}
                  value={member.matcher.rawExcludeRegex ?? ''}
                  onChange={(e) =>
                    onChange({
                      kind: 'dynamic',
                      matcher: { ...member.matcher, rawExcludeRegex: e.target.value || undefined },
                    })
                  }
                  placeholder="通常无需填写"
                  className="font-mono text-xs"
                />
              </FieldLabel>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
