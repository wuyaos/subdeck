import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  GripVertical,
  Pin,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type {
  CustomRule,
  CustomRuleType,
  RuleSetBinding,
  TargetRef,
  TemplateIRv1,
} from '@subdeck/shared';
import type { CatalogRuleSetEntry } from '@subdeck/shared/presets';
import { Badge, Button, Card, Input, Select, Switch } from '@/components/ui/Primitives';
import {
  buildTargetOptions,
  CATEGORY_LABELS,
  CUSTOM_RULE_PLACEHOLDERS,
  CUSTOM_RULE_TYPES,
  parseTargetRef,
  serializeTargetRef,
  supportsNoResolve,
} from './strategy-utils';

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

  const renderCustomSection = (
    title: string,
    subtitle: string,
    position: 'top' | 'before-final',
    list: readonly CustomRule[],
    baseOffset: number,
  ) => {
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
                            r.id === rule.id
                              ? { ...r, type: e.target.value as CustomRuleType }
                              : r,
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

                    <Select
                      disabled={readOnly}
                      value={serializeTargetRef(rule.target)}
                      onChange={(e) =>
                        onChange({
                          ...ir,
                          customRules: ir.customRules.map((r) =>
                            r.id === rule.id
                              ? { ...r, target: parseTargetRef(e.target.value) }
                              : r,
                          ),
                        })
                      }
                      className="h-7 w-44 text-xs"
                    >
                      {targetOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>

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
  };

  return (
    <Card className="space-y-5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            全局规则匹配顺序（自上而下依次命中）
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            置顶自定义规则 → 服务规则集（支持拖拽排序）→ 兜底前自定义规则 → 最终兜底策略。新增规则默认插入顶部。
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
                    handleCreateCustomRule();
                  }
                }}
                placeholder={CUSTOM_RULE_PLACEHOLDERS[newRuleType]}
                className="h-8 font-mono text-xs"
              />
            </div>
            <div className="sm:col-span-3">
              <Select
                value={newRuleTargetVal}
                onChange={(e) => setNewRuleTargetVal(e.target.value)}
                className="h-8 text-xs"
              >
                {targetOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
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
              <Button size="xs" variant="outline" onClick={() => setShowAddCustom(false)}>
                取消
              </Button>
              <Button size="xs" disabled={!newRuleValue.trim()} onClick={handleCreateCustomRule}>
                确认添加并置顶
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Search & Target Filter */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <Input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="搜索规则集名称、域名或 IP..."
            className="pl-9"
          />
        </div>
        <Select
          value={targetFilter}
          onChange={(e) => setTargetFilter(e.target.value)}
          className="w-56"
        >
          <option value="all">全部目标策略</option>
          {targetOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </Select>
      </div>

      {/* Section 1: Top Custom Rules */}
      {renderCustomSection(
        '1. 置顶自定义规则',
        '最高优先级，早于所有规则集匹配',
        'top',
        topCustomRules,
        0,
      )}

      {/* Section 2: RuleSets */}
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
                <div
                  key={rs.id}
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
                    <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                      {rs.name}
                    </span>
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
                    <Select
                      disabled={readOnly}
                      value={serializeTargetRef(rs.target)}
                      onChange={(e) =>
                        onChange({
                          ...ir,
                          ruleSets: ir.ruleSets.map((item) =>
                            item.id === rs.id
                              ? { ...item, target: parseTargetRef(e.target.value) }
                              : item,
                          ),
                        })
                      }
                      className="h-7 w-44 text-xs"
                    >
                      {targetOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>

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
            })}
          </div>
        )}
      </div>

      {/* Section 3: Before-Final Custom Rules */}
      {renderCustomSection(
        '3. 兜底前自定义规则',
        '所有规则集之后、最终兜底之前匹配',
        'before-final',
        beforeFinalCustomRules,
        topCustomRules.length + ir.ruleSets.length,
      )}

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
          <Select
            disabled={readOnly}
            value={serializeTargetRef(ir.finalTarget)}
            onChange={(e) => onChange({ ...ir, finalTarget: parseTargetRef(e.target.value) })}
          >
            {targetOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        </div>
      </div>
    </Card>
  );
}
