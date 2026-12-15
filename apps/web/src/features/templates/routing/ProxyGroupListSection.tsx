import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type {
  ManualNodeDto,
  ProxyGroupSpec,
  SourceSummaryDto,
  TargetRef,
  TemplateIRv1,
} from '@subdeck/shared';
import { ChevronDown, ChevronRight, Layers, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge, Button } from '@/components/ui/Primitives';
import { GROUP_TYPE_META } from '../strategy-utils';
import { ProxyGroupRowCard } from './ProxyGroupRowCard';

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

export function ProxyGroupListSection({
  ir,
  readOnly,
  expanded,
  onToggleExpanded,
  filteredGroups,
  selectedItemKind,
  selectedGroupId,
  onSelectGroup,
  selectableGroups,
  sources,
  manualNodes,
  ruleCountsByTarget,
  cycleGroupIds,
  expandedAdvancedIds,
  onToggleAdvanced,
  onAddGroup,
  onUpdateGroup,
  onMoveGroup,
  onDragReorderGroup,
  onDuplicateGroup,
  onRequestDeleteGroup,
  onOpenCustomRuleEditor,
  onOpenCatalogForTarget,
}: {
  ir: TemplateIRv1;
  readOnly: boolean;
  expanded: boolean;
  onToggleExpanded: () => void;
  filteredGroups: readonly ProxyGroupSpec[];
  selectedItemKind: 'group' | 'relay';
  selectedGroupId: string | null;
  onSelectGroup: (groupId: string | null) => void;
  selectableGroups: ProxyGroupSpec[];
  sources: SourceSummaryDto[];
  manualNodes: ManualNodeDto[];
  ruleCountsByTarget: ReadonlyMap<string, { total: number; enabled: number }>;
  cycleGroupIds: ReadonlySet<string>;
  expandedAdvancedIds: ReadonlySet<string>;
  onToggleAdvanced: (groupId: string) => void;
  onAddGroup: () => void;
  onUpdateGroup: (groupId: string, updater: (g: ProxyGroupSpec) => ProxyGroupSpec) => void;
  onMoveGroup: (idx: number, delta: -1 | 1) => void;
  onDragReorderGroup: (activeId: string, overId: string) => void;
  onDuplicateGroup: (group: ProxyGroupSpec) => void;
  onRequestDeleteGroup: (group: ProxyGroupSpec) => void;
  onOpenCustomRuleEditor: (targetVal: string) => void;
  onOpenCatalogForTarget: (target: TargetRef) => void;
}) {
  const dndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const handleGroupDragEnd = (event: DragEndEvent) => {
    if (readOnly) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    onDragReorderGroup(String(active.id), String(over.id));
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
        <button
          type="button"
          onClick={onToggleExpanded}
          className="flex min-w-0 cursor-pointer items-center gap-2 text-left"
        >
          {expanded ? (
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
          <Button size="xs" variant="outline" onClick={onAddGroup}>
            <Plus className="h-3 w-3" /> 新建策略组
          </Button>
        )}
      </div>

      {expanded && (
        <div className="space-y-2 border-t border-slate-100 p-3 dark:border-slate-800">
          {filteredGroups.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-400 dark:border-slate-700">
              未找到匹配的策略组
            </div>
          ) : (
            <DndContext
              sensors={dndSensors}
              collisionDetection={closestCenter}
              onDragEnd={handleGroupDragEnd}
            >
              <SortableContext
                items={filteredGroups.map((g) => g.id)}
                strategy={verticalListSortingStrategy}
              >
                {filteredGroups.map((group) => {
                  const realIdx = ir.groups.findIndex((g) => g.id === group.id);
                  const isOpen = selectedItemKind === 'group' && selectedGroupId === group.id;
                  const typeMeta = GROUP_TYPE_META[group.type];
                  const ruleStats = ruleCountsByTarget.get(`group:${group.id}`);
                  const inCycle = cycleGroupIds.has(group.id);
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
                        <ProxyGroupRowCard
                          group={group}
                          readOnly={readOnly}
                          isOpen={isOpen}
                          inCycle={inCycle}
                          showAdvanced={showAdvanced}
                          dragHandleProps={dragHandleProps}
                          realIdx={realIdx}
                          typeMeta={typeMeta}
                          ruleStats={ruleStats}
                          groupRuleSets={groupRuleSets}
                          groupCustomRules={groupCustomRules}
                          ir={ir}
                          selectableGroups={selectableGroups}
                          sources={sources}
                          manualNodes={manualNodes}
                          onSelectGroup={onSelectGroup}
                          onUpdateGroup={onUpdateGroup}
                          onMoveGroup={onMoveGroup}
                          onDuplicateGroup={onDuplicateGroup}
                          onRequestDeleteGroup={onRequestDeleteGroup}
                          onToggleAdvanced={onToggleAdvanced}
                          onOpenCustomRuleEditor={onOpenCustomRuleEditor}
                          onOpenCatalogForTarget={onOpenCatalogForTarget}
                        />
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
  );
}
