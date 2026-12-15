import type { TemplateIRv1 } from '@subdeck/shared';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Badge } from '@/components/ui/Primitives';
import { CustomRulesDualEditor } from '../../routing/CustomRulesDualEditor';
import { InlineRouteSimulator } from '../../routing/InlineRouteSimulator';
import type { StrategyRoutingState } from '../hooks/useStrategyRoutingState';

interface RouteSimulatorBarProps {
  state: StrategyRoutingState;
  ir: TemplateIRv1;
  onChange: (next: TemplateIRv1) => void;
  readOnly: boolean;
  onSelectGroupId: (id: string | null) => void;
}

export function RouteSimulatorBar({
  state,
  ir,
  onChange,
  readOnly,
  onSelectGroupId,
}: RouteSimulatorBarProps) {
  const { simulatedRoute, setSimulatedRoute, dualRulesOpen, setDualRulesOpen } = state;
  return (
    <>
      {/* Top Inline Route Simulator */}
      <InlineRouteSimulator
        ir={ir}
        onSimulated={(res) => {
          setSimulatedRoute(res);
          if (res?.targetKind === 'group') {
            onSelectGroupId(res.targetId);
          }
        }}
      />

      {/* Collapsible Dual-Mode Custom Rules Editor (Visual Cards <-> Clash YAML) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setDualRulesOpen((v) => !v)}
          className="flex w-full cursor-pointer items-center justify-between text-left text-xs font-semibold text-slate-800 dark:text-slate-100"
        >
          <span className="flex items-center gap-2">
            {dualRulesOpen ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
            自定义规则双模编辑器（可视化多值气泡 ↔ Clash YAML · 支持多端口与跨端过滤）
            <Badge tone="indigo">{ir.customRules.length} 条</Badge>
          </span>
          <span className="text-[11px] font-normal text-slate-400">
            {dualRulesOpen ? '收起' : '展开编辑'}
          </span>
        </button>
        {dualRulesOpen && (
          <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
            <CustomRulesDualEditor
              rules={ir.customRules}
              groups={ir.groups}
              portBindings={ir.portBindings ?? []}
              readOnly={readOnly}
              highlightedRuleId={simulatedRoute?.ruleId}
              onChange={(next) => onChange({ ...ir, customRules: next })}
            />
          </div>
        )}
      </div>
    </>
  );
}
