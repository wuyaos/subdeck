import type { TemplateIRv1 } from '@subdeck/shared';
import { PortBindingsSection } from '../routing/PortBindingsSection';
import { ClientVisualGraph } from '../visual-graph';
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
  templateId: string | null;
  ir: TemplateIRv1;
  readOnly: boolean;
  selectedGroupId: string | null;
  onSelectGroupId: (id: string | null) => void;
  onChange: (next: TemplateIRv1) => void;
}

export function StrategyRoutingTab({
  templateId,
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
    reorderGroupsById,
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
    handleSelectFromVisual,
    matchesRuleSearchAndFilter,
    toggleAdvanced,
  } = useRuleActions({ ir, readOnly, onChange, onSelectGroupId, selectedGroupId, state });

  const { selectedEditorKey, hoveredRuleTargetGroupId } = state;

  return (
    <div className="space-y-4">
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

      {/* Single-Area Two-Column Split: Left Unified Editor | Right Client Visual Graph */}
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.95fr)]">
        {/* LEFT: Unified Editor (Relays + Groups + Rules) */}
        <div className="space-y-4">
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

          {/* Multi-Port Routing (Port Bindings) */}
          <PortBindingsSection
            ir={ir}
            readOnly={readOnly}
            targetOptions={state.targetOptions}
            onChange={onChange}
          />
        </div>

        {/* RIGHT: Client Visual Graph */}
        <div className="xl:sticky xl:top-4">
          <ClientVisualGraph
            templateId={templateId}
            ir={ir}
            readOnly={readOnly}
            selectedEditorKey={selectedEditorKey}
            highlightedGroupId={hoveredRuleTargetGroupId}
            onSelectEditorItem={handleSelectFromVisual}
            onReorderNormalGroups={reorderGroupsById}
            onOpenRuleCatalogForTarget={openCatalogForTarget}
          />
        </div>
      </div>

      <RuleCatalogSection state={state} ir={ir} onChange={onChange} readOnly={readOnly} />

      <SafeDeleteGroupModal state={state} confirmDeleteGroup={confirmDeleteGroup} />
    </div>
  );
}
