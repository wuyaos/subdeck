import type { TargetRef, TemplateIRv1 } from '@subdeck/shared';
import { BookOpen, Lock, Plus, Search } from 'lucide-react';
import { Button, Input, Select } from '@/components/ui/Primitives';
import { parseTargetRef, serializeTargetRef } from '../../strategy-utils';
import type { StrategyRoutingState } from '../hooks/useStrategyRoutingState';

interface RoutingToolbarProps {
  state: StrategyRoutingState;
  ir: TemplateIRv1;
  onChange: (next: TemplateIRv1) => void;
  readOnly: boolean;
  selectedGroupId: string | null;
  handleAddRelay: () => void;
  handleAddGroup: () => void;
  openCustomRuleEditor: () => void;
  openCatalogForTarget: (target: TargetRef) => void;
}

export function RoutingToolbar({
  state,
  ir,
  onChange,
  readOnly,
  selectedGroupId,
  handleAddRelay,
  handleAddGroup,
  openCustomRuleEditor,
  openCatalogForTarget,
}: RoutingToolbarProps) {
  const { searchQuery, setSearchQuery, targetOptions } = state;
  return (
    <>
      {/* Top Unified Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索策略组、中转组或规则..."
            className="h-8 pl-8 text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!readOnly && (
            <>
              <Button size="xs" variant="outline" onClick={handleAddRelay}>
                <Plus className="h-3 w-3" /> 新建中转组
              </Button>
              <Button size="xs" variant="outline" onClick={handleAddGroup}>
                <Plus className="h-3 w-3" /> 新建策略组
              </Button>
              <Button size="xs" variant="outline" onClick={() => openCustomRuleEditor()}>
                <Plus className="h-3 w-3" /> 自定义分流规则
              </Button>
              <Button
                size="xs"
                onClick={() =>
                  openCatalogForTarget(
                    selectedGroupId
                      ? { kind: 'group', groupId: selectedGroupId }
                      : { kind: 'builtin', target: 'DIRECT' },
                  )
                }
              >
                <BookOpen className="h-3 w-3" /> 规则库绑定
              </Button>
            </>
          )}

          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 dark:border-slate-700 dark:bg-slate-800">
            <Lock className="h-3 w-3 text-slate-500" />
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
              MATCH 兜底
            </span>
            <Select
              disabled={readOnly}
              value={serializeTargetRef(ir.finalTarget)}
              onChange={(e) => onChange({ ...ir, finalTarget: parseTargetRef(e.target.value) })}
              className="h-6 w-40 border-0 bg-transparent px-1 text-[11px] font-semibold"
            >
              {targetOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </div>
    </>
  );
}
