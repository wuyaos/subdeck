import type { TemplateIRv1 } from '@subdeck/shared';
import { RelayGroupsSection } from '../../RelayGroupsSection';
import { ProxyGroupListSection } from '../../routing/ProxyGroupListSection';
import type { useGroupRelayActions } from '../hooks/useGroupRelayActions';
import type { useRuleActions } from '../hooks/useRuleActions';
import type { StrategyRoutingState } from '../hooks/useStrategyRoutingState';

type GroupRelayActions = ReturnType<typeof useGroupRelayActions>;
type RuleActions = ReturnType<typeof useRuleActions>;

interface GroupDetailPanelProps {
  state: StrategyRoutingState;
  ir: TemplateIRv1;
  readOnly: boolean;
  selectedGroupId: string | null;
  onSelectGroupId: (id: string | null) => void;
  updateGroup: GroupRelayActions['updateGroup'];
  handleAddRelay: GroupRelayActions['handleAddRelay'];
  handleUpdateRelay: GroupRelayActions['handleUpdateRelay'];
  handleDeleteRelay: GroupRelayActions['handleDeleteRelay'];
  handleAddGroup: GroupRelayActions['handleAddGroup'];
  handleDuplicateGroup: GroupRelayActions['handleDuplicateGroup'];
  handleGroupDragReorder: GroupRelayActions['handleGroupDragReorder'];
  moveGroup: GroupRelayActions['moveGroup'];
  requestDeleteGroup: GroupRelayActions['requestDeleteGroup'];
  openCatalogForTarget: RuleActions['openCatalogForTarget'];
  openCustomRuleEditor: RuleActions['openCustomRuleEditor'];
  toggleAdvanced: (key: string) => void;
}

export function GroupDetailPanel({
  state,
  ir,
  readOnly,
  selectedGroupId,
  onSelectGroupId,
  updateGroup,
  handleAddRelay,
  handleUpdateRelay,
  handleDeleteRelay,
  handleAddGroup,
  handleDuplicateGroup,
  handleGroupDragReorder,
  moveGroup,
  requestDeleteGroup,
  openCatalogForTarget,
  openCustomRuleEditor,
  toggleAdvanced,
}: GroupDetailPanelProps) {
  const {
    expandedSections,
    setExpandedSections,
    sources,
    manualNodes,
    relayGroups,
    searchQuery,
    selectedRelayId,
    setSelectedRelayId,
    selectedItemKind,
    setSelectedItemKind,
    cycleResult,
    expandedAdvancedIds,
    filteredNormalGroups,
    selectableGroups,
    ruleCountsByTarget,
  } = state;

  return (
    <>
      {/* 1. First-class Relay Groups */}
      <RelayGroupsSection
        relayGroups={relayGroups}
        normalGroups={ir.groups}
        sources={sources}
        manualNodes={manualNodes}
        searchQuery={searchQuery}
        readOnly={readOnly}
        expanded={expandedSections.relays}
        selectedRelayId={selectedRelayId}
        onToggleSection={() => setExpandedSections((prev) => ({ ...prev, relays: !prev.relays }))}
        onSelectRelay={(rid) => {
          setSelectedRelayId(rid);
          if (rid) setSelectedItemKind('relay');
        }}
        onCreateRelay={handleAddRelay}
        onUpdateRelay={handleUpdateRelay}
        onDeleteRelay={handleDeleteRelay}
      />

      {/* 2. Strategy Groups Workbench */}
      <ProxyGroupListSection
        ir={ir}
        readOnly={readOnly}
        expanded={expandedSections.groups}
        onToggleExpanded={() => setExpandedSections((prev) => ({ ...prev, groups: !prev.groups }))}
        filteredGroups={filteredNormalGroups}
        selectedItemKind={selectedItemKind}
        selectedGroupId={selectedGroupId}
        onSelectGroup={(groupId) => {
          setSelectedItemKind('group');
          onSelectGroupId(groupId);
        }}
        selectableGroups={selectableGroups}
        sources={sources}
        manualNodes={manualNodes}
        ruleCountsByTarget={ruleCountsByTarget}
        cycleGroupIds={cycleResult.cycleGroupIds}
        expandedAdvancedIds={expandedAdvancedIds}
        onToggleAdvanced={toggleAdvanced}
        onAddGroup={handleAddGroup}
        onUpdateGroup={updateGroup}
        onMoveGroup={moveGroup}
        onDragReorderGroup={handleGroupDragReorder}
        onDuplicateGroup={handleDuplicateGroup}
        onRequestDeleteGroup={requestDeleteGroup}
        onOpenCustomRuleEditor={openCustomRuleEditor}
        onOpenCatalogForTarget={openCatalogForTarget}
      />
    </>
  );
}
