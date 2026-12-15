import type { CustomRule, TemplateIRv1 } from '@subdeck/shared';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { Badge, Select, Switch } from '@/components/ui/Primitives';
import { parseTargetRef, serializeTargetRef } from '../../strategy-utils';

interface TopCustomRuleRowProps {
  rule: CustomRule;
  idx: number;
  label: string;
  readOnly: boolean;
  ir: TemplateIRv1;
  onChange: (next: TemplateIRv1) => void;
  targetOptions: { label: string; value: string }[];
  reorderCustomRule: (position: 'top' | 'before-final', ruleId: string, delta: -1 | 1) => void;
  topCount: number;
  setHoveredRuleTargetGroupId: (v: string | null) => void;
}

export function TopCustomRuleRow(props: TopCustomRuleRowProps) {
  const {
    rule,
    idx,
    label,
    readOnly,
    ir,
    onChange,
    targetOptions,
    reorderCustomRule,
    topCount,
    setHoveredRuleTargetGroupId,
  } = props;
  return (
    <div
      onMouseEnter={() =>
        setHoveredRuleTargetGroupId(rule.target.kind === 'group' ? rule.target.groupId : null)
      }
      onMouseLeave={() => setHoveredRuleTargetGroupId(null)}
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-xs ${
        rule.enabled
          ? 'border-amber-200/80 bg-amber-50/35 dark:border-amber-800/40 dark:bg-amber-950/15'
          : 'border-slate-200 bg-slate-50 opacity-55 dark:border-slate-800 dark:bg-slate-800/30'
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span className="w-6 font-mono text-[10px] text-slate-400">#{idx + 1}</span>
        <Badge tone="amber">置顶</Badge>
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
          <>
            <Switch
              checked={rule.enabled}
              onChange={(v) =>
                onChange({
                  ...ir,
                  customRules: ir.customRules.map((r) =>
                    r.id === rule.id ? { ...r, enabled: v } : r,
                  ),
                })
              }
            />
            <button
              type="button"
              disabled={idx === 0}
              onClick={() => reorderCustomRule('top', rule.id, -1)}
              className="rounded p-1 text-slate-400 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-700"
            >
              <ArrowUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={idx >= topCount - 1}
              onClick={() => reorderCustomRule('top', rule.id, 1)}
              className="rounded p-1 text-slate-400 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-700"
            >
              <ArrowDown className="h-3 w-3" />
            </button>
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
          </>
        )}
      </div>
    </div>
  );
}
