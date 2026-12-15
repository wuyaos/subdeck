import type { TemplateIRv1 } from '@subdeck/shared';
import { PortBindingsSection } from '../routing/PortBindingsSection';
import { GroupDetailPanel } from './components/GroupDetailPanel';
import { RouteSimulatorBar } from './components/RouteSimulatorBar';
import { RoutingToolbar } from './components/RoutingToolbar';
import { RuleCatalogSection } from './components/RuleCatalogSection';
import { RuleFlowSection } from './components/RuleFlowSection';
import { SafeDeleteGroupModal } from './components/SafeDeleteGroupModal';
import { SubRuleSyncBanner } from './components/SubRuleSyncBanner';
import { useGroupRelayActions } from './hooks/useGroupRelayActions';
import { useRuleActions } from './hooks/useRuleActions';
import { useStrategyRoutingState } from './hooks/useStrategyRoutingState';

interface StrategyRoutingTabProps {
  templateId?: string | null;
  ir: TemplateIRv1;
  readOnly: boolean;
  selectedGroupId: string | null;
  onSelectGroupId: (id: string | null) => void;
  onChange: (next: TemplateIRv1) => void;
}

export function StrategyRoutingTab({
  ir,
  readOnly,
  selectedGroupId,
  onSelectGroupId,
  onChange,
}: StrategyRoutingTabProps) {
  const state = useStrategyRoutingState({ ir, selectedGroupId });

  const {
    updateGroup,
    handleAddGroup,
    handleDuplicateGroup,
    handleGroupDragReorder,
    moveGroup,
    requestDeleteGroup,
    confirmDeleteGroup,
    handleAddRelay,
    handleUpdateRelay,
    handleDeleteRelay,
  } = useGroupRelayActions({ ir, readOnly, onChange, onSelectGroupId, selectedGroupId, state });

  const {
    openCatalogForTarget,
    openCustomRuleEditor,
    addCustomRule,
    reorderCustomRule,
    reorderRuleSet,
    matchesRuleSearchAndFilter,
    toggleAdvanced,
  } = useRuleActions({ ir, readOnly, onChange, onSelectGroupId, selectedGroupId, state });

  return (
    <div className="space-y-3">
      <RouteSimulatorBar
        state={state}
        ir={ir}
        onChange={onChange}
        readOnly={readOnly}
        onSelectGroupId={onSelectGroupId}
      />

      <RoutingToolbar
        state={state}
        ir={ir}
        onChange={onChange}
        readOnly={readOnly}
        selectedGroupId={selectedGroupId}
        handleAddRelay={handleAddRelay}
        handleAddGroup={handleAddGroup}
        openCustomRuleEditor={openCustomRuleEditor}
        openCatalogForTarget={openCatalogForTarget}
      />

      <SubRuleSyncBanner cycleResult={state.cycleResult} />

      <div className="space-y-3">
        <GroupDetailPanel
          state={state}
          ir={ir}
          readOnly={readOnly}
          selectedGroupId={selectedGroupId}
          onSelectGroupId={onSelectGroupId}
          updateGroup={updateGroup}
          handleAddRelay={handleAddRelay}
          handleUpdateRelay={handleUpdateRelay}
          handleDeleteRelay={handleDeleteRelay}
          handleAddGroup={handleAddGroup}
          handleDuplicateGroup={handleDuplicateGroup}
          handleGroupDragReorder={handleGroupDragReorder}
          moveGroup={moveGroup}
          requestDeleteGroup={requestDeleteGroup}
          openCatalogForTarget={openCatalogForTarget}
          openCustomRuleEditor={openCustomRuleEditor}
          toggleAdvanced={toggleAdvanced}
        />

        <RuleFlowSection
          state={state}
          ir={ir}
          onChange={onChange}
          readOnly={readOnly}
          matchesRuleSearchAndFilter={matchesRuleSearchAndFilter}
          openCustomRuleEditor={openCustomRuleEditor}
          addCustomRule={addCustomRule}
          reorderCustomRule={reorderCustomRule}
          reorderRuleSet={reorderRuleSet}
        />

        <PortBindingsSection
          ir={ir}
          readOnly={readOnly}
          targetOptions={state.targetOptions}
          onChange={onChange}
        />
      </div>

      <RuleCatalogSection state={state} ir={ir} onChange={onChange} readOnly={readOnly} />

      <SafeDeleteGroupModal state={state} confirmDeleteGroup={confirmDeleteGroup} />
    </div>
  );
}
