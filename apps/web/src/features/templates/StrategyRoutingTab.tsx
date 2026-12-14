import { useMemo, useState, type ReactNode } from 'react';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

function SortableGroupItem({
  id,
  disabled,
  className,
  children,
}: {
  id: string;
  disabled: boolean;
  className: string;
  children: (dragHandleProps: Record<string, unknown>) => ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.65 : 1,
  };
  return (
    <div ref={setNodeRef} id={`editor-group-${id}`} style={style} className={className}>
      {children({ ...attributes, ...listeners })}
    </div>
  );
}
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Copy,
  GripVertical,
  Image as ImageIcon,
  Layers,
  ListOrdered,
  Lock,
  Plus,
  Search,
  Settings2,
  Trash2,
} from 'lucide-react';
import type {
  CustomRule,
  CustomRuleType,
  PortBinding,
  PortBindingProtocol,
  PortBindingRoutingMode,
  ProxyGroupSpec,
  RelayGroupSpec,
  RuleSetBinding,
  SimulateRouteResponse,
  TargetRef,
  TemplateIRv1,
} from '@subdeck/shared';
import {
  QURE_ICON_RULES,
  RULESET_CATALOG,
  qureIconUrl,
  type CatalogRuleSetEntry,
} from '@subdeck/shared/presets';
import { api } from '@/lib/api-client';
import {
  detectGroupCycles,
  expandIrGroupsWithRelays,
  findGroupReferences,
  removeAndReassignGroup,
} from '@/lib/ir-utils';
import {
  Badge,
  Button,
  FieldLabel,
  Input,
  Modal,
  Select,
  Switch,
} from '@/components/ui/Primitives';
import { ClientVisualGraph } from './ClientVisualGraph';
import { GroupMemberBuilder } from './GroupMemberBuilder';
import { RelayGroupsSection } from './RelayGroupsSection';
import { RuleCatalogModal } from './RuleCatalogModal';
import { InlineRouteSimulator } from './routing/InlineRouteSimulator';
import { CustomRulesDualEditor } from './routing/CustomRulesDualEditor';
import {
  buildTargetOptions,
  CATEGORY_LABELS,
  computeRuleCountsByTarget,
  CUSTOM_RULE_PLACEHOLDERS,
  CUSTOM_RULE_TYPES,
  duplicateGroupSpec,
  getRelayExitGroupId,
  getSelectableGroupsWithRelays,
  GROUP_TYPE_META,
  parseTargetRef,
  serializeTargetRef,
  supportsNoResolve,
  targetsEqual,
  wouldDialerCreateCycle,
} from './strategy-utils';

