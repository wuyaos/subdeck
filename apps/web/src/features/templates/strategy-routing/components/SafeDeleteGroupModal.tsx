import { Button, FieldLabel, Modal, Select } from '@/components/ui/Primitives';
import { parseTargetRef, targetsEqual } from '../../strategy-utils';
import type { StrategyRoutingState } from '../hooks/useStrategyRoutingState';

interface SafeDeleteGroupModalProps {
  state: StrategyRoutingState;
  confirmDeleteGroup: () => void;
}

export function SafeDeleteGroupModal({ state, confirmDeleteGroup }: SafeDeleteGroupModalProps) {
  const {
    pendingDeleteGroup,
    setPendingDeleteGroup,
    deleteSummary,
    reassignTargetVal,
    setReassignTargetVal,
    targetOptions,
  } = state;
  return (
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
  );
}
