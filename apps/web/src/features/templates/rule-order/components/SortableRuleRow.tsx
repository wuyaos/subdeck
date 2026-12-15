import type { RuleSetBinding, TemplateIRv1 } from '@subdeck/shared';
import type { CatalogRuleSetEntry } from '@subdeck/shared/presets';
import { ArrowDown, ArrowUp, GripVertical, Pin, Trash2 } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { Badge, Switch } from '@/components/ui/Primitives';
import { CATEGORY_LABELS, parseTargetRef, serializeTargetRef } from '../../strategy-utils';
import { RuleTargetQuickSelect } from './RuleTargetQuickSelect';

/** 服务规则集单行渲染（含原生 HTML5 拖拽手柄与排序按钮绑定），JSX 自 RuleOrderPanel 原样抽离。 */
export function SortableRuleRow({
  rs,
  idx,
  globalIdx,
  entry,
  readOnly,
  q,
  targetFilter,
  dragRuleSetIdx,
  setDragRuleSetIdx,
  moveRuleSetToIndex,
  reorderRuleSet,
  ir,
  onChange,
  targetOptions,
}: {
  rs: RuleSetBinding;
  idx: number;
  globalIdx: number;
  entry: CatalogRuleSetEntry | undefined;
  readOnly: boolean;
  q: string;
  targetFilter: string;
  dragRuleSetIdx: number | null;
  setDragRuleSetIdx: Dispatch<SetStateAction<number | null>>;
  moveRuleSetToIndex: (fromIdx: number, toIdx: number) => void;
  reorderRuleSet: (idx: number, mode: 'up' | 'down' | 'top') => void;
  ir: TemplateIRv1;
  onChange: (next: TemplateIRv1) => void;
  targetOptions: Array<{ value: string; label: string }>;
}) {
  return (
    <div
      draggable={!readOnly && !q && targetFilter === 'all'}
      onDragStart={() => setDragRuleSetIdx(idx)}
      onDragOver={(e) => {
        if (dragRuleSetIdx !== null) e.preventDefault();
      }}
      onDrop={() => {
        if (dragRuleSetIdx !== null) {
          moveRuleSetToIndex(dragRuleSetIdx, idx);
          setDragRuleSetIdx(null);
        }
      }}
      onDragEnd={() => setDragRuleSetIdx(null)}
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition-colors ${
        rs.enabled
          ? 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
          : 'border-slate-200/70 bg-slate-50 opacity-60 dark:border-slate-800 dark:bg-slate-900/50'
      }`}
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        {!readOnly && !q && targetFilter === 'all' && (
          <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-slate-400" />
        )}
        <span className="w-7 font-mono text-[11px] text-slate-400">#{globalIdx}</span>
        <Switch
          disabled={readOnly}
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
        <span className="truncate font-semibold text-slate-900 dark:text-slate-100">{rs.name}</span>
        <Badge tone="neutral">{CATEGORY_LABELS[rs.category] ?? rs.category}</Badge>
        {rs.sources.singbox || rs.sources.builtinGeo ? (
          <Badge tone="emerald">Sing-box 原生</Badge>
        ) : entry?.singboxApprox ? (
          <Badge tone="amber">Sing-box 近似</Badge>
        ) : (
          <Badge tone="neutral">仅 Mihomo</Badge>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <RuleTargetQuickSelect
          disabled={readOnly}
          value={serializeTargetRef(rs.target)}
          onValueChange={(val) =>
            onChange({
              ...ir,
              ruleSets: ir.ruleSets.map((item) =>
                item.id === rs.id ? { ...item, target: parseTargetRef(val) } : item,
              ),
            })
          }
          className="h-7 w-44 text-xs"
          options={targetOptions}
        />

        <Switch
          disabled={readOnly}
          checked={rs.noResolve}
          onChange={(v) =>
            onChange({
              ...ir,
              ruleSets: ir.ruleSets.map((item) =>
                item.id === rs.id ? { ...item, noResolve: v } : item,
              ),
            })
          }
          label="no-resolve"
        />

        {!readOnly && (
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              title="置顶"
              disabled={idx === 0}
              onClick={() => reorderRuleSet(idx, 'top')}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 disabled:opacity-30 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
            >
              <Pin className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="上移"
              disabled={idx === 0}
              onClick={() => reorderRuleSet(idx, 'up')}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="下移"
              disabled={idx === ir.ruleSets.length - 1}
              onClick={() => reorderRuleSet(idx, 'down')}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="移除"
              onClick={() =>
                onChange({
                  ...ir,
                  ruleSets: ir.ruleSets.filter((item) => item.id !== rs.id),
                })
              }
              className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