export function StrategyRoutingTab({
  templateId = null,
  ir,
  readOnly,
  selectedGroupId,
  onSelectGroupId,
  onChange,
}: {
  templateId?: string | null;
  ir: TemplateIRv1;
  readOnly: boolean;
  selectedGroupId: string | null;
  onSelectGroupId: (id: string | null) => void;
  onChange: (next: TemplateIRv1) => void;
}) {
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
    ir.groups[0] ? { kind: 'group', groupId: ir.groups[0].id } : { kind: 'builtin', target: 'DIRECT' },
  );

  // Safe group delete modal
  const [pendingDeleteGroup, setPendingDeleteGroup] = useState<ProxyGroupSpec | null>(null);
  const [reassignTargetVal, setReassignTargetVal] = useState<string>('builtin:DIRECT');

  // Drag ruleset index
  const [dragRuleSetIdx, setDragRuleSetIdx] = useState<number | null>(null);

  const sourcesQuery = useQuery({ queryKey: ['sources'], queryFn: api.listSources });
  const manualNodesQuery = useQuery({ queryKey: ['manual-nodes'], queryFn: api.listManualNodes });
  const sources = sourcesQuery.data ?? [];
  const manualNodes = manualNodesQuery.data ?? [];

  const relayGroups = ir.relayGroups ?? [];
  const portBindings = ir.portBindings ?? [];
  const [portBindingsOpen, setPortBindingsOpen] = useState(portBindings.length > 0);

  const handleAddPortBinding = (mode: PortBindingRoutingMode = 'direct-proxy') => {
    const usedPorts = new Set<number>([
      ir.clientBase.mixedPort,
      ...portBindings.map((b) => b.port),
    ]);
    let nextPort = mode === 'sub-rules' ? 17890 : 27890;
    while (usedPorts.has(nextPort) && nextPort < 65535) nextPort += 1;

    const defaultGroup =
      ir.groups.find((g) => g.id === 'ai') ??
      ir.groups[0];
    const defaultTarget: TargetRef = defaultGroup
      ? { kind: 'group', groupId: defaultGroup.id }
      : { kind: 'builtin', target: 'DIRECT' };

    const newBinding: PortBinding = {
      id: `pb-${Date.now().toString(36)}`,
      name: mode === 'sub-rules' ? `${nextPort} 独立分流` : `${nextPort} 直通节点`,
      enabled: true,
      protocol: 'mixed',
      port: nextPort,
      routingMode: mode,
      target: defaultTarget,
      bypassLanAndCn: mode === 'sub-rules',
      ruleMappings: [],
    };
    onChange({ ...ir, portBindings: [...portBindings, newBinding] });
    setPortBindingsOpen(true);
  };

  const handleUpdatePortBinding = (id: string, patch: Partial<PortBinding>) => {
    onChange({
      ...ir,
      portBindings: portBindings.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    });
  };

  const handleRemovePortBinding = (id: string) => {
    onChange({
      ...ir,
      portBindings: portBindings.filter((b) => b.id !== id),
    });
  };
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

  const dndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const handleGroupDragEnd = (event: DragEndEvent) => {
    if (readOnly) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = ir.groups.findIndex((g) => g.id === active.id);
    const newIndex = ir.groups.findIndex((g) => g.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    onChange({
      ...ir,
      groups: arrayMove(ir.groups, oldIndex, newIndex),
    });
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

  const reorderCustomRule = (
    position: 'top' | 'before-final',
    ruleId: string,
    delta: -1 | 1,
  ) => {
    if (readOnly) return;
    const subset = ir.customRules.filter((r) => r.position === position);
    const other = ir.customRules.filter((r) => r.position !== position);
    const idx = subset.findIndex((r) => r.id === ruleId);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= subset.length) return;
    const next = [...subset];
    const [item] = next.splice(idx, 1);
    next.splice(targetIdx, 0, item!);
    onChange({ ...ir, customRules: position === 'top' ? [...next, ...other] : [...other, ...next] });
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
        document.getElementById(`editor-relay-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 40);
    } else {
      setSelectedItemKind('group');
      onSelectGroupId(id);
      setExpandedSections((prev) => ({ ...prev, groups: true }));
      window.setTimeout(() => {
        document.getElementById(`editor-group-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 40);
    }
  };

  const filteredNormalGroups = useMemo(
    () => ir.groups.filter((g) => !q || g.name.toLowerCase().includes(q) || g.id.toLowerCase().includes(q)),
    [ir.groups, q],
  );

  const topCustomRules = useMemo(() => ir.customRules.filter((r) => r.position === 'top'), [ir.customRules]);
  const beforeFinalCustomRules = useMemo(
    () => ir.customRules.filter((r) => r.position === 'before-final'),
    [ir.customRules],
  );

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

  return (
    <div className="space-y-4">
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
            {dualRulesOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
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
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">MATCH 兜底</span>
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

      {/* Live Cycle Banner */}
      {cycleResult.hasCycle && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
          <div>
            <div className="font-semibold">检测到策略组循环引用 (保存或发布前请断开环路)</div>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
              {cycleResult.cycleDescriptions.map((desc, idx) => (
                <li key={idx}>{desc}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Single-Area Two-Column Split: Left Unified Editor | Right Client Visual Graph */}
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.95fr)]">
        {/* LEFT: Unified Editor (Relays + Groups + Rules) */}
        <div className="space-y-4">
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
            onToggleSection={() =>
              setExpandedSections((prev) => ({ ...prev, relays: !prev.relays }))
            }
            onSelectRelay={(rid) => {
              setSelectedRelayId(rid);
              if (rid) setSelectedItemKind('relay');
            }}
            onCreateRelay={handleAddRelay}
            onUpdateRelay={handleUpdateRelay}
            onDeleteRelay={handleDeleteRelay}
          />

          {/* 2. Strategy Groups Workbench */}
          <section className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
              <button
                type="button"
                onClick={() =>
                  setExpandedSections((prev) => ({ ...prev, groups: !prev.groups }))
                }
                className="flex min-w-0 cursor-pointer items-center gap-2 text-left"
              >
                {expandedSections.groups ? (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                )}
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                  <Layers className="h-3.5 w-3.5" />
                </span>
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  策略组编排 (点选即展开编辑)
                </span>
                <Badge tone="indigo">{ir.groups.length}</Badge>
              </button>

              {!readOnly && (
                <Button size="xs" variant="outline" onClick={handleAddGroup}>
                  <Plus className="h-3 w-3" /> 新建策略组
                </Button>
              )}
            </div>

            {expandedSections.groups && (
              <div className="space-y-2 border-t border-slate-100 p-3 dark:border-slate-800">
                {filteredNormalGroups.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-400 dark:border-slate-700">
                    未找到匹配的策略组
                  </div>
                ) : (
                  <DndContext sensors={dndSensors} collisionDetection={closestCenter} onDragEnd={handleGroupDragEnd}>
                    <SortableContext items={filteredNormalGroups.map((g) => g.id)} strategy={verticalListSortingStrategy}>
                  {filteredNormalGroups.map((group) => {
                    const realIdx = ir.groups.findIndex((g) => g.id === group.id);
                    const isOpen = selectedItemKind === 'group' && selectedGroupId === group.id;
                    const typeMeta = GROUP_TYPE_META[group.type];
                    const ruleStats = ruleCountsByTarget.get(`group:${group.id}`);
                    const inCycle = cycleResult.cycleGroupIds.has(group.id);
                    const showAdvanced = expandedAdvancedIds.has(group.id);

                    const groupRuleSets = ir.ruleSets.filter(
                      (rs) => rs.target.kind === 'group' && rs.target.groupId === group.id,
                    );
                    const groupCustomRules = ir.customRules.filter(
                      (cr) => cr.target.kind === 'group' && cr.target.groupId === group.id,
                    );

                    return (
                      <SortableGroupItem
                        key={group.id}
                        id={group.id}
                        disabled={readOnly}
                        className={`rounded-xl border transition-colors ${
                          inCycle
                            ? 'border-rose-300 bg-rose-50/40 dark:border-rose-900 dark:bg-rose-950/20'
                            : isOpen
                              ? 'border-indigo-400 bg-indigo-50/30 dark:border-indigo-600 dark:bg-indigo-950/20'
                              : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-800/35'
                        }`}
                      >
                        {(dragHandleProps) => (
                        <>
                        {/* Compact Group Header Row */}
                        <div
                          onClick={() => {
                            setSelectedItemKind('group');
                            onSelectGroupId(isOpen ? null : group.id);
                          }}
                          className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            {!readOnly && (
                              <span {...dragHandleProps} onClick={(e) => e.stopPropagation()} className="inline-flex cursor-grab active:cursor-grabbing">
                                <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-300 hover:text-slate-500 dark:text-slate-600" />
                              </span>
                            )}
                            {isOpen ? (
                              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                            )}
                            {group.icon ? (
                              <img
                                src={group.icon}
                                alt=""
                                className="h-4 w-4 shrink-0 rounded object-contain"
                                loading="lazy"
                                onError={(e) => {
                                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                                }}
                              />
                            ) : null}
                            <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {group.name}
                            </span>
                            <Badge tone={typeMeta.tone}>{typeMeta.shortLabel}</Badge>
                            {group.dialer && <Badge tone="violet">旧版链式</Badge>}
                            {inCycle && <Badge tone="rose">环路</Badge>}
                          </div>

                          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>{group.members.length} 成员</span>
                            <span>{ruleStats?.enabled ?? 0} 规则</span>
                            {!readOnly && (
                              <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  disabled={realIdx <= 0}
                                  onClick={() => moveGroup(realIdx, -1)}
                                  title="上移"
                                  className="rounded p-1 hover:bg-slate-200/70 disabled:opacity-30 dark:hover:bg-slate-700"
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={realIdx >= ir.groups.length - 1}
                                  onClick={() => moveGroup(realIdx, 1)}
                                  title="下移"
                                  className="rounded p-1 hover:bg-slate-200/70 disabled:opacity-30 dark:hover:bg-slate-700"
                                >
                                  <ArrowDown className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDuplicateGroup(group)}
                                  title="复制策略组"
                                  className="rounded p-1 hover:bg-slate-200/70 dark:hover:bg-slate-700"
                                >
                                  <Copy className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => requestDeleteGroup(group)}
                                  title="删除策略组"
                                  className="rounded p-1 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-950/60"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Inline Expanded Editor */}
                        {isOpen && (
                          <div className="space-y-3 border-t border-indigo-200/60 bg-white/90 p-3 dark:border-indigo-900/40 dark:bg-slate-900/90">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <FieldLabel label="策略组名称">
                                <Input
                                  disabled={readOnly}
                                  value={group.name}
                                  onChange={(e) =>
                                    updateGroup(group.id, (g) => ({ ...g, name: e.target.value }))
                                  }
                                />
                              </FieldLabel>
                              <FieldLabel label="调度类型">
                                <Select
                                  disabled={readOnly}
                                  value={group.type}
                                  onChange={(e) =>
                                    updateGroup(group.id, (g) => ({
                                      ...g,
                                      type: e.target.value as ProxyGroupSpec['type'],
                                    }))
                                  }
                                >
                                  <option value="select">手动选择 (select)</option>
                                  <option value="url-test">自动测速 (url-test)</option>
                                  <option value="fallback">故障转移 (fallback)</option>
                                  <option value="load-balance">负载均衡 (load-balance)</option>
                                </Select>
                              </FieldLabel>
                            </div>

                            {group.type === 'load-balance' && (
                              <FieldLabel label="均衡策略">
                                <Select
                                  disabled={readOnly}
                                  value={group.strategy ?? 'consistent-hashing'}
                                  onChange={(e) =>
                                    updateGroup(group.id, (g) => ({
                                      ...g,
                                      strategy: e.target.value as ProxyGroupSpec['strategy'],
                                    }))
                                  }
                                >
                                  <option value="consistent-hashing">consistent-hashing (按目标哈希)</option>
                                  <option value="round-robin">round-robin (轮询)</option>
                                  <option value="sticky-sessions">sticky-sessions (会话粘滞)</option>
                                </Select>
                              </FieldLabel>
                            )}

                            <GroupMemberBuilder
                              group={group}
                              allGroups={selectableGroups}
                              sources={sources}
                              manualNodes={manualNodes}
                              readOnly={readOnly}
                              onChangeMembers={(nextMembers) =>
                                updateGroup(group.id, (g) => ({ ...g, members: nextMembers }))
                              }
                              onChangeQualitySort={(qualitySort) =>
                                updateGroup(group.id, (g) => ({ ...g, qualitySort }))
                              }
                            />

                            {/* Bound rules summary + quick bind */}
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
                              <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                                <span className="font-medium">本组已绑规则:</span>
                                {groupRuleSets.length === 0 && groupCustomRules.length === 0 ? (
                                  <span className="text-slate-400">暂无</span>
                                ) : (
                                  <>
                                    {groupRuleSets.slice(0, 5).map((rs) => (
                                      <Badge key={rs.id} tone="neutral">
                                        {rs.name}
                                      </Badge>
                                    ))}
                                    {groupCustomRules.slice(0, 3).map((cr) => (
                                      <Badge key={cr.id} tone="amber">
                                        {cr.type},{cr.value}
                                      </Badge>
                                    ))}
                                    {groupRuleSets.length + groupCustomRules.length > 8 && (
                                      <span className="text-[10px] text-slate-400">
                                        等 {groupRuleSets.length + groupCustomRules.length} 条
                                      </span>
                                    )}
                                  </>
                                )}
                              </div>
                              {!readOnly && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Button
                                    size="xs"
                                    variant="outline"
                                    onClick={() => openCustomRuleEditor(`group:${group.id}`)}
                                  >
                                    <Plus className="h-3 w-3" /> 自定义规则
                                  </Button>
                                  <Button
                                    size="xs"
                                    variant="outline"
                                    onClick={() => openCatalogForTarget({ kind: 'group', groupId: group.id })}
                                  >
                                    <Plus className="h-3 w-3" /> 从规则库绑规则
                                  </Button>
                                </div>
                              )}
                            </div>

                            {/* Progressive Disclosure: Advanced Parameters */}
                            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800">
                              <button
                                type="button"
                                onClick={() => toggleAdvanced(group.id)}
                                className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-[11px] font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                              >
                                <span className="inline-flex items-center gap-1.5">
                                  <Settings2 className="h-3.5 w-3.5" />
                                  高级参数 (图标 / 测速参数 / 弱区域折叠 / ID)
                                </span>
                                {showAdvanced ? (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5" />
                                )}
                              </button>

                              {showAdvanced && (
                                <div className="space-y-3 border-t border-slate-100 p-3 dark:border-slate-800">
                                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                    <FieldLabel label="内部 ID (规则绑定标识)">
                                      <Input disabled value={group.id} className="font-mono text-xs opacity-70" />
                                    </FieldLabel>
                                    <FieldLabel label="客户端图标 URL">
                                      <div className="flex items-center gap-1.5">
                                        <Input
                                          disabled={readOnly}
                                          value={group.icon ?? ''}
                                          onChange={(e) =>
                                            updateGroup(group.id, (g) => ({
                                              ...g,
                                              icon: e.target.value || undefined,
                                            }))
                                          }
                                          placeholder="https://.../icon.png"
                                          className="font-mono text-xs"
                                        />
                                        {!readOnly && (
                                          <Select
                                            value=""
                                            onChange={(e) => {
                                              if (e.target.value) {
                                                updateGroup(group.id, (g) => ({
                                                  ...g,
                                                  icon: qureIconUrl(e.target.value),
                                                }));
                                              }
                                            }}
                                            className="w-28 text-xs"
                                          >
                                            <option value="">Qure...</option>
                                            {QURE_ICON_RULES.map((qRule) => (
                                              <option key={`${qRule.keyword}-${qRule.file}`} value={qRule.file}>
                                                {qRule.keyword} ({qRule.file})
                                              </option>
                                            ))}
                                          </Select>
                                        )}
                                        {group.icon ? (
                                          <img
                                            src={group.icon}
                                            alt=""
                                            className="h-6 w-6 rounded border border-slate-200 object-contain dark:border-slate-700"
                                          />
                                        ) : (
                                          <ImageIcon className="h-4 w-4 shrink-0 text-slate-400" />
                                        )}
                                      </div>
                                    </FieldLabel>
                                  </div>

                                  {group.type !== 'select' && (
                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                      <FieldLabel label="测速 URL (留空继承全局)">
                                        <Input
                                          disabled={readOnly}
                                          value={group.healthCheck?.url ?? ''}
                                          onChange={(e) =>
                                            updateGroup(group.id, (g) => ({
                                              ...g,
                                              healthCheck: {
                                                ...g.healthCheck,
                                                url: e.target.value || undefined,
                                              },
                                            }))
                                          }
                                          placeholder={ir.groupDefaults.testUrl}
                                          className="text-xs"
                                        />
                                      </FieldLabel>
                                      <FieldLabel label="测速间隔 (秒)">
                                        <Input
                                          type="number"
                                          disabled={readOnly}
                                          value={group.healthCheck?.intervalSec ?? ''}
                                          onChange={(e) =>
                                            updateGroup(group.id, (g) => ({
                                              ...g,
                                              healthCheck: {
                                                ...g.healthCheck,
                                                intervalSec: e.target.value
                                                  ? Number(e.target.value)
                                                  : undefined,
                                              },
                                            }))
                                          }
                                          placeholder={String(ir.groupDefaults.intervalSec)}
                                          className="text-xs"
                                        />
                                      </FieldLabel>
                                      <FieldLabel label="容差 (ms)">
                                        <Input
                                          type="number"
                                          disabled={readOnly}
                                          value={group.healthCheck?.toleranceMs ?? ''}
                                          onChange={(e) =>
                                            updateGroup(group.id, (g) => ({
                                              ...g,
                                              healthCheck: {
                                                ...g.healthCheck,
                                                toleranceMs: e.target.value
                                                  ? Number(e.target.value)
                                                  : undefined,
                                              },
                                            }))
                                          }
                                          placeholder={String(ir.groupDefaults.toleranceMs)}
                                          className="text-xs"
                                        />
                                      </FieldLabel>
                                    </div>
                                  )}

                                  <FieldLabel label="旧版前置拨号 (dialer-proxy，建议使用上方“中转代理组”)">
                                    <Select
                                      disabled={readOnly}
                                      value={group.dialer?.kind === 'group' ? group.dialer.groupId : ''}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        if (!val) {
                                          updateGroup(group.id, (g) => ({ ...g, dialer: null }));
                                          return;
                                        }
                                        if (wouldDialerCreateCycle(ir.groups, group.id, val)) return;
                                        updateGroup(group.id, (g) => ({
                                          ...g,
                                          dialer: { kind: 'group', groupId: val },
                                        }));
                                      }}
                                    >
                                      <option value="">不使用旧版拨号</option>
                                      {ir.groups
                                        .filter((g) => g.id !== group.id)
                                        .map((g) => (
                                          <option key={g.id} value={g.id}>
                                            经由：{g.name}
                                          </option>
                                        ))}
                                    </Select>
                                  </FieldLabel>

                                  <div className="flex flex-wrap gap-4">
                                    <Switch
                                      disabled={readOnly}
                                      checked={group.hidden}
                                      onChange={(v) =>
                                        updateGroup(group.id, (g) => ({ ...g, hidden: v }))
                                      }
                                      label="客户端隐藏此组"
                                    />
                                    <Switch
                                      disabled={readOnly}
                                      checked={group.foldWhenWeak}
                                      onChange={(v) =>
                                        updateGroup(group.id, (g) => ({ ...g, foldWhenWeak: v }))
                                      }
                                      label="节点稀少时并入「其他」"
                                    />
                                    <Switch
                                      disabled={readOnly}
                                      checked={group.isFallbackOtherGroup}
                                      onChange={(v) =>
                                        updateGroup(group.id, (g) => ({
                                          ...g,
                                          isFallbackOtherGroup: v,
                                        }))
                                      }
                                      label="作为兜底汇总桶"
                                    />
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                        </>
                        )}
                      </SortableGroupItem>
                    );
                  })}
                    </SortableContext>
                  </DndContext>
                )}
              </div>
            )}
          </section>

          {/* 3. Routing Rule Flow */}
          <section className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
              <button
                type="button"
                onClick={() =>
                  setExpandedSections((prev) => ({ ...prev, rules: !prev.rules }))
                }
                className="flex min-w-0 cursor-pointer items-center gap-2 text-left"
              >
                {expandedSections.rules ? (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                )}
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                  <ListOrdered className="h-3.5 w-3.5" />
                </span>
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  分流规则流 (自上而下匹配，可改目标组与排序)
                </span>
                <Badge tone="emerald">{ir.customRules.length + ir.ruleSets.length}</Badge>
              </button>

              <div className="flex flex-wrap items-center gap-1.5">
                {activeTargetGroupIdForFilter && (
                  <button
                    type="button"
                    onClick={() => setFilterRulesBySelected((v) => !v)}
                    className={`cursor-pointer rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                      filterRulesBySelected
                        ? 'border-indigo-500 bg-indigo-600 text-white'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {filterRulesBySelected ? '显示全部规则' : '仅看选中组规则'}
                  </button>
                )}
                {!readOnly && (
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      if (!expandedSections.rules) {
                        openCustomRuleEditor();
                      } else {
                        setShowAddCustomRule((v) => !v);
                      }
                    }}
                  >
                    <Plus className="h-3 w-3" /> 自定义分流规则
                  </Button>
                )}
              </div>
            </div>

            {expandedSections.rules && (
              <div className="space-y-2.5 border-t border-slate-100 p-3 dark:border-slate-800">
                <div
                  id="custom-rules-editor"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-800/40"
                >
                  <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300">
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      自定义分流规则 ({ir.customRules.length}) / 规则集 ({ir.ruleSets.length})
                    </span>
                    <span className="text-slate-400 dark:text-slate-500">
                      支持 DOMAIN-SUFFIX、IP-CIDR、GEOIP、PROCESS-NAME 等单条规则
                    </span>
                  </div>
                  {!readOnly && !showAddCustomRule && (
                    <button
                      type="button"
                      onClick={() => openCustomRuleEditor()}
                      className="cursor-pointer font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      + 立即添加
                    </button>
                  )}
                </div>

                {/* Inline Quick Custom Rule Form */}
                {showAddCustomRule && !readOnly && (
                  <div className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/40 p-2.5 dark:border-indigo-800/60 dark:bg-indigo-950/25">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                      <Select
                        value={newRuleType}
                        onChange={(e) => setNewRuleType(e.target.value as CustomRuleType)}
                        className="h-8 text-xs sm:col-span-3"
                      >
                        {CUSTOM_RULE_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </Select>
                      <Input
                        value={newRuleValue}
                        onChange={(e) => setNewRuleValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addCustomRule();
                          }
                        }}
                        placeholder={CUSTOM_RULE_PLACEHOLDERS[newRuleType]}
                        className="h-8 font-mono text-xs sm:col-span-4"
                      />
                      <Select
                        value={newRuleTargetVal}
                        onChange={(e) => setNewRuleTargetVal(e.target.value)}
                        className="h-8 text-xs sm:col-span-3"
                      >
                        {targetOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </Select>
                      <div className="flex items-center justify-end gap-1.5 sm:col-span-2">
                        <Select
                          value={newRulePosition}
                          onChange={(e) =>
                            setNewRulePosition(e.target.value as 'top' | 'before-final')
                          }
                          className="h-8 w-20 text-[11px]"
                        >
                          <option value="top">置顶</option>
                          <option value="before-final">垫底</option>
                        </Select>
                        <Button size="xs" disabled={!newRuleValue.trim()} onClick={addCustomRule}>
                          添加
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>
                        示例:{' '}
                        <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-indigo-700 dark:bg-slate-900 dark:text-indigo-300">
                          {newRuleType},{CUSTOM_RULE_PLACEHOLDERS[newRuleType].replace(/^例如\s*/, '')}
                        </code>{' '}
                        (置顶规则优先生效，垫底规则紧邻 MATCH 之前生效)
                      </span>
                      {supportsNoResolve(newRuleType) && (
                        <Switch
                          checked={newRuleNoResolve}
                          onChange={setNewRuleNoResolve}
                          label="no-resolve (跳过本地 DNS 解析)"
                        />
                      )}
                    </div>
                  </div>
                )}

                {/* Unified Rule Rows */}
                <div className="max-h-[32rem] space-y-1.5 overflow-y-auto pr-1">
                  {/* Top Custom Rules */}
                  {topCustomRules.map((rule, idx) => {
                    const label = `${rule.type},${rule.value}`;
                    if (!matchesRuleSearchAndFilter(label, rule.target)) return null;
                    return (
                      <div
                        key={rule.id}
                        onMouseEnter={() =>
                          setHoveredRuleTargetGroupId(
                            rule.target.kind === 'group' ? rule.target.groupId : null,
                          )
                        }
                        onMouseLeave={() => setHoveredRuleTargetGroupId(null)}
                        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-xs ${
                          rule.enabled
                            ? 'border-amber-200/80 bg-amber-50/35 dark:border-amber-800/40 dark:bg-amber-950/15'
                            : 'border-slate-200 bg-slate-50 opacity-55 dark:border-slate-800 dark:bg-slate-800/30'
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <span className="w-6 font-mono text-[10px] text-slate-400">#{idx + 1}</span>
                          <Badge tone="amber">置顶</Badge>
                          <span className="truncate font-mono text-[11px] font-medium text-slate-800 dark:text-slate-200">
                            {label}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <Select
                            disabled={readOnly}
                            value={serializeTargetRef(rule.target)}
                            onChange={(e) => {
                              const nextTarget = parseTargetRef(e.target.value);
                              onChange({
                                ...ir,
                                customRules: ir.customRules.map((r) =>
                                  r.id === rule.id ? { ...r, target: nextTarget } : r,
                                ),
                              });
                            }}
                            className="h-7 w-40 text-[11px]"
                          >
                            {targetOptions.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </Select>
                          {!readOnly && (
                            <>
                              <Switch
                                checked={rule.enabled}
                                onChange={(v) =>
                                  onChange({
                                    ...ir,
                                    customRules: ir.customRules.map((r) =>
                                      r.id === rule.id ? { ...r, enabled: v } : r,
                                    ),
                                  })
                                }
                              />
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => reorderCustomRule('top', rule.id, -1)}
                                className="rounded p-1 text-slate-400 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-700"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={idx >= topCustomRules.length - 1}
                                onClick={() => reorderCustomRule('top', rule.id, 1)}
                                className="rounded p-1 text-slate-400 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-700"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onChange({
                                    ...ir,
                                    customRules: ir.customRules.filter((r) => r.id !== rule.id),
                                  })
                                }
                                className="rounded p-1 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-950/60"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* RuleSets */}
                  {ir.ruleSets.map((rs, rsIdx) => {
                    if (!matchesRuleSearchAndFilter(`${rs.name} ${rs.id}`, rs.target)) return null;
                    const catEntry = catalogMap.get(rs.catalogId ?? rs.id);
                    const globalIdx = topCustomRules.length + rsIdx + 1;
                    return (
                      <div
                        key={rs.id}
                        draggable={!readOnly}
                        onDragStart={() => !readOnly && setDragRuleSetIdx(rsIdx)}
                        onDragOver={(e) => {
                          if (!readOnly) e.preventDefault();
                        }}
                        onDrop={() => {
                          if (!readOnly && dragRuleSetIdx !== null) {
                            reorderRuleSet(dragRuleSetIdx, rsIdx);
                            setDragRuleSetIdx(null);
                          }
                        }}
                        onDragEnd={() => setDragRuleSetIdx(null)}
                        onMouseEnter={() =>
                          setHoveredRuleTargetGroupId(
                            rs.target.kind === 'group' ? rs.target.groupId : null,
                          )
                        }
                        onMouseLeave={() => setHoveredRuleTargetGroupId(null)}
                        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-xs ${
                          rs.enabled
                            ? 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                            : 'border-slate-200 bg-slate-50 opacity-55 dark:border-slate-800 dark:bg-slate-800/30'
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          {!readOnly && (
                            <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-slate-300 dark:text-slate-600" />
                          )}
                          <span className="w-6 font-mono text-[10px] text-slate-400">#{globalIdx}</span>
                          <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                            {rs.name}
                          </span>
                          <Badge tone="neutral">
                            {CATEGORY_LABELS[rs.category] ?? rs.category}
                          </Badge>
                          {catEntry?.collection && (
                            <span className="hidden text-[10px] text-slate-400 sm:inline">
                              {catEntry.collection}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <Select
                            disabled={readOnly}
                            value={serializeTargetRef(rs.target)}
                            onChange={(e) => {
                              const nextTarget = parseTargetRef(e.target.value);
                              onChange({
                                ...ir,
                                ruleSets: ir.ruleSets.map((item) =>
                                  item.id === rs.id ? { ...item, target: nextTarget } : item,
                                ),
                              });
                            }}
                            className="h-7 w-40 text-[11px]"
                          >
                            {targetOptions.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </Select>
                          {!readOnly && (
                            <>
                              <Switch
                                checked={rs.enabled}
                                onChange={(v) =>
                                  onChange({
                                    ...ir,
                                    ruleSets: ir.ruleSets.map((item) =>
                                      item.id === rs.id ? { ...item, enabled: v } : item,
                                    ),
                                  })
                                }
                              />
                              <button
                                type="button"
                                disabled={rsIdx === 0}
                                onClick={() => reorderRuleSet(rsIdx, rsIdx - 1)}
                                className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={rsIdx >= ir.ruleSets.length - 1}
                                onClick={() => reorderRuleSet(rsIdx, rsIdx + 1)}
                                className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onChange({
                                    ...ir,
                                    ruleSets: ir.ruleSets.filter((item) => item.id !== rs.id),
                                  })
                                }
                                className="rounded p-1 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-950/60"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* Before-final Custom Rules */}
                  {beforeFinalCustomRules.map((rule, idx) => {
                    const label = `${rule.type},${rule.value}`;
                    if (!matchesRuleSearchAndFilter(label, rule.target)) return null;
                    const globalIdx = topCustomRules.length + ir.ruleSets.length + idx + 1;
                    return (
                      <div
                        key={rule.id}
                        onMouseEnter={() =>
                          setHoveredRuleTargetGroupId(
                            rule.target.kind === 'group' ? rule.target.groupId : null,
                          )
                        }
                        onMouseLeave={() => setHoveredRuleTargetGroupId(null)}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-800/40"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <span className="w-6 font-mono text-[10px] text-slate-400">#{globalIdx}</span>
                          <Badge tone="sky">垫底</Badge>
                          <span className="truncate font-mono text-[11px] font-medium text-slate-800 dark:text-slate-200">
                            {label}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Select
                            disabled={readOnly}
                            value={serializeTargetRef(rule.target)}
                            onChange={(e) => {
                              const nextTarget = parseTargetRef(e.target.value);
                              onChange({
                                ...ir,
                                customRules: ir.customRules.map((r) =>
                                  r.id === rule.id ? { ...r, target: nextTarget } : r,
                                ),
                              });
                            }}
                            className="h-7 w-40 text-[11px]"
                          >
                            {targetOptions.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </Select>
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() =>
                                onChange({
                                  ...ir,
                                  customRules: ir.customRules.filter((r) => r.id !== rule.id),
                                })
                              }
                              className="rounded p-1 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-950/60"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* Locked MATCH Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/40 px-3 py-2 text-xs dark:border-indigo-800 dark:bg-indigo-950/20">
                    <div className="flex items-center gap-2">
                      <Lock className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                        MATCH (兜底规则，锁定在最后一行)
                      </span>
                    </div>
                    <Select
                      disabled={readOnly}
                      value={serializeTargetRef(ir.finalTarget)}
                      onChange={(e) =>
                        onChange({ ...ir, finalTarget: parseTargetRef(e.target.value) })
                      }
                      className="h-7 w-44 text-[11px]"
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
            )}
          </section>

          {/* Multi-Port Routing (Port Bindings) */}
          <section className="rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <button
                type="button"
                className="flex items-center gap-2 text-left text-sm font-semibold text-slate-900 dark:text-slate-100"
                onClick={() => setPortBindingsOpen((v) => !v)}
              >
                {portBindingsOpen ? (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                )}
                <span>多端口分流（Port Bindings）</span>
                <Badge tone={portBindings.length > 0 ? 'emerald' : 'neutral'}>
                  {portBindings.length}
                </Badge>
              </button>
              {!readOnly && (
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleAddPortBinding('sub-rules')}
                  >
                    <Plus className="h-3.5 w-3.5" /> 独立分流端口
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleAddPortBinding('direct-proxy')}
                  >
                    <Plus className="h-3.5 w-3.5" /> 纯直通端口
                  </Button>
                </div>
              )}
            </div>

            {portBindingsOpen && (
              <div className="space-y-3 border-t border-slate-100 px-4 py-3 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  支持 Mihomo（<code className="font-mono">listeners</code> + <code className="font-mono">sub-rules</code>）与 Sing-box（<code className="font-mono">inbounds</code>）。主端口（{ir.clientBase.mixedPort}）保持原有规则不变；新增端口可设为「独立子规则」或「纯直通节点」。
                </p>

                {portBindings.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400 dark:border-slate-800">
                    暂未配置额外监听端口，点击右上角添加（如 17890 AI 分流 / 27890 纯直通）。
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {portBindings.map((binding) => (
                      <div
                        key={binding.id}
                        className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/40"
                      >
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                          <div className="sm:col-span-3">
                            <Input
                              value={binding.name}
                              disabled={readOnly}
                              placeholder="端口名称"
                              onChange={(e) =>
                                handleUpdatePortBinding(binding.id, { name: e.target.value })
                              }
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <Input
                              type="number"
                              min={1}
                              max={65535}
                              value={binding.port}
                              disabled={readOnly}
                              onChange={(e) => {
                                const parsed = Number.parseInt(e.target.value, 10);
                                if (!Number.isNaN(parsed)) {
                                  handleUpdatePortBinding(binding.id, { port: parsed });
                                }
                              }}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <Select
                              value={binding.protocol}
                              disabled={readOnly}
                              onChange={(e) =>
                                handleUpdatePortBinding(binding.id, {
                                  protocol: e.target.value as PortBindingProtocol,
                                })
                              }
                            >
                              <option value="mixed">mixed</option>
                              <option value="http">http</option>
                              <option value="socks">socks</option>
                            </Select>
                          </div>
                          <div className="sm:col-span-2">
                            <Select
                              value={binding.routingMode}
                              disabled={readOnly}
                              onChange={(e) =>
                                handleUpdatePortBinding(binding.id, {
                                  routingMode: e.target.value as PortBindingRoutingMode,
                                })
                              }
                            >
                              <option value="direct-proxy">纯直通节点</option>
                              <option value="sub-rules">独立子规则</option>
                            </Select>
                          </div>
                          <div className="sm:col-span-3">
                            <Select
                              value={serializeTargetRef(binding.target)}
                              disabled={readOnly}
                              onChange={(e) =>
                                handleUpdatePortBinding(binding.id, {
                                  target: parseTargetRef(e.target.value),
                                })
                              }
                            >
                              {targetOptions.map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                            </Select>
                          </div>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                          <div className="flex items-center gap-4">
                            <label className="inline-flex items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={binding.enabled}
                                disabled={readOnly}
                                onChange={(e) =>
                                  handleUpdatePortBinding(binding.id, { enabled: e.target.checked })
                                }
                              />
                              <span>启用</span>
                            </label>
                            {binding.routingMode === 'sub-rules' && (
                              <label className="inline-flex items-center gap-1.5">
                                <input
                                  type="checkbox"
                                  checked={binding.bypassLanAndCn}
                                  disabled={readOnly}
                                  onChange={(e) =>
                                    handleUpdatePortBinding(binding.id, {
                                      bypassLanAndCn: e.target.checked,
                                    })
                                  }
                                />
                                <span>内网及国内直连</span>
                              </label>
                            )}
                          </div>
                          {!readOnly && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleRemovePortBinding(binding.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* RIGHT: Always-Visible Client View Visual Graph */}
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

      {/* Rule Catalog Picker Modal */}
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

      {/* Safe Group Delete Reassignment Modal */}
      <Modal
        open={Boolean(pendingDeleteGroup)}
        onClose={() => setPendingDeleteGroup(null)}
        title={`安全删除策略组「${pendingDeleteGroup?.name ?? ''}」`}
        subtitle="该策略组仍被其他规则或策略组引用，请选择将其引用安全迁移到哪个替代目标"
      >
        {pendingDeleteGroup && deleteSummary && (
          <div className="space-y-4">
            <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
              <div className="font-semibold">检测到 {deleteSummary.totalCount} 处引用：</div>
              {deleteSummary.memberInGroups.length > 0 && (
                <div>作为成员被引用：{deleteSummary.memberInGroups.join('、')}</div>
              )}
              {deleteSummary.ruleSets.length > 0 && (
                <div>指向该组的规则集：{deleteSummary.ruleSets.slice(0, 5).join('、')}</div>
              )}
              {deleteSummary.customRules.length > 0 && (
                <div>指向该组的自定义规则：{deleteSummary.customRules.length} 条</div>
              )}
              {deleteSummary.isFinalTarget && <div>当前 MATCH 兜底策略指向此组</div>}
            </div>

            <FieldLabel label="删除后所有引用迁移到：">
              <Select
                value={reassignTargetVal}
                onChange={(e) => setReassignTargetVal(e.target.value)}
              >
                {targetOptions
                  .filter(
                    (o) =>
                      !targetsEqual(parseTargetRef(o.value), {
                        kind: 'group',
                        groupId: pendingDeleteGroup.id,
                      }),
                  )
                  .map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
              </Select>
            </FieldLabel>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <Button variant="outline" onClick={() => setPendingDeleteGroup(null)}>
                取消
              </Button>
              <Button variant="danger" onClick={confirmDeleteGroup}>
                迁移引用并删除
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
