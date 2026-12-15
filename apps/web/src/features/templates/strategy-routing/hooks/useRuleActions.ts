import type { CustomRule, TargetRef, TemplateIRv1 } from '@subdeck/shared';
import { getRelayExitGroupId, parseTargetRef, supportsNoResolve } from '../../strategy-utils';
import type { StrategyRoutingState } from './useStrategyRoutingState';

interface UseRuleActionsArgs {
  ir: TemplateIRv1;
  readOnly: boolean;
  onChange: (next: TemplateIRv1) => void;
  selectedGroupId: string | null;
  onSelectGroupId: (id: string | null) => void;
  state: StrategyRoutingState;
}

export function useRuleActions({
  ir,
  readOnly,
  onChange,
  selectedGroupId,
  onSelectGroupId,
  state,
}: UseRuleActionsArgs) {
  const {
    selectedItemKind,
    setSelectedItemKind,
    selectedRelayId,
    setSelectedRelayId,
    relayGroups,
    filterRulesBySelected,
    activeTargetGroupIdForFilter,
    q,
    newRuleValue,
    newRuleType,
    newRuleTargetVal,
    newRulePosition,
    newRuleNoResolve,
    setNewRuleTargetVal,
    setExpandedSections,
    setShowAddCustomRule,
    setNewRuleValue,
    setCatalogDefaultTarget,
    setCatalogModalOpen,
    setExpandedAdvancedIds,
  } = state;

  // Rules helpers
  const openCatalogForTarget = (target: TargetRef) => {
    setCatalogDefaultTarget(target);
    setCatalogModalOpen(true);
  };

  const getPreferredRuleTargetVal = (): string => {
    if (selectedItemKind === 'relay' && selectedRelayId) {
      const relay = relayGroups.find((r) => r.id === selectedRelayId && r.enabled !== false);
      if (relay) return `group:${getRelayExitGroupId(relay.id)}`;
    }
    if (selectedGroupId && ir.groups.some((g) => g.id === selectedGroupId)) {
      return `group:${selectedGroupId}`;
    }
    return ir.groups[0] ? `group:${ir.groups[0].id}` : 'builtin:DIRECT';
  };

  const openCustomRuleEditor = (targetVal?: string) => {
    if (readOnly) return;
    setNewRuleTargetVal(targetVal ?? getPreferredRuleTargetVal());
    setExpandedSections((prev) => ({ ...prev, rules: true }));
    setShowAddCustomRule(true);
    window.setTimeout(() => {
      document
        .getElementById('custom-rules-editor')
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  const addCustomRule = () => {
    if (readOnly || !newRuleValue.trim()) return;
    const rule: CustomRule = {
      id: `cr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      enabled: true,
      position: newRulePosition,
      type: newRuleType,
      value: newRuleValue.trim(),
      target: parseTargetRef(newRuleTargetVal),
      noResolve: supportsNoResolve(newRuleType) ? newRuleNoResolve : undefined,
    };
    onChange({ ...ir, customRules: [...ir.customRules, rule] });
    setNewRuleValue('');
  };

  const reorderCustomRule = (position: 'top' | 'before-final', ruleId: string, delta: -1 | 1) => {
    if (readOnly) return;
    const subset = ir.customRules.filter((r) => r.position === position);
    const other = ir.customRules.filter((r) => r.position !== position);
    const idx = subset.findIndex((r) => r.id === ruleId);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= subset.length) return;
    const next = [...subset];
    const [item] = next.splice(idx, 1);
    next.splice(targetIdx, 0, item!);
    onChange({
      ...ir,
      customRules: position === 'top' ? [...next, ...other] : [...other, ...next],
    });
  };

  const reorderRuleSet = (fromIdx: number, toIdx: number) => {
    if (readOnly || fromIdx === toIdx || toIdx < 0 || toIdx >= ir.ruleSets.length) return;
    const arr = [...ir.ruleSets];
    const [item] = arr.splice(fromIdx, 1);
    if (!item) return;
    arr.splice(toIdx, 0, item);
    onChange({ ...ir, ruleSets: arr });
  };

  const handleSelectFromVisual = (kind: 'group' | 'relay', id: string) => {
    if (kind === 'relay') {
      setSelectedItemKind('relay');
      setSelectedRelayId(id);
      setExpandedSections((prev) => ({ ...prev, relays: true }));
      window.setTimeout(() => {
        document
          .getElementById(`editor-relay-${id}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 40);
    } else {
      setSelectedItemKind('group');
      onSelectGroupId(id);
      setExpandedSections((prev) => ({ ...prev, groups: true }));
      window.setTimeout(() => {
        document
          .getElementById(`editor-group-${id}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 40);
    }
  };

  const matchesRuleSearchAndFilter = (label: string, target: TargetRef): boolean => {
    if (
      filterRulesBySelected &&
      activeTargetGroupIdForFilter &&
      !(target.kind === 'group' && target.groupId === activeTargetGroupIdForFilter)
    ) {
      return false;
    }
    if (q && !label.toLowerCase().includes(q)) return false;
    return true;
  };

  const toggleAdvanced = (groupId: string) => {
    setExpandedAdvancedIds((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  return {
    openCatalogForTarget,
    getPreferredRuleTargetVal,
    openCustomRuleEditor,
    addCustomRule,
    reorderCustomRule,
    reorderRuleSet,
    handleSelectFromVisual,
    matchesRuleSearchAndFilter,
    toggleAdvanced,
  };
}
