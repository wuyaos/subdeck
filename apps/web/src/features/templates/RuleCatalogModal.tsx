import { useMemo, useState } from 'react';
import { ArrowRightLeft, Check, LayoutGrid, LayoutList, Plus, Search, Trash2 } from 'lucide-react';
import type {
  ProxyGroupSpec,
  RelayGroupSpec,
  RuleSetBinding,
  RuleSetCategory,
  TargetRef,
} from '@subdeck/shared';
import {
  toRuleSetBinding,
  type CatalogCollection,
  type CatalogRuleSetEntry,
} from '@subdeck/shared/presets';
import { Badge, Button, Input, Modal, Select } from '@/components/ui/Primitives';
import { CATEGORY_LABELS, formatTargetName, targetsEqual } from './strategy-utils';

export function RuleCatalogModal({
  open,
  onClose,
  catalogEntries,
  boundRuleSets,
  groups,
  relayGroups = [],
  defaultTarget,
  readOnly,
  onAddRuleSet,
  onRetargetRuleSet,
  onRemoveRuleSet,
}: {
  open: boolean;
  onClose: () => void;
  catalogEntries: readonly CatalogRuleSetEntry[];
  boundRuleSets: readonly RuleSetBinding[];
  groups: readonly ProxyGroupSpec[];
  relayGroups?: readonly RelayGroupSpec[];
  defaultTarget: TargetRef;
  readOnly: boolean;
  onAddRuleSet: (binding: RuleSetBinding) => void;
  onRetargetRuleSet: (ruleSetId: string, target: TargetRef) => void;
  onRemoveRuleSet: (ruleSetId: string) => void;
}) {
  const [searchText, setSearchText] = useState('');
  const [collectionFilter, setCollectionFilter] = useState<'all' | CatalogCollection>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | RuleSetCategory>('all');
  const [viewMode, setViewMode] = useState<'list' | 'card'>('list');

  const boundByCatalogId = useMemo(() => {
    const map = new Map<string, RuleSetBinding>();
    for (const rs of boundRuleSets) {
      map.set(rs.catalogId ?? rs.id, rs);
    }
    return map;
  }, [boundRuleSets]);

  const filteredCatalog = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return catalogEntries.filter((entry) => {
      if (collectionFilter !== 'all' && entry.collection !== collectionFilter) return false;
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false;
      if (
        q &&
        !entry.name.toLowerCase().includes(q) &&
        !entry.description.toLowerCase().includes(q) &&
        !entry.id.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [catalogEntries, collectionFilter, categoryFilter, searchText]);

  const targetDisplayName = formatTargetName(defaultTarget, groups, relayGroups);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="从规则库添加服务规则"
      subtitle={`新添加的规则将自动置顶，并指向「${targetDisplayName}」`}
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <Input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="搜索规则名称或 ID，如 OpenAI、Telegram、Emby、Netflix..."
              className="pl-9"
            />
          </div>
          <Select
            value={collectionFilter}
            onChange={(e) => setCollectionFilter(e.target.value as 'all' | CatalogCollection)}
            className="w-36"
          >
            <option value="all">全部来源库</option>
            <option value="openclash">OpenClash</option>
            <option value="youko">Youko 规则</option>
            <option value="metacubex">MetaCubeX</option>
          </Select>
          <Select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | RuleSetCategory)}
            className="w-36"
          >
            <option value="all">全部分类</option>
            {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            共 {filteredCatalog.length} 条
          </span>
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                viewMode === 'list'
                  ? 'bg-white text-indigo-600 shadow-2xs dark:bg-slate-900 dark:text-indigo-400'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <LayoutList className="h-3.5 w-3.5" /> 列表
            </button>
            <button
              type="button"
              onClick={() => setViewMode('card')}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                viewMode === 'card'
                  ? 'bg-white text-indigo-600 shadow-2xs dark:bg-slate-900 dark:text-indigo-400'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" /> 卡片
            </button>
          </div>
        </div>

        <div
          className={
            viewMode === 'list'
              ? 'max-h-[56vh] space-y-1.5 overflow-y-auto pr-1'
              : 'grid max-h-[56vh] grid-cols-1 gap-2.5 overflow-y-auto pr-1 md:grid-cols-2 lg:grid-cols-3'
          }
        >
          {filteredCatalog.length === 0 ? (
            <div className="col-span-full rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-400 dark:border-slate-700">
              未找到匹配的规则集，请尝试更换关键词或筛选条件
            </div>
          ) : (
            filteredCatalog.map((entry) => {
              const existing = boundByCatalogId.get(entry.id);
              const targetsCurrent = existing ? targetsEqual(existing.target, defaultTarget) : false;

              const actionControls = !existing ? (
                <Button
                  size="xs"
                  disabled={readOnly}
                  onClick={() => onAddRuleSet(toRuleSetBinding(entry, defaultTarget))}
                >
                  <Plus className="h-3 w-3" /> 添加并置顶
                </Button>
              ) : targetsCurrent ? (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={readOnly}
                  onClick={() => onRemoveRuleSet(existing.id)}
                >
                  <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" /> 已指向此组 (移除)
                </Button>
              ) : (
                <>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={readOnly}
                    onClick={() => onRetargetRuleSet(existing.id, defaultTarget)}
                  >
                    <ArrowRightLeft className="h-3 w-3" /> 改指此组
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={readOnly}
                    title="从模板移除"
                    onClick={() => onRemoveRuleSet(existing.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                  </Button>
                </>
              );

              if (viewMode === 'list') {
                return (
                  <div
                    key={entry.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors ${
                      targetsCurrent
                        ? 'border-indigo-300 bg-indigo-50/50 dark:border-indigo-700 dark:bg-indigo-950/35'
                        : existing
                          ? 'border-slate-200 bg-slate-50/60 dark:border-slate-700 dark:bg-slate-800/40'
                          : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {entry.name}
                        </span>
                        <Badge tone="neutral">{entry.collection}</Badge>
                        <Badge tone="indigo">
                          {CATEGORY_LABELS[entry.category] ?? entry.category}
                        </Badge>
                        {entry.sources.singbox || entry.sources.builtinGeo ? (
                          <Badge tone="emerald">Sing-box 原生</Badge>
                        ) : entry.singboxApprox ? (
                          <Badge tone="amber">Sing-box 近似</Badge>
                        ) : (
                          <Badge tone="neutral">仅 Mihomo</Badge>
                        )}
                        {existing && !targetsCurrent && (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            当前指向：{formatTargetName(existing.target, groups, relayGroups)}
                          </span>
                        )}
                      </div>
                      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {entry.description}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">{actionControls}</div>
                  </div>
                );
              }

              return (
                <div
                  key={entry.id}
                  className={`flex flex-col justify-between gap-2.5 rounded-xl border p-3.5 transition-colors ${
                    targetsCurrent
                      ? 'border-indigo-300 bg-indigo-50/50 dark:border-indigo-700 dark:bg-indigo-950/35'
                      : existing
                        ? 'border-slate-200 bg-slate-50/60 dark:border-slate-700 dark:bg-slate-800/40'
                        : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {entry.name}
                      </span>
                      <Badge tone="neutral">{entry.collection}</Badge>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                      {entry.description}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      <Badge tone="indigo">{CATEGORY_LABELS[entry.category] ?? entry.category}</Badge>
                      {entry.sources.singbox || entry.sources.builtinGeo ? (
                        <Badge tone="emerald">Sing-box 原生</Badge>
                      ) : entry.singboxApprox ? (
                        <Badge tone="amber">Sing-box 近似</Badge>
                      ) : (
                        <Badge tone="neutral">仅 Mihomo</Badge>
                      )}
                    </div>
                    {existing && !targetsCurrent && (
                      <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                        当前指向：{formatTargetName(existing.target, groups, relayGroups)}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-1.5 pt-1">
                    {actionControls}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
}
