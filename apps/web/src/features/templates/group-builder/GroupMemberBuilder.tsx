import type {
  BuiltinTarget,
  GroupMemberRef,
  ManualNodeDto,
  ProxyGroupSpec,
  SourceSummaryDto,
} from '@subdeck/shared';
import { useState } from 'react';
import { DynamicMemberCard } from './components/DynamicMemberCard';
import { QuickAddStrip } from './components/QuickAddStrip';
import { StaticMemberRunRow } from './components/StaticMemberRunRow';
import type { MemberSegment } from './types';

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

      <QuickAddStrip
        allowedBuiltins={allowedBuiltins}
        allowSubGroups={allowSubGroups}
        existingBuiltins={existingBuiltins}
        existingGroupIds={existingGroupIds}
        availableGroupsToAdd={availableGroupsToAdd}
        manualNodes={manualNodes}
        readOnly={readOnly}
        members={group.members}
        onChangeMembers={onChangeMembers}
        removeMember={removeMember}
        setExpandedDynamicIndices={setExpandedDynamicIndices}
      />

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
                <StaticMemberRunRow
                  key={`static-run-${sIdx}`}
                  seg={seg}
                  groupNameMap={groupNameMap}
                  manualNodeMap={manualNodeMap}
                  readOnly={readOnly}
                  dragIdx={dragIdx}
                  dragOverIdx={dragOverIdx}
                  makeDragProps={makeDragProps}
                  removeMember={removeMember}
                />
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
