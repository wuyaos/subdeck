import type {
  CustomRuleType,
  ProxyGroupSpec,
  SimulateRouteResponse,
  TargetRef,
  TemplateIRv1,
} from '@subdeck/shared';
import { type CatalogRuleSetEntry, RULESET_CATALOG } from '@subdeck/shared/presets';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { detectGroupCycles, expandIrGroupsWithRelays, findGroupReferences } from '@/lib/ir-utils';
import {
  buildTargetOptions,
  computeRuleCountsByTarget,
  getRelayExitGroupId,
  getSelectableGroupsWithRelays,
} from '../../strategy-utils';

interface UseStrategyRoutingStateArgs {
  ir: TemplateIRv1;
  selectedGroupId: string | null;
}

export function useStrategyRoutingState({ ir, selectedGroupId }: UseStrategyRoutingStateArgs) {
  const [searchQuery, setSearchQuery] = useState('');
  const [simulatedRoute, setSimulatedRoute] = useState<SimulateRouteResponse | null>(null);
  const [dualRulesOpen, setDualRulesOpen] = useState(false);
  const [expandedSections, setExpandedSections] = useState<{
    relays: boolean;
    groups: boolean;
    rules: boolean;
  }>({ relays: true, groups: true, rules: true });

  const [selectedRelayId, setSelectedRelayId] = useState<string | null>(null);
  const [selectedItemKind, setSelectedItemKind] = useState<'group' | 'relay'>('group');
  const [expandedAdvancedIds, setExpandedAdvancedIds] = useState<Set<string>>(() => new Set());
  const [hoveredRuleTargetGroupId, setHoveredRuleTargetGroupId] = useState<string | null>(null);
  const [filterRulesBySelected, setFilterRulesBySelected] = useState(false);

  // Quick-add custom rule bar
  const [showAddCustomRule, setShowAddCustomRule] = useState(false);
  const [newRuleType, setNewRuleType] = useState<CustomRuleType>('DOMAIN-SUFFIX');
  const [newRuleValue, setNewRuleValue] = useState('');
  const [newRulePosition, setNewRulePosition] = useState<'top' | 'before-final'>('top');
  const [newRuleNoResolve, setNewRuleNoResolve] = useState(true);
  const [newRuleTargetVal, setNewRuleTargetVal] = useState<string>(
    ir.groups[0] ? `group:${ir.groups[0].id}` : 'builtin:DIRECT',
  );

  // Catalog modal
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [catalogDefaultTarget, setCatalogDefaultTarget] = useState<TargetRef>(
    ir.groups[0]
      ? { kind: 'group', groupId: ir.groups[0].id }
      : { kind: 'builtin', target: 'DIRECT' },
  );

  // Safe group delete modal
  const [pendingDeleteGroup, setPendingDeleteGroup] = useState<ProxyGroupSpec | null>(null);
  const [reassignTargetVal, setReassignTargetVal] = useState<string>('builtin:DIRECT');

  // Drag ruleset index
  const [dragRuleSetIdx, setDragRuleSetIdx] = useState<number | null>(null);

  const sourcesQuery = useQuery({ queryKey: queryKeys.sources.all(), queryFn: api.listSources });
  const manualNodesQuery = useQuery({
    queryKey: queryKeys.manualNodes.all(),
    queryFn: api.listManualNodes,
  });
  const sources = sourcesQuery.data ?? [];
  const manualNodes = manualNodesQuery.data ?? [];

  const relayGroups = ir.relayGroups ?? [];
  const effectiveGroupsWithRelays = useMemo(() => expandIrGroupsWithRelays(ir), [ir]);
  const selectableGroups = useMemo(
    () => getSelectableGroupsWithRelays(ir.groups, relayGroups),
    [ir.groups, relayGroups],
  );
  const targetOptions = useMemo(
    () => buildTargetOptions(ir.groups, relayGroups),
    [ir.groups, relayGroups],
  );
  const cycleResult = useMemo(
    () => detectGroupCycles(effectiveGroupsWithRelays),
    [effectiveGroupsWithRelays],
  );
  const ruleCountsByTarget = useMemo(() => computeRuleCountsByTarget(ir), [ir]);
  const catalogMap = useMemo(
    () => new Map<string, CatalogRuleSetEntry>(RULESET_CATALOG.map((c) => [c.id, c])),
    [],
  );

  const deleteSummary = useMemo(
    () => (pendingDeleteGroup ? findGroupReferences(ir, pendingDeleteGroup.id) : null),
    [ir, pendingDeleteGroup],
  );

  const activeTargetGroupIdForFilter =
    selectedItemKind === 'relay' && selectedRelayId
      ? getRelayExitGroupId(selectedRelayId)
      : selectedGroupId;

  const selectedEditorKey =
    selectedItemKind === 'relay' && selectedRelayId
      ? `relay:${selectedRelayId}`
      : selectedGroupId
        ? `group:${selectedGroupId}`
        : null;

  const q = searchQuery.trim().toLowerCase();
  const filteredNormalGroups = useMemo(
    () =>
      ir.groups.filter(
        (g) => !q || g.name.toLowerCase().includes(q) || g.id.toLowerCase().includes(q),
      ),
    [ir.groups, q],
  );

  const topCustomRules = useMemo(
    () => ir.customRules.filter((r) => r.position === 'top'),
    [ir.customRules],
  );
  const beforeFinalCustomRules = useMemo(
    () => ir.customRules.filter((r) => r.position === 'before-final'),
    [ir.customRules],
  );

  return {
    searchQuery,
    setSearchQuery,
    simulatedRoute,
    setSimulatedRoute,
    dualRulesOpen,
    setDualRulesOpen,
    expandedSections,
    setExpandedSections,
    selectedRelayId,
    setSelectedRelayId,
    selectedItemKind,
    setSelectedItemKind,
    expandedAdvancedIds,
    setExpandedAdvancedIds,
    hoveredRuleTargetGroupId,
    setHoveredRuleTargetGroupId,
    filterRulesBySelected,
    setFilterRulesBySelected,
    showAddCustomRule,
    setShowAddCustomRule,
    newRuleType,
    setNewRuleType,
    newRuleValue,
    setNewRuleValue,
    newRulePosition,
    setNewRulePosition,
    newRuleNoResolve,
    setNewRuleNoResolve,
    newRuleTargetVal,
    setNewRuleTargetVal,
    catalogModalOpen,
    setCatalogModalOpen,
    catalogDefaultTarget,
    setCatalogDefaultTarget,
    pendingDeleteGroup,
    setPendingDeleteGroup,
    reassignTargetVal,
    setReassignTargetVal,
    dragRuleSetIdx,
    setDragRuleSetIdx,
    sources,
    manualNodes,
    relayGroups,
    effectiveGroupsWithRelays,
    selectableGroups,
    targetOptions,
    cycleResult,
    ruleCountsByTarget,
    catalogMap,
    deleteSummary,
    activeTargetGroupIdForFilter,
    selectedEditorKey,
    q,
    filteredNormalGroups,
    topCustomRules,
    beforeFinalCustomRules,
  };
}

export type StrategyRoutingState = ReturnType<typeof useStrategyRoutingState>;
