import type { CustomRule, TemplateIRv1 } from '@subdeck/shared';
import { Trash2 } from 'lucide-react';
import { Badge, Select } from '@/components/ui/Primitives';
import { parseTargetRef, serializeTargetRef } from '../../strategy-utils';

interface BeforeFinalRuleRowProps {
  rule: CustomRule;
  globalIdx: number;
  label: string;
  readOnly: boolean;
  ir: TemplateIRv1;
  onChange: (next: TemplateIRv1) => void;
  targetOptions: { label: string; value: string }[];
  setHoveredRuleTargetGroupId: (v: string | null) => void;
}

export function BeforeFinalRuleRow(props: BeforeFinalRuleRowProps) {
  const {
    rule,
    globalIdx,
    label,
    readOnly,
    ir,
    onChange,
    targetOptions,
    setHoveredRuleTargetGroupId,
  } = props;
  return (
    <div
      onMouseEnter={() =>
        setHoveredRuleTargetGroupId(rule.target.kind === 'group' ? rule.target.groupId : null)
      }
      onMouseLeave={() => setHoveredRuleTargetGroupId(null)}
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-800/40"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span className="w-6 font-mono text-[10px] text-slate-400">#{globalIdx}</span>
        <Badge tone="sky">垫底</Badge>
        <span className="truncate font-mono text-[11px] font-medium text-slate-800 dark:text-slate-200">
          {label}
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        <Select
          disabled={readOnly}
          value={serializeTargetRef(rule.target)}
          onChange={(e) => {
            const nextTarget = parseTargetRef(e.target.value);
            onChange({
              ...ir,
              customRules: ir.customRules.map((r) =>
                r.id === rule.id ? { ...r, target: nextTarget } : r,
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
          <button
            type="button"
            onClick={() =>
              onChange({
                ...ir,
                customRules: ir.customRules.filter((r) => r.id !== rule.id),
              })
            }
            className="rounded p-1 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-950/60"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  );
}
