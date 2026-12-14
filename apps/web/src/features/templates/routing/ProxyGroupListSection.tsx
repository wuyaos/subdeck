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
import { QURE_ICON_RULES, qureIconUrl } from '@subdeck/shared/presets';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Copy,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Plus,
  Settings2,
  Trash2,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge, Button, FieldLabel, Input, Select, Switch } from '@/components/ui/Primitives';
import { GroupMemberBuilder } from '../GroupMemberBuilder';
import { GROUP_TYPE_META, wouldDialerCreateCycle } from '../strategy-utils';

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
                        <>
                          {/* Compact Group Header Row */}
                          <div
                            onClick={() => onSelectGroup(isOpen ? null : group.id)}
                            className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              {!readOnly && (
                                <span
                                  {...dragHandleProps}
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex cursor-grab active:cursor-grabbing"
                                >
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
                                <div
                                  className="flex items-center gap-0.5"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    disabled={realIdx <= 0}
                                    onClick={() => onMoveGroup(realIdx, -1)}
                                    title="上移"
                                    className="rounded p-1 hover:bg-slate-200/70 disabled:opacity-30 dark:hover:bg-slate-700"
                                  >
                                    <ArrowUp className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={realIdx >= ir.groups.length - 1}
                                    onClick={() => onMoveGroup(realIdx, 1)}
                                    title="下移"
                                    className="rounded p-1 hover:bg-slate-200/70 disabled:opacity-30 dark:hover:bg-slate-700"
                                  >
                                    <ArrowDown className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDuplicateGroup(group)}
                                    title="复制策略组"
                                    className="rounded p-1 hover:bg-slate-200/70 dark:hover:bg-slate-700"
                                  >
                                    <Copy className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onRequestDeleteGroup(group)}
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
                                      onUpdateGroup(group.id, (g) => ({
                                        ...g,
                                        name: e.target.value,
                                      }))
                                    }
                                  />
                                </FieldLabel>
                                <FieldLabel label="调度类型">
                                  <Select
                                    disabled={readOnly}
                                    value={group.type}
                                    onChange={(e) =>
                                      onUpdateGroup(group.id, (g) => ({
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
                                      onUpdateGroup(group.id, (g) => ({
                                        ...g,
                                        strategy: e.target.value as ProxyGroupSpec['strategy'],
                                      }))
                                    }
                                  >
                                    <option value="consistent-hashing">
                                      consistent-hashing (按目标哈希)
                                    </option>
                                    <option value="round-robin">round-robin (轮询)</option>
                                    <option value="sticky-sessions">
                                      sticky-sessions (会话粘滞)
                                    </option>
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
                                  onUpdateGroup(group.id, (g) => ({ ...g, members: nextMembers }))
                                }
                                onChangeQualitySort={(qualitySort) =>
                                  onUpdateGroup(group.id, (g) => ({ ...g, qualitySort }))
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
                                      onClick={() => onOpenCustomRuleEditor(`group:${group.id}`)}
                                    >
                                      <Plus className="h-3 w-3" /> 自定义规则
                                    </Button>
                                    <Button
                                      size="xs"
                                      variant="outline"
                                      onClick={() =>
                                        onOpenCatalogForTarget({ kind: 'group', groupId: group.id })
                                      }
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
                                  onClick={() => onToggleAdvanced(group.id)}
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
                                        <Input
                                          disabled
                                          value={group.id}
                                          className="font-mono text-xs opacity-70"
                                        />
                                      </FieldLabel>
                                      <FieldLabel label="客户端图标 URL">
                                        <div className="flex items-center gap-1.5">
                                          <Input
                                            disabled={readOnly}
                                            value={group.icon ?? ''}
                                            onChange={(e) =>
                                              onUpdateGroup(group.id, (g) => ({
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
                                                  onUpdateGroup(group.id, (g) => ({
                                                    ...g,
                                                    icon: qureIconUrl(e.target.value),
                                                  }));
                                                }
                                              }}
                                              className="w-28 text-xs"
                                            >
                                              <option value="">Qure...</option>
                                              {QURE_ICON_RULES.map((qRule) => (
                                                <option
                                                  key={`${qRule.keyword}-${qRule.file}`}
                                                  value={qRule.file}
                                                >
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
                                              onUpdateGroup(group.id, (g) => ({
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
                                              onUpdateGroup(group.id, (g) => ({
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
                                              onUpdateGroup(group.id, (g) => ({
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
                                        value={
                                          group.dialer?.kind === 'group' ? group.dialer.groupId : ''
                                        }
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          if (!val) {
                                            onUpdateGroup(group.id, (g) => ({
                                              ...g,
                                              dialer: null,
                                            }));
                                            return;
                                          }
                                          if (wouldDialerCreateCycle(ir.groups, group.id, val)) {
                                            return;
                                          }
                                          onUpdateGroup(group.id, (g) => ({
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
                                          onUpdateGroup(group.id, (g) => ({ ...g, hidden: v }))
                                        }
                                        label="客户端隐藏此组"
                                      />
                                      <Switch
                                        disabled={readOnly}
                                        checked={group.foldWhenWeak}
                                        onChange={(v) =>
                                          onUpdateGroup(group.id, (g) => ({
                                            ...g,
                                            foldWhenWeak: v,
                                          }))
                                        }
                                        label="节点稀少时并入「其他」"
                                      />
                                      <Switch
                                        disabled={readOnly}
                                        checked={group.isFallbackOtherGroup}
                                        onChange={(v) =>
                                          onUpdateGroup(group.id, (g) => ({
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
  );
}
