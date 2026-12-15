import type { CustomRuleType, TargetRef, TemplateIRv1 } from '@subdeck/shared';
import { ChevronDown, ChevronRight, ListOrdered, Plus } from 'lucide-react';
import { Badge, Button, Input, Select, Switch } from '@/components/ui/Primitives';
import {
  CUSTOM_RULE_PLACEHOLDERS,
  CUSTOM_RULE_TYPES,
  supportsNoResolve,
} from '../../strategy-utils';
import type { StrategyRoutingState } from '../hooks/useStrategyRoutingState';
import { RuleRowsList } from './RuleRowsList';

interface RuleFlowSectionProps {
  state: StrategyRoutingState;
  ir: TemplateIRv1;
  onChange: (next: TemplateIRv1) => void;
  readOnly: boolean;
  matchesRuleSearchAndFilter: (label: string, target: TargetRef) => boolean;
  openCustomRuleEditor: () => void;
  addCustomRule: () => void;
  reorderCustomRule: (position: 'top' | 'before-final', ruleId: string, delta: -1 | 1) => void;
  reorderRuleSet: (fromIdx: number, toIdx: number) => void;
}

export function RuleFlowSection({
  state,
  ir,
  onChange,
  readOnly,
  matchesRuleSearchAndFilter,
  openCustomRuleEditor,
  addCustomRule,
  reorderCustomRule,
  reorderRuleSet,
}: RuleFlowSectionProps) {
  const {
    expandedSections,
    setExpandedSections,
    activeTargetGroupIdForFilter,
    filterRulesBySelected,
    setFilterRulesBySelected,
    showAddCustomRule,
    setShowAddCustomRule,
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
    topCustomRules,
    beforeFinalCustomRules,
    catalogMap,
    dragRuleSetIdx,
    setDragRuleSetIdx,
    setHoveredRuleTargetGroupId,
  } = state;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      {/* 3. Routing Rule Flow */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
        <button
          type="button"
          onClick={() => setExpandedSections((prev) => ({ ...prev, rules: !prev.rules }))}
          className="flex min-w-0 cursor-pointer items-center gap-2 text-left"
        >
          {expandedSections.rules ? (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronRight className="h-4 w-4 text-slate-400" />
          )}
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
            <ListOrdered className="h-3.5 w-3.5" />
          </span>
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            分流规则流 (自上而下匹配，可改目标组与排序)
          </span>
          <Badge tone="emerald">{ir.customRules.length + ir.ruleSets.length}</Badge>
        </button>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeTargetGroupIdForFilter && (
            <button
              type="button"
              onClick={() => setFilterRulesBySelected((v) => !v)}
              className={`cursor-pointer rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                filterRulesBySelected
                  ? 'border-indigo-500 bg-indigo-600 text-white'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {filterRulesBySelected ? '显示全部规则' : '仅看选中组规则'}
            </button>
          )}
          {!readOnly && (
            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                if (!expandedSections.rules) {
                  openCustomRuleEditor();
                } else {
                  setShowAddCustomRule((v) => !v);
                }
              }}
            >
              <Plus className="h-3 w-3" /> 自定义分流规则
            </Button>
          )}
        </div>
      </div>

      {expandedSections.rules && (
        <div className="space-y-2.5 border-t border-slate-100 p-3 dark:border-slate-800">
          <div
            id="custom-rules-editor"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-800/40"
          >
            <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                自定义分流规则 ({ir.customRules.length}) / 规则集 ({ir.ruleSets.length})
              </span>
              <span className="text-slate-400 dark:text-slate-500">
                支持 DOMAIN-SUFFIX、IP-CIDR、GEOIP、PROCESS-NAME 等单条规则
              </span>
            </div>
            {!readOnly && !showAddCustomRule && (
              <button
                type="button"
                onClick={() => openCustomRuleEditor()}
                className="cursor-pointer font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                + 立即添加
              </button>
            )}
          </div>

          {/* Inline Quick Custom Rule Form */}
          {showAddCustomRule && !readOnly && (
            <div className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/40 p-2.5 dark:border-indigo-800/60 dark:bg-indigo-950/25">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <Select
                  value={newRuleType}
                  onChange={(e) => setNewRuleType(e.target.value as CustomRuleType)}
                  className="h-8 text-xs sm:col-span-3"
                >
                  {CUSTOM_RULE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Select>
                <Input
                  value={newRuleValue}
                  onChange={(e) => setNewRuleValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomRule();
                    }
                  }}
                  placeholder={CUSTOM_RULE_PLACEHOLDERS[newRuleType]}
                  className="h-8 font-mono text-xs sm:col-span-4"
                />
                <Select
                  value={newRuleTargetVal}
                  onChange={(e) => setNewRuleTargetVal(e.target.value)}
                  className="h-8 text-xs sm:col-span-3"
                >
                  {targetOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
                <div className="flex items-center justify-end gap-1.5 sm:col-span-2">
                  <Select
                    value={newRulePosition}
                    onChange={(e) => setNewRulePosition(e.target.value as 'top' | 'before-final')}
                    className="h-8 w-20 text-[11px]"
                  >
                    <option value="top">置顶</option>
                    <option value="before-final">垫底</option>
                  </Select>
                  <Button size="xs" disabled={!newRuleValue.trim()} onClick={addCustomRule}>
                    添加
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  示例:{' '}
                  <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-indigo-700 dark:bg-slate-900 dark:text-indigo-300">
                    {newRuleType},{CUSTOM_RULE_PLACEHOLDERS[newRuleType].replace(/^例如\s*/, '')}
                  </code>{' '}
                  (置顶规则优先生效，垫底规则紧邻 MATCH 之前生效)
                </span>
                {supportsNoResolve(newRuleType) && (
                  <Switch
                    checked={newRuleNoResolve}
                    onChange={setNewRuleNoResolve}
                    label="no-resolve (跳过本地 DNS 解析)"
                  />
                )}
              </div>
            </div>
          )}
          <RuleRowsList
            ir={ir}
            onChange={onChange}
            readOnly={readOnly}
            topCustomRules={topCustomRules}
            beforeFinalCustomRules={beforeFinalCustomRules}
            targetOptions={targetOptions}
            catalogMap={catalogMap}
            matchesRuleSearchAndFilter={matchesRuleSearchAndFilter}
            reorderCustomRule={reorderCustomRule}
            reorderRuleSet={reorderRuleSet}
            dragRuleSetIdx={dragRuleSetIdx}
            setDragRuleSetIdx={setDragRuleSetIdx}
            setHoveredRuleTargetGroupId={setHoveredRuleTargetGroupId}
          />
        </div>
      )}
    </section>
  );
}
