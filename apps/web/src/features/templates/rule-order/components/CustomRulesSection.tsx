import type { CustomRule, CustomRuleType, TemplateIRv1 } from '@subdeck/shared';
import { ArrowDown, ArrowUp, Pin, Trash2 } from 'lucide-react';
import { Badge, Input, Select, Switch } from '@/components/ui/Primitives';
import { CUSTOM_RULE_TYPES, parseTargetRef, serializeTargetRef } from '../../strategy-utils';
import { RuleTargetQuickSelect } from './RuleTargetQuickSelect';

/** 自定义规则区段（标题 + 空态 + 行列表），由 renderCustomSection 原样转为组件。 */
export function CustomRulesSection({
  title,
  subtitle,
  position,
  list,
  baseOffset,
  readOnly,
  ir,
  onChange,
  targetOptions,
  matchesCustomRule,
  reorderCustomRule,
}: {
  title: string;
  subtitle: string;
  position: 'top' | 'before-final';
  list: readonly CustomRule[];
  baseOffset: number;
  readOnly: boolean;
  ir: TemplateIRv1;
  onChange: (next: TemplateIRv1) => void;
  targetOptions: Array<{ value: string; label: string }>;
  matchesCustomRule: (r: CustomRule) => boolean;
  reorderCustomRule: (
    position: 'top' | 'before-final',
    id: string,
    mode: 'up' | 'down' | 'top',
  ) => void;
}) {
  const visible = list.filter(matchesCustomRule);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div>
          <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            {title} ({list.length})
          </h4>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 px-4 py-3 text-xs text-slate-400 dark:border-slate-700">
          {list.length === 0 ? '暂无此区段的自定义规则' : '当前筛选条件下无匹配规则'}
        </div>
      ) : (
        <div className="space-y-1.5">
          {visible.map((rule) => {
            const posInSubset = list.findIndex((x) => x.id === rule.id);
            const globalIdx = baseOffset + posInSubset + 1;
            return (
              <div
                key={rule.id}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition-colors ${
                  rule.enabled
                    ? 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                    : 'border-slate-200/70 bg-slate-50 opacity-60 dark:border-slate-800 dark:bg-slate-900/50'
                }`}
              >
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <span className="w-7 font-mono text-[11px] text-slate-400">#{globalIdx}</span>
                  <Switch
                    disabled={readOnly}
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
                  <Badge tone={position === 'top' ? 'indigo' : 'amber'}>
                    {position === 'top' ? '置顶自定义' : '兜底前自定义'}
                  </Badge>
                  <Select
                    disabled={readOnly}
                    value={rule.type}
                    onChange={(e) =>
                      onChange({
                        ...ir,
                        customRules: ir.customRules.map((r) =>
                          r.id === rule.id ? { ...r, type: e.target.value as CustomRuleType } : r,
                        ),
                      })
                    }
                    className="h-7 w-36 font-mono text-xs"
                  >
                    {CUSTOM_RULE_TYPES.map((rt) => (
                      <option key={rt} value={rt}>
                        {rt}
                      </option>
                    ))}
                  </Select>
                  <Input
                    disabled={readOnly}
                    value={rule.value}
                    onChange={(e) =>
                      onChange({
                        ...ir,
                        customRules: ir.customRules.map((r) =>
                          r.id === rule.id ? { ...r, value: e.target.value } : r,
                        ),
                      })
                    }
                    className="h-7 min-w-[140px] flex-1 font-mono text-xs"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Select
                    disabled={readOnly}
                    value={rule.position}
                    onChange={(e) =>
                      onChange({
                        ...ir,
                        customRules: ir.customRules.map((r) =>
                          r.id === rule.id
                            ? { ...r, position: e.target.value as 'top' | 'before-final' }
                            : r,
                        ),
                      })
                    }
                    className="h-7 w-24 text-xs"
                  >
                    <option value="top">置顶段</option>
                    <option value="before-final">兜底前</option>
                  </Select>

                  <RuleTargetQuickSelect
                    disabled={readOnly}
                    value={serializeTargetRef(rule.target)}
                    onValueChange={(val) =>
                      onChange({
                        ...ir,
                        customRules: ir.customRules.map((r) =>
                          r.id === rule.id ? { ...r, target: parseTargetRef(val) } : r,
                        ),
                      })
                    }
                    className="h-7 w-44 text-xs"
                    options={targetOptions}
                  />

                  {!readOnly && (
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        title="置顶"
                        disabled={posInSubset === 0}
                        onClick={() => reorderCustomRule(position, rule.id, 'top')}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 disabled:opacity-30 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
                      >
                        <Pin className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="上移"
                        disabled={posInSubset === 0}
                        onClick={() => reorderCustomRule(position, rule.id, 'up')}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="下移"
                        disabled={posInSubset === list.length - 1}
                        onClick={() => reorderCustomRule(position, rule.id, 'down')}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="删除"
                        onClick={() =>
                          onChange({
                            ...ir,
                            customRules: ir.customRules.filter((r) => r.id !== rule.id),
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
          })}
        </div>
      )}
    </div>
  );
}
