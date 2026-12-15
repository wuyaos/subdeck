import type { ClientViewGroup, TargetRef } from '@subdeck/shared';
import { Plus } from 'lucide-react';

export function GraphCardRulePills({
  group,
  readOnly,
  onOpenRuleCatalogForTarget,
}: {
  group: ClientViewGroup;
  readOnly: boolean;
  onOpenRuleCatalogForTarget: (target: TargetRef) => void;
}) {
  return (
    <>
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
    </>
  );
}
