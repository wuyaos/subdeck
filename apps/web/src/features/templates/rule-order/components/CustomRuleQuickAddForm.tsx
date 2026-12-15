import type { CustomRuleType } from '@subdeck/shared';
import { Button, Input, Select, Switch } from '@/components/ui/Primitives';
import {
  CUSTOM_RULE_PLACEHOLDERS,
  CUSTOM_RULE_TYPES,
  supportsNoResolve,
} from '../../strategy-utils';
import { RuleTargetQuickSelect } from './RuleTargetQuickSelect';

/** 快速添加自定义规则的内联表单，JSX 自 RuleOrderPanel 原样抽离（外层 showAddCustom && !readOnly 条件留在父组件）。 */
export function CustomRuleQuickAddForm({
  newRuleType,
  setNewRuleType,
  newRuleValue,
  setNewRuleValue,
  newRuleTargetVal,
  setNewRuleTargetVal,
  newRulePosition,
  setNewRulePosition,
  newRuleNoResolve,
  setNewRuleNoResolve,
  targetOptions,
  onCreate,
  onCancel,
}: {
  newRuleType: CustomRuleType;
  setNewRuleType: (value: CustomRuleType) => void;
  newRuleValue: string;
  setNewRuleValue: (value: string) => void;
  newRuleTargetVal: string;
  setNewRuleTargetVal: (value: string) => void;
  newRulePosition: 'top' | 'before-final';
  setNewRulePosition: (value: 'top' | 'before-final') => void;
  newRuleNoResolve: boolean;
  setNewRuleNoResolve: (value: boolean) => void;
  targetOptions: Array<{ value: string; label: string }>;
  onCreate: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 dark:border-indigo-800/60 dark:bg-indigo-950/30">
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
        <div className="sm:col-span-3">
          <Select
            value={newRuleType}
            onChange={(e) => setNewRuleType(e.target.value as CustomRuleType)}
            className="h-8 font-mono text-xs"
          >
            {CUSTOM_RULE_TYPES.map((rt) => (
              <option key={rt} value={rt}>
                {rt}
              </option>
            ))}
          </Select>
        </div>
        <div className="sm:col-span-4">
          <Input
            value={newRuleValue}
            onChange={(e) => setNewRuleValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onCreate();
              }
            }}
            placeholder={CUSTOM_RULE_PLACEHOLDERS[newRuleType]}
            className="h-8 font-mono text-xs"
          />
        </div>
        <div className="sm:col-span-3">
          <RuleTargetQuickSelect
            value={newRuleTargetVal}
            onValueChange={(val) => setNewRuleTargetVal(val)}
            className="h-8 text-xs"
            options={targetOptions}
          />
        </div>
        <div className="sm:col-span-2">
          <Select
            value={newRulePosition}
            onChange={(e) => setNewRulePosition(e.target.value as 'top' | 'before-final')}
            className="h-8 text-xs"
          >
            <option value="top">置顶段</option>
            <option value="before-final">兜底前</option>
          </Select>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {supportsNoResolve(newRuleType) ? (
          <Switch
            checked={newRuleNoResolve}
            onChange={setNewRuleNoResolve}
            label="IP 规则启用 no-resolve（跳过 DNS 解析）"
          />
        ) : (
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            新规则将插入所选区段的最顶部
          </span>
        )}
        <div className="flex items-center gap-2">
          <Button size="xs" variant="outline" onClick={onCancel}>
            取消
          </Button>
          <Button size="xs" disabled={!newRuleValue.trim()} onClick={onCreate}>
            确认添加并置顶
          </Button>
        </div>
      </div>
    </div>
  );
}
