import type { GroupMemberRef, NodeMatcher, SourceSummaryDto } from '@subdeck/shared';
import { ArrowDown, ArrowUp, GripVertical, Sparkles, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { MatcherAdvancedFields } from './MatcherAdvancedFields';
import { MatcherFilterEditor } from './MatcherFilterEditor';
import { QualityRequirementFields } from './QualityRequirementFields';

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

export function DynamicMemberCard({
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
  const [showAdvanced, setShowAdvanced] = useState(
    Boolean(
      member.matcher.maxMultiplier ||
        member.matcher.rawRegex ||
        member.matcher.rawExcludeRegex ||
        member.matcher.excludeRegions.length > 0,
    ),
  );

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

      {isExpanded && (
        <div className="space-y-3 border-t border-slate-200/70 p-3 dark:border-slate-700/70">
          <MatcherFilterEditor
            member={member}
            sources={sources}
            readOnly={readOnly}
            onChange={onChange}
            showAdvanced={showAdvanced}
            setShowAdvanced={setShowAdvanced}
          />
          <QualityRequirementFields member={member} readOnly={readOnly} onChange={onChange} />
          {showAdvanced && (
            <MatcherAdvancedFields
              member={member}
              readOnly={readOnly}
              onChange={onChange}
              showAdvanced={showAdvanced}
            />
          )}
        </div>
      )}
    </div>
  );
}
