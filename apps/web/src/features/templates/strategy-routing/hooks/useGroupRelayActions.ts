import { arrayMove } from '@dnd-kit/sortable';
import type { ProxyGroupSpec, RelayGroupSpec, TemplateIRv1 } from '@subdeck/shared';
import { findGroupReferences, removeAndReassignGroup } from '@/lib/ir-utils';
import { duplicateGroupSpec, getRelayExitGroupId, parseTargetRef } from '../../strategy-utils';
import type { StrategyRoutingState } from './useStrategyRoutingState';

interface UseGroupRelayActionsArgs {
  ir: TemplateIRv1;
  readOnly: boolean;
  onChange: (next: TemplateIRv1) => void;
  onSelectGroupId: (id: string | null) => void;
  selectedGroupId: string | null;
  state: StrategyRoutingState;
}

export function useGroupRelayActions({
  ir,
  readOnly,
  onChange,
  onSelectGroupId,
  selectedGroupId,
  state,
}: UseGroupRelayActionsArgs) {
  const {
    selectedRelayId,
    relayGroups,
    pendingDeleteGroup,
    reassignTargetVal,
    setSelectedItemKind,
    setSelectedRelayId,
    setExpandedSections,
    setReassignTargetVal,
    setPendingDeleteGroup,
  } = state;
  // Group CRUD helpers
  const updateGroup = (groupId: string, updater: (g: ProxyGroupSpec) => ProxyGroupSpec) => {
    if (readOnly) return;
    onChange({
      ...ir,
      groups: ir.groups.map((g) => (g.id === groupId ? updater(g) : g)),
    });
  };

  const handleAddGroup = () => {
    if (readOnly) return;
    const id = `grp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const newGroup: ProxyGroupSpec = {
      id,
      name: `🌐 新策略组 ${ir.groups.length + 1}`,
      type: 'select',
      hidden: false,
      members: ir.groups[0]
        ? [{ kind: 'group', groupId: ir.groups[0].id }]
        : [{ kind: 'builtin', target: 'DIRECT' }],
      dialer: null,
      foldWhenWeak: false,
      isFoldableRegionGroup: false,
      isFallbackOtherGroup: false,
    };
    onChange({ ...ir, groups: [...ir.groups, newGroup] });
    setSelectedItemKind('group');
    onSelectGroupId(id);
    setExpandedSections((prev) => ({ ...prev, groups: true }));
  };

  const handleDuplicateGroup = (source: ProxyGroupSpec) => {
    if (readOnly) return;
    const copy = duplicateGroupSpec(source);
    const idx = ir.groups.findIndex((g) => g.id === source.id);
    const arr = [...ir.groups];
    arr.splice(idx >= 0 ? idx + 1 : arr.length, 0, copy);
    onChange({ ...ir, groups: arr });
    setSelectedItemKind('group');
    onSelectGroupId(copy.id);
  };

  const handleGroupDragReorder = (activeId: string, overId: string) => {
    if (readOnly || activeId === overId) return;
    const oldIdx = ir.groups.findIndex((g) => g.id === activeId);
    const newIdx = ir.groups.findIndex((g) => g.id === overId);
    if (oldIdx < 0 || newIdx < 0 || oldIdx === newIdx) return;
    const next = arrayMove(ir.groups, oldIdx, newIdx);
    onChange({ ...ir, groups: next });
  };

  const moveGroup = (index: number, delta: -1 | 1) => {
    if (readOnly) return;
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= ir.groups.length) return;
    const arr = [...ir.groups];
    const [item] = arr.splice(index, 1);
    arr.splice(targetIdx, 0, item!);
    onChange({ ...ir, groups: arr });
  };

  const reorderGroupsById = (fromId: string, toId: string) => {
    if (readOnly || fromId === toId) return;
    const fromIdx = ir.groups.findIndex((g) => g.id === fromId);
    const toIdx = ir.groups.findIndex((g) => g.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;
    const arr = [...ir.groups];
    const [item] = arr.splice(fromIdx, 1);
    arr.splice(toIdx, 0, item!);
    onChange({ ...ir, groups: arr });
  };

  const requestDeleteGroup = (group: ProxyGroupSpec) => {
    if (readOnly) return;
    const summary = findGroupReferences(ir, group.id);
    if (summary.totalCount === 0) {
      const next = removeAndReassignGroup(ir, group.id, null);
      onChange(next);
      if (selectedGroupId === group.id) {
        onSelectGroupId(next.groups[0]?.id ?? null);
      }
      return;
    }
    const alt = ir.groups.find((g) => g.id !== group.id);
    setReassignTargetVal(alt ? `group:${alt.id}` : 'builtin:DIRECT');
    setPendingDeleteGroup(group);
  };

  const confirmDeleteGroup = () => {
    if (!pendingDeleteGroup || readOnly) return;
    const target = parseTargetRef(reassignTargetVal);
    const next = removeAndReassignGroup(ir, pendingDeleteGroup.id, target);
    onChange(next);
    if (selectedGroupId === pendingDeleteGroup.id) {
      onSelectGroupId(next.groups[0]?.id ?? null);
    }
    setPendingDeleteGroup(null);
  };

  // Relay CRUD helpers
  const handleAddRelay = () => {
    if (readOnly) return;
    const id = `relay_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const defaultEntryGroup = ir.groups.find((g) => g.type === 'url-test') ?? ir.groups[0];
    const newRelay: RelayGroupSpec = {
      id,
      name: `中转落地 ${relayGroups.length + 1}`,
      type: 'select',
      enabled: true,
      relayMembers: defaultEntryGroup
        ? [{ kind: 'group', groupId: defaultEntryGroup.id }]
        : [{ kind: 'builtin', target: 'DIRECT' }],
      landingMembers: [
        {
          kind: 'dynamic',
          matcher: {
            includeAll: false,
            regions: [],
            excludeRegions: [],
            keywords: ['家宽', '住宅'],
            excludeKeywords: [],
            sourceIds: [],
            protocols: [],
          },
        },
      ],
      isolateLandingNodes: true,
    };
    onChange({ ...ir, relayGroups: [...relayGroups, newRelay] });
    setSelectedRelayId(id);
    setSelectedItemKind('relay');
    setExpandedSections((prev) => ({ ...prev, relays: true }));
  };

  const handleUpdateRelay = (relayId: string, updater: (r: RelayGroupSpec) => RelayGroupSpec) => {
    if (readOnly) return;
    onChange({
      ...ir,
      relayGroups: relayGroups.map((r) => (r.id === relayId ? updater(r) : r)),
    });
  };

  const handleDeleteRelay = (relayId: string) => {
    if (readOnly) return;
    const exitId = getRelayExitGroupId(relayId);
    const stripped = removeAndReassignGroup(
      removeAndReassignGroup(ir, exitId, { kind: 'builtin', target: 'DIRECT' }),
      relayId,
      { kind: 'builtin', target: 'DIRECT' },
    );
    onChange({
      ...stripped,
      relayGroups: relayGroups.filter((r) => r.id !== relayId),
    });
    if (selectedRelayId === relayId) setSelectedRelayId(null);
  };

  return {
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
  };
}
