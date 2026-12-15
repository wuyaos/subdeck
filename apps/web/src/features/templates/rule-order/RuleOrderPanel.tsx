import type {
  CustomRule,
  CustomRuleType,
  RuleSetBinding,
  TargetRef,
  TemplateIRv1,
} from '@subdeck/shared';
import type { CatalogRuleSetEntry } from '@subdeck/shared/presets';
import { BookOpen, Plus, ShieldAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button, Card } from '@/components/ui/Primitives';
import {
  buildTargetOptions,
  CATEGORY_LABELS,
  parseTargetRef,
  serializeTargetRef,
  supportsNoResolve,
} from '../strategy-utils';
import { BatchRuleToolbar } from './components/BatchRuleToolbar';
import { CustomRuleQuickAddForm } from './components/CustomRuleQuickAddForm';
import { CustomRulesSection } from './components/CustomRulesSection';
import { RuleSetsSection } from './components/RuleSetsSection';
import { RuleTargetQuickSelect } from './components/RuleTargetQuickSelect';

export function RuleOrderPanel({
  ir,
  readOnly,
  catalogMap,
  onChange,
  onOpenCatalogModal,
}: {
  ir: TemplateIRv1;
  readOnly: boolean;
  catalogMap: Map<string, CatalogRuleSetEntry>;
  onChange: (next: TemplateIRv1) => void;
  onOpenCatalogModal: (target: TargetRef) => void;
}) {
  const [searchText, setSearchText] = useState('');
  const [targetFilter, setTargetFilter] = useState<string>('all');
  const [showAddCustom, setShowAddCustom] = useState(false);

  // Quick-add custom rule form
  const [newRuleType, setNewRuleType] = useState<CustomRuleType>('DOMAIN-SUFFIX');
  const [newRuleValue, setNewRuleValue] = useState('');
  const [newRulePosition, setNewRulePosition] = useState<'top' | 'before-final'>('top');
  const [newRuleTargetVal, setNewRuleTargetVal] = useState<string>(
    ir.groups[0] ? `group:${ir.groups[0].id}` : 'builtin:DIRECT',
  );
  const [newRuleNoResolve, setNewRuleNoResolve] = useState(true);

  // Drag state for rulesets
  const [dragRuleSetIdx, setDragRuleSetIdx] = useState<number | null>(null);

  const targetOptions = useMemo(() => buildTargetOptions(ir.groups), [ir.groups]);

  const topCustomRules = useMemo(
    () => ir.customRules.filter((r) => r.position === 'top'),
    [ir.customRules],
  );
  const beforeFinalCustomRules = useMemo(
    () => ir.customRules.filter((r) => r.position === 'before-final'),
    [ir.customRules],
  );

  const q = searchText.trim().toLowerCase();

  const matchesCustomRule = (r: CustomRule) => {
    if (targetFilter !== 'all' && serializeTargetRef(r.target) !== targetFilter) return false;
    if (
      q &&
      !r.value.toLowerCase().includes(q) &&
      !r.type.toLowerCase().includes(q) &&
      !(r.comment ?? '').toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  };

  const matchesRuleSet = (rs: RuleSetBinding) => {
    if (targetFilter !== 'all' && serializeTargetRef(rs.target) !== targetFilter) return false;
    if (
      q &&
      !rs.name.toLowerCase().includes(q) &&
      !rs.id.toLowerCase().includes(q) &&
      !(CATEGORY_LABELS[rs.category] ?? '').toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  };

  const reorderCustomRule = (
    position: 'top' | 'before-final',
    id: string,
    mode: 'up' | 'down' | 'top',
  ) => {
    if (readOnly) return;
    const subset = ir.customRules.filter((r) => r.position === position);
    const other = ir.customRules.filter((r) => r.position !== position);
    const idx = subset.findIndex((r) => r.id === id);
    if (idx < 0) return;
    const next = [...subset];
    const [item] = next.splice(idx, 1);
    if (mode === 'top') {
      next.unshift(item!);
    } else {
      const targetIdx = idx + (mode === 'up' ? -1 : 1);
      if (targetIdx < 0 || targetIdx >= subset.length) return;
      next.splice(targetIdx, 0, item!);
    }
    const merged = position === 'top' ? [...next, ...other] : [...other, ...next];
    onChange({ ...ir, customRules: merged });
  };

  const reorderRuleSet = (idx: number, mode: 'up' | 'down' | 'top') => {
    if (readOnly) return;
    const arr = [...ir.ruleSets];
    if (idx < 0 || idx >= arr.length) return;
    if (mode === 'top') {
      if (idx === 0) return;
      const [item] = arr.splice(idx, 1);
      arr.unshift(item!);
    } else {
      const nextIdx = idx + (mode === 'up' ? -1 : 1);
      if (nextIdx < 0 || nextIdx >= arr.length) return;
      const [item] = arr.splice(idx, 1);
      arr.splice(nextIdx, 0, item!);
    }
    onChange({ ...ir, ruleSets: arr });
  };

  const moveRuleSetToIndex = (fromIdx: number, toIdx: number) => {
    if (readOnly || fromIdx === toIdx) return;
    const arr = [...ir.ruleSets];
    const [item] = arr.splice(fromIdx, 1);
    if (!item) return;
    arr.splice(toIdx, 0, item);
    onChange({ ...ir, ruleSets: arr });
  };

  const handleCreateCustomRule = () => {
    if (readOnly || !newRuleValue.trim()) return;
    const target = parseTargetRef(newRuleTargetVal);
    const rule: CustomRule = {
      id: `cr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      enabled: true,
      position: newRulePosition,
      type: newRuleType,
      value: newRuleValue.trim(),
      target,
      noResolve: supportsNoResolve(newRuleType) ? newRuleNoResolve : undefined,
    };
    onChange({ ...ir, customRules: [rule, ...ir.customRules] });
    setNewRuleValue('');
    setShowAddCustom(false);
  };

  const defaultCatalogTarget: TargetRef = ir.groups[0]
    ? { kind: 'group', groupId: ir.groups[0].id }
    : { kind: 'builtin', target: 'DIRECT' };

  return (
    <Card className="space-y-5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            全局规则匹配顺序（自上而下依次命中）
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            置顶自定义规则 → 服务规则集（支持拖拽排序）→ 兜底前自定义规则 →
            最终兜底策略。新增规则默认插入顶部。
          </p>
        </div>

        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="xs"
              variant="outline"
              onClick={() => onOpenCatalogModal(defaultCatalogTarget)}
            >
              <BookOpen className="h-3.5 w-3.5" /> 从规则库添加
            </Button>
            <Button size="xs" onClick={() => setShowAddCustom((v) => !v)}>
              <Plus className="h-3.5 w-3.5" /> 添加自定义规则
            </Button>
          </div>
        )}
      </div>

      {/* Inline Add Custom Rule Form */}
      {showAddCustom && !readOnly && (
        <CustomRuleQuickAddForm
          newRuleType={newRuleType}
          setNewRuleType={setNewRuleType}
          newRuleValue={newRuleValue}
          setNewRuleValue={setNewRuleValue}
          newRuleTargetVal={newRuleTargetVal}
          setNewRuleTargetVal={setNewRuleTargetVal}
          newRulePosition={newRulePosition}
          setNewRulePosition={setNewRulePosition}
          newRuleNoResolve={newRuleNoResolve}
          setNewRuleNoResolve={setNewRuleNoResolve}
          targetOptions={targetOptions}
          onCreate={handleCreateCustomRule}
          onCancel={() => setShowAddCustom(false)}
        />
      )}

      <BatchRuleToolbar
        searchText={searchText}
        setSearchText={setSearchText}
        targetFilter={targetFilter}
        setTargetFilter={setTargetFilter}
        targetOptions={targetOptions}
      />

      {/* Section 1: Top Custom Rules */}
      <CustomRulesSection
        title="1. 置顶自定义规则"
        subtitle="最高优先级，早于所有规则集匹配"
        position="top"
        list={topCustomRules}
        baseOffset={0}
        readOnly={readOnly}
        ir={ir}
        onChange={onChange}
        targetOptions={targetOptions}
        matchesCustomRule={matchesCustomRule}
        reorderCustomRule={reorderCustomRule}
      />

      {/* Section 2: RuleSets */}
      <RuleSetsSection
        ir={ir}
        readOnly={readOnly}
        q={q}
        targetFilter={targetFilter}
        catalogMap={catalogMap}
        topCustomRules={topCustomRules}
        targetOptions={targetOptions}
        matchesRuleSet={matchesRuleSet}
        dragRuleSetIdx={dragRuleSetIdx}
        setDragRuleSetIdx={setDragRuleSetIdx}
        moveRuleSetToIndex={moveRuleSetToIndex}
        reorderRuleSet={reorderRuleSet}
        onChange={onChange}
      />

      {/* Section 3: Before-Final Custom Rules */}
      <CustomRulesSection
        title="3. 兜底前自定义规则"
        subtitle="所有规则集之后、最终兜底之前匹配"
        position="before-final"
        list={beforeFinalCustomRules}
        baseOffset={topCustomRules.length + ir.ruleSets.length}
        readOnly={readOnly}
        ir={ir}
        onChange={onChange}
        targetOptions={targetOptions}
        matchesCustomRule={matchesCustomRule}
        reorderCustomRule={reorderCustomRule}
      />

      {/* Section 4: Final Fallback */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/50 px-4 py-3 dark:border-indigo-800/60 dark:bg-indigo-950/35">
        <div className="flex items-center gap-2.5">
          <ShieldAlert className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              4. 最终兜底策略 (MATCH / Final)
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              以上全部规则均未命中时的默认出站策略
            </p>
          </div>
        </div>
        <div className="w-full sm:w-64">
          <RuleTargetQuickSelect
            disabled={readOnly}
            value={serializeTargetRef(ir.finalTarget)}
            onValueChange={(val) => onChange({ ...ir, finalTarget: parseTargetRef(val) })}
            options={targetOptions}
          />
        </div>
      </div>
    </Card>
  );
}
