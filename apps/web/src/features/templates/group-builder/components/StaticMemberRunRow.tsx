import type { ManualNodeDto } from '@subdeck/shared';
import { Layers, Server, Shield, X } from 'lucide-react';
import type { MemberSegment } from '../types';

interface StaticMemberRunRowProps {
  seg: Extract<MemberSegment, { kind: 'static-run' }>;
  groupNameMap: ReadonlyMap<string, string>;
  manualNodeMap: ReadonlyMap<string, ManualNodeDto>;
  readOnly: boolean;
  makeDragProps: (index: number) => Record<string, unknown>;
  dragIdx: number | null;
  dragOverIdx: number | null;
  removeMember: (index: number) => void;
}

export function StaticMemberRunRow({
  seg,
  groupNameMap,
  manualNodeMap,
  readOnly,
  dragIdx,
  dragOverIdx,
  makeDragProps,
  removeMember,
}: StaticMemberRunRowProps) {
  return (
    <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50/45 p-2 dark:border-slate-800 dark:bg-slate-800/30">
      {seg.items.map(({ member, index }) => {
        const isDragging = dragIdx === index;
        const isDragTarget = dragOverIdx === index && dragIdx !== index;

        let label = '';
        let pillTone = '';
        let icon = <Shield className="h-3 w-3 shrink-0" />;

        if (member.kind === 'group') {
          label = groupNameMap.get(member.groupId) ?? member.groupId;
          icon = <Layers className="h-3 w-3 shrink-0 text-violet-600 dark:text-violet-400" />;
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
            } ${isDragging ? 'opacity-45' : ''} ${isDragTarget ? 'ring-2 ring-indigo-500/70' : ''}`}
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
