import type { TargetRef, TemplateIRv1 } from '@subdeck/shared';
import { useEffect, useRef } from 'react';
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

export interface VisualInspectorIntent {
  seq: number;
  action:
    | { type: 'select'; kind: 'group' | 'relay'; id: string }
    | { type: 'open-catalog'; target: TargetRef };
}

interface StrategyRoutingTabProps {
  templateId?: string | null;
  ir: TemplateIRv1;
  readOnly: boolean;
  selectedGroupId: string | null;
  onSelectGroupId: (id: string | null) => void;
  onChange: (next: TemplateIRv1) => void;
  visualIntent?: VisualInspectorIntent | null;
  onSyncEditorKey?: (editorKey: string | null) => void;
  onHoverRuleTargetGroupId?: (groupId: string | null) => void;
}

export function StrategyRoutingTab({
  ir,
  readOnly,
  selectedGroupId,
  onSelectGroupId,
  onChange,
  visualIntent,
  onSyncEditorKey,
  onHoverRuleTargetGroupId,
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
    handleSelectFromVisual,
    matchesRuleSearchAndFilter,
    toggleAdvanced,
  } = useRuleActions({ ir, readOnly, onChange, onSelectGroupId, selectedGroupId, state });

  const selectFromVisualRef = useRef(handleSelectFromVisual);
  const openCatalogRef = useRef(openCatalogForTarget);
  const lastHandledSeqRef = useRef(0);
  selectFromVisualRef.current = handleSelectFromVisual;
  openCatalogRef.current = openCatalogForTarget;

  useEffect(() => {
    onSyncEditorKey?.(state.selectedEditorKey);
  }, [state.selectedEditorKey, onSyncEditorKey]);

  useEffect(() => {
    onHoverRuleTargetGroupId?.(state.hoveredRuleTargetGroupId);
  }, [state.hoveredRuleTargetGroupId, onHoverRuleTargetGroupId]);

  useEffect(() => () => onHoverRuleTargetGroupId?.(null), [onHoverRuleTargetGroupId]);

  useEffect(() => {
    if (!visualIntent || visualIntent.seq === lastHandledSeqRef.current) return;
    lastHandledSeqRef.current = visualIntent.seq;
    if (visualIntent.action.type === 'select') {
      selectFromVisualRef.current(visualIntent.action.kind, visualIntent.action.id);
    } else {
      openCatalogRef.current(visualIntent.action.target);
    }
  }, [visualIntent]);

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
