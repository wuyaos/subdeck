import type { RuleSetBinding, TemplateIRv1 } from '@subdeck/shared';
import { RULESET_CATALOG } from '@subdeck/shared/presets';
import { RuleCatalogModal } from '../../rule-catalog';
import type { StrategyRoutingState } from '../hooks/useStrategyRoutingState';

interface RuleCatalogSectionProps {
  state: StrategyRoutingState;
  ir: TemplateIRv1;
  onChange: (next: TemplateIRv1) => void;
  readOnly: boolean;
}

export function RuleCatalogSection({ state, ir, onChange, readOnly }: RuleCatalogSectionProps) {
  const { catalogModalOpen, setCatalogModalOpen, catalogDefaultTarget, relayGroups } = state;
  return (
    <RuleCatalogModal
      open={catalogModalOpen}
      onClose={() => setCatalogModalOpen(false)}
      catalogEntries={RULESET_CATALOG}
      boundRuleSets={ir.ruleSets}
      groups={ir.groups}
      relayGroups={relayGroups}
      defaultTarget={catalogDefaultTarget}
      readOnly={readOnly}
      onAddRuleSet={(binding: RuleSetBinding) => {
        onChange({ ...ir, ruleSets: [binding, ...ir.ruleSets] });
      }}
      onRetargetRuleSet={(ruleSetId, nextTarget) => {
        onChange({
          ...ir,
          ruleSets: ir.ruleSets.map((r) =>
            r.id === ruleSetId ? { ...r, target: nextTarget, enabled: true } : r,
          ),
        });
      }}
      onRemoveRuleSet={(ruleSetId) => {
        onChange({ ...ir, ruleSets: ir.ruleSets.filter((r) => r.id !== ruleSetId) });
      }}
    />
  );
}
