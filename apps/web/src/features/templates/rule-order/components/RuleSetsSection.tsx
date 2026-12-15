import type { CustomRule, RuleSetBinding, TemplateIRv1 } from '@subdeck/shared';
import type { CatalogRuleSetEntry } from '@subdeck/shared/presets';
import type { Dispatch, SetStateAction } from 'react';
import { SortableRuleRow } from './SortableRuleRow';

/** 服务规则集区段（标题 + 空态 + 过滤列表），JSX 自 RuleOrderPanel 原样抽离。 */
export function RuleSetsSection({
  ir,
  readOnly,
  q,
  targetFilter,
  catalogMap,
  topCustomRules,
  targetOptions,
  matchesRuleSet,
  dragRuleSetIdx,
  setDragRuleSetIdx,
  moveRuleSetToIndex,
  reorderRuleSet,
  onChange,
}: {
  ir: TemplateIRv1;
  readOnly: boolean;
  q: string;
  targetFilter: string;
  catalogMap: Map<string, CatalogRuleSetEntry>;
  topCustomRules: readonly CustomRule[];
  targetOptions: Array<{ value: string; label: string }>;
  matchesRuleSet: (rs: RuleSetBinding) => boolean;
  dragRuleSetIdx: number | null;
  setDragRuleSetIdx: Dispatch<SetStateAction<number | null>>;
  moveRuleSetToIndex: (fromIdx: number, toIdx: number) => void;
  reorderRuleSet: (idx: number, mode: 'up' | 'down' | 'top') => void;
  onChange: (next: TemplateIRv1) => void;
}) {
  return (
    <div className="space-y-2">
      <div>
        <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
          2. 服务规则集 ({ir.ruleSets.filter((r) => r.enabled).length}/{ir.ruleSets.length} 已启用)
        </h4>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          按顺序匹配服务规则集，可拖拽左侧手柄或使用置顶与上下箭头调整优先级
        </p>
      </div>

      {ir.ruleSets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-400 dark:border-slate-700">
          暂无服务规则集，点击右上角「从规则库添加」快速勾选
        </div>
      ) : (
        <div className="space-y-1.5">
          {ir.ruleSets.map((rs, idx) => {
            if (!matchesRuleSet(rs)) return null;
            const entry = rs.catalogId ? catalogMap.get(rs.catalogId) : undefined;
            const globalIdx = topCustomRules.length + idx + 1;
            return (
              <SortableRuleRow
                key={rs.id}
                rs={rs}
                idx={idx}
                globalIdx={globalIdx}
                entry={entry}
                readOnly={readOnly}
                q={q}
                targetFilter={targetFilter}
                dragRuleSetIdx={dragRuleSetIdx}
                setDragRuleSetIdx={setDragRuleSetIdx}
                moveRuleSetToIndex={moveRuleSetToIndex}
                reorderRuleSet={reorderRuleSet}
                ir={ir}
                onChange={onChange}
                targetOptions={targetOptions}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
