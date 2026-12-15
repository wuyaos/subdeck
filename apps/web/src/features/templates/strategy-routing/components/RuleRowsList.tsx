import type { CatalogRuleSetEntry, TargetRef, TemplateIRv1 } from '@subdeck/shared';
import { Lock } from 'lucide-react';
import { Select } from '@/components/ui/Primitives';
import { parseTargetRef, serializeTargetRef } from '../../strategy-utils';
import { BeforeFinalRuleRow } from './BeforeFinalRuleRow';
import { RuleSetRow } from './RuleSetRow';
import { TopCustomRuleRow } from './TopCustomRuleRow';

interface RuleRowsListProps {
  ir: TemplateIRv1;
  onChange: (next: TemplateIRv1) => void;
  readOnly: boolean;
  topCustomRules: TemplateIRv1['customRules'];
  beforeFinalCustomRules: TemplateIRv1['customRules'];
  targetOptions: { label: string; value: string }[];
  catalogMap: Map<string, CatalogRuleSetEntry>;
  matchesRuleSearchAndFilter: (label: string, target: TargetRef) => boolean;
  reorderCustomRule: (position: 'top' | 'before-final', ruleId: string, delta: -1 | 1) => void;
  reorderRuleSet: (fromIdx: number, toIdx: number) => void;
  dragRuleSetIdx: number | null;
  setDragRuleSetIdx: (v: number | null) => void;
  setHoveredRuleTargetGroupId: (v: string | null) => void;
}

export function RuleRowsList(props: RuleRowsListProps) {
  const {
    ir,
    onChange,
    readOnly,
    topCustomRules,
    beforeFinalCustomRules,
    targetOptions,
    catalogMap,
    matchesRuleSearchAndFilter,
    reorderCustomRule,
    reorderRuleSet,
    dragRuleSetIdx,
    setDragRuleSetIdx,
    setHoveredRuleTargetGroupId,
  } = props;
  return (
    <div className="max-h-[32rem] space-y-1.5 overflow-y-auto pr-1">
      {/* Top Custom Rules */}
      {topCustomRules.map((rule, idx) => {
        const label = `${rule.type},${rule.value}`;
        if (!matchesRuleSearchAndFilter(label, rule.target)) return null;
        return (
          <TopCustomRuleRow
            key={rule.id}
            rule={rule}
            idx={idx}
            label={label}
            readOnly={readOnly}
            ir={ir}
            onChange={onChange}
            targetOptions={targetOptions}
            reorderCustomRule={reorderCustomRule}
            topCount={topCustomRules.length}
            setHoveredRuleTargetGroupId={setHoveredRuleTargetGroupId}
          />
        );
      })}

      {/* RuleSets */}
      {ir.ruleSets.map((rs, rsIdx) => {
        if (!matchesRuleSearchAndFilter(`${rs.name} ${rs.id}`, rs.target)) return null;
        const catEntry = catalogMap.get(rs.catalogId ?? rs.id);
        const globalIdx = topCustomRules.length + rsIdx + 1;
        return (
          <RuleSetRow
            key={rs.id}
            rs={rs}
            rsIdx={rsIdx}
            catEntry={catEntry}
            globalIdx={globalIdx}
            readOnly={readOnly}
            ir={ir}
            onChange={onChange}
            targetOptions={targetOptions}
            reorderRuleSet={reorderRuleSet}
            ruleSetCount={ir.ruleSets.length}
            dragRuleSetIdx={dragRuleSetIdx}
            setDragRuleSetIdx={setDragRuleSetIdx}
            setHoveredRuleTargetGroupId={setHoveredRuleTargetGroupId}
          />
        );
      })}

      {/* Before-final Custom Rules */}
      {beforeFinalCustomRules.map((rule, idx) => {
        const label = `${rule.type},${rule.value}`;
        if (!matchesRuleSearchAndFilter(label, rule.target)) return null;
        const globalIdx = topCustomRules.length + ir.ruleSets.length + idx + 1;
        return (
          <BeforeFinalRuleRow
            key={rule.id}
            rule={rule}
            globalIdx={globalIdx}
            label={label}
            readOnly={readOnly}
            ir={ir}
            onChange={onChange}
            targetOptions={targetOptions}
            setHoveredRuleTargetGroupId={setHoveredRuleTargetGroupId}
          />
        );
      })}

      {/* Locked MATCH Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/40 px-3 py-2 text-xs dark:border-indigo-800 dark:bg-indigo-950/20">
        <div className="flex items-center gap-2">
          <Lock className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
          <span className="font-semibold text-slate-800 dark:text-slate-100">
            MATCH (兜底规则，锁定在最后一行)
          </span>
        </div>
        <Select
          disabled={readOnly}
          value={serializeTargetRef(ir.finalTarget)}
          onChange={(e) => onChange({ ...ir, finalTarget: parseTargetRef(e.target.value) })}
          className="h-7 w-44 text-[11px]"
        >
          {targetOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </Select>
      </div>
    </div>
  );
}
