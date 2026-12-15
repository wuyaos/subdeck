import type { RuleSetBinding, TemplateIRv1 } from '@subdeck/shared';
import type { CatalogRuleSetEntry } from '@subdeck/shared/presets';
import { ArrowDown, ArrowUp, GripVertical, Trash2 } from 'lucide-react';
import { Badge, Select, Switch } from '@/components/ui/Primitives';
import { CATEGORY_LABELS, parseTargetRef, serializeTargetRef } from '../../strategy-utils';

interface RuleSetRowProps {
  rs: RuleSetBinding;
  rsIdx: number;
  catEntry: CatalogRuleSetEntry | undefined;
  globalIdx: number;
  readOnly: boolean;
  ir: TemplateIRv1;
  onChange: (next: TemplateIRv1) => void;
  targetOptions: { label: string; value: string }[];
  reorderRuleSet: (fromIdx: number, toIdx: number) => void;
  ruleSetCount: number;
  dragRuleSetIdx: number | null;
  setDragRuleSetIdx: (v: number | null) => void;
  setHoveredRuleTargetGroupId: (v: string | null) => void;
}

export function RuleSetRow(props: RuleSetRowProps) {
  const {
    rs,
    rsIdx,
    catEntry,
    globalIdx,
    readOnly,
    ir,
    onChange,
    targetOptions,
    reorderRuleSet,
    ruleSetCount,
    dragRuleSetIdx,
    setDragRuleSetIdx,
    setHoveredRuleTargetGroupId,
  } = props;
  return (
    <div
      draggable={!readOnly}
      onDragStart={() => !readOnly && setDragRuleSetIdx(rsIdx)}
      onDragOver={(e) => {
        if (!readOnly) e.preventDefault();
      }}
      onDrop={() => {
        if (!readOnly && dragRuleSetIdx !== null) {
          reorderRuleSet(dragRuleSetIdx, rsIdx);
          setDragRuleSetIdx(null);
        }
      }}
      onDragEnd={() => setDragRuleSetIdx(null)}
      onMouseEnter={() =>
        setHoveredRuleTargetGroupId(rs.target.kind === 'group' ? rs.target.groupId : null)
      }
      onMouseLeave={() => setHoveredRuleTargetGroupId(null)}
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-xs ${
        rs.enabled
          ? 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
          : 'border-slate-200 bg-slate-50 opacity-55 dark:border-slate-800 dark:bg-slate-800/30'
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {!readOnly && (
          <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-slate-300 dark:text-slate-600" />
        )}
        <span className="w-6 font-mono text-[10px] text-slate-400">#{globalIdx}</span>
        <span className="truncate font-medium text-slate-800 dark:text-slate-200">{rs.name}</span>
        <Badge tone="neutral">{CATEGORY_LABELS[rs.category] ?? rs.category}</Badge>
        {catEntry?.collection && (
          <span className="hidden text-[10px] text-slate-400 sm:inline">{catEntry.collection}</span>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <Select
          disabled={readOnly}
          value={serializeTargetRef(rs.target)}
          onChange={(e) => {
            const nextTarget = parseTargetRef(e.target.value);
            onChange({
              ...ir,
              ruleSets: ir.ruleSets.map((item) =>
                item.id === rs.id ? { ...item, target: nextTarget } : item,
              ),
            });
          }}
          className="h-7 w-40 text-[11px]"
        >
          {targetOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </Select>
        {!readOnly && (
          <>
            <Switch
              checked={rs.enabled}
              onChange={(v) =>
                onChange({
                  ...ir,
                  ruleSets: ir.ruleSets.map((item) =>
                    item.id === rs.id ? { ...item, enabled: v } : item,
                  ),
                })
              }
            />
            <button
              type="button"
              disabled={rsIdx === 0}
              onClick={() => reorderRuleSet(rsIdx, rsIdx - 1)}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
            >
              <ArrowUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={rsIdx >= ruleSetCount - 1}
              onClick={() => reorderRuleSet(rsIdx, rsIdx + 1)}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
            >
              <ArrowDown className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...ir,
                  ruleSets: ir.ruleSets.filter((item) => item.id !== rs.id),
                })
              }
              className="rounded p-1 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-950/60"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
