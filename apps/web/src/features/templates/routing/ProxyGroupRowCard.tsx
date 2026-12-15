import type {
  CustomRule,
  ManualNodeDto,
  ProxyGroupSpec,
  RuleSetBinding,
  SourceSummaryDto,
  TargetRef,
  TemplateIRv1,
} from '@subdeck/shared';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Copy,
  GripVertical,
  Plus,
  Trash2,
} from 'lucide-react';
import { Badge, Button, FieldLabel, Input, Select } from '@/components/ui/Primitives';
import { GroupMemberBuilder } from '../group-builder';
import type { GROUP_TYPE_META } from '../strategy-utils';
import { ProxyGroupAdvancedEditor } from './AddProxyGroupModal';

export function ProxyGroupRowCard({
  group,
  readOnly,
  isOpen,
  inCycle,
  showAdvanced,
  dragHandleProps,
  realIdx,
  typeMeta,
  ruleStats,
  groupRuleSets,
  groupCustomRules,
  ir,
  selectableGroups,
  sources,
  manualNodes,
  onSelectGroup,
  onUpdateGroup,
  onMoveGroup,
  onDuplicateGroup,
  onRequestDeleteGroup,
  onToggleAdvanced,
  onOpenCustomRuleEditor,
  onOpenCatalogForTarget,
}: {
  group: ProxyGroupSpec;
  readOnly: boolean;
  isOpen: boolean;
  inCycle: boolean;
  showAdvanced: boolean;
  dragHandleProps: Record<string, unknown>;
  realIdx: number;
  typeMeta: (typeof GROUP_TYPE_META)[ProxyGroupSpec['type']];
  ruleStats: { total: number; enabled: number } | undefined;
  groupRuleSets: RuleSetBinding[];
  groupCustomRules: CustomRule[];
  ir: TemplateIRv1;
  selectableGroups: ProxyGroupSpec[];
  sources: SourceSummaryDto[];
  manualNodes: ManualNodeDto[];
  onSelectGroup: (groupId: string | null) => void;
  onUpdateGroup: (groupId: string, updater: (g: ProxyGroupSpec) => ProxyGroupSpec) => void;
  onMoveGroup: (idx: number, delta: -1 | 1) => void;
  onDuplicateGroup: (group: ProxyGroupSpec) => void;
  onRequestDeleteGroup: (group: ProxyGroupSpec) => void;
  onToggleAdvanced: (groupId: string) => void;
  onOpenCustomRuleEditor: (targetVal: string) => void;
  onOpenCatalogForTarget: (target: TargetRef) => void;
}) {
  return (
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
            <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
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
                  onClick={() => onOpenCatalogForTarget({ kind: 'group', groupId: group.id })}
                >
                  <Plus className="h-3 w-3" /> 从规则库绑规则
                </Button>
              </div>
            )}
          </div>

          <ProxyGroupAdvancedEditor
            ir={ir}
            group={group}
            readOnly={readOnly}
            showAdvanced={showAdvanced}
            onToggleAdvanced={onToggleAdvanced}
            onUpdateGroup={onUpdateGroup}
          />
        </div>
      )}
    </>
  );
}
