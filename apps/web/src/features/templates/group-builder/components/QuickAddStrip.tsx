import type { BuiltinTarget, GroupMemberRef, ManualNodeDto, ProxyGroupSpec } from '@subdeck/shared';
import { Plus, Shield, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { Button, Select } from '@/components/ui/Primitives';
import { createEmptyMatcher } from '../../strategy-utils';

interface QuickAddStripProps {
  allowedBuiltins: BuiltinTarget[];
  allowSubGroups: boolean;
  existingBuiltins: ReadonlySet<BuiltinTarget>;
  existingGroupIds: ReadonlySet<string>;
  availableGroupsToAdd: readonly ProxyGroupSpec[];
  manualNodes: readonly ManualNodeDto[];
  readOnly: boolean;
  members: GroupMemberRef[];
  onChangeMembers: (nextMembers: GroupMemberRef[]) => void;
  removeMember: (index: number) => void;
  setExpandedDynamicIndices: (updater: (prev: Set<number>) => Set<number>) => void;
}

export function QuickAddStrip({
  allowedBuiltins,
  allowSubGroups,
  existingBuiltins,
  existingGroupIds,
  availableGroupsToAdd,
  manualNodes,
  readOnly,
  members,
  onChangeMembers,
  removeMember,
  setExpandedDynamicIndices,
}: QuickAddStripProps) {
  const [pickGroupId, setPickGroupId] = useState('');
  const [pickNodeId, setPickNodeId] = useState('');

  const toggleBuiltinChip = (target: BuiltinTarget) => {
    if (readOnly) return;
    if (existingBuiltins.has(target)) {
      const removeIdx = members.findIndex((m) => m.kind === 'builtin' && m.target === target);
      if (removeIdx >= 0) removeMember(removeIdx);
    } else {
      onChangeMembers([...members, { kind: 'builtin', target }]);
    }
  };

  const addSelectedSubGroup = (gid: string) => {
    if (readOnly || !gid) return;
    if (existingGroupIds.has(gid)) return;
    onChangeMembers([...members, { kind: 'group', groupId: gid }]);
    setPickGroupId('');
  };

  const addSelectedManualNode = (nid: string) => {
    if (readOnly || !nid) return;
    onChangeMembers([...members, { kind: 'node', nodeId: nid }]);
    setPickNodeId('');
  };

  const addDynamicFilter = () => {
    if (readOnly) return;
    const nextIndex = members.length;
    onChangeMembers([...members, { kind: 'dynamic', matcher: createEmptyMatcher() }]);
    setExpandedDynamicIndices((prev) => {
      const next = new Set(prev);
      next.add(nextIndex);
      return next;
    });
  };

  return (
    <>
      {/* Compact single-row quick-add strip */}
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-800/40">
          {allowedBuiltins.map((target) => {
            const active = existingBuiltins.has(target);
            return (
              <button
                key={target}
                type="button"
                onClick={() => toggleBuiltinChip(target)}
                className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors ${
                  active
                    ? 'border-indigo-500 bg-indigo-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-600'
                }`}
              >
                <Shield className="h-3 w-3" />
                {target}
                {active && <X className="h-3 w-3 opacity-80" />}
              </button>
            );
          })}

          {allowSubGroups && availableGroupsToAdd.length > 0 && (
            <Select
              value={pickGroupId}
              onChange={(e) => {
                const val = e.target.value;
                setPickGroupId(val);
                if (val) addSelectedSubGroup(val);
              }}
              className="h-7 w-36 text-[11px]"
            >
              <option value="">+ 子策略组...</option>
              {availableGroupsToAdd.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
          )}

          {manualNodes.length > 0 && (
            <Select
              value={pickNodeId}
              onChange={(e) => {
                const val = e.target.value;
                setPickNodeId(val);
                if (val) addSelectedManualNode(val);
              }}
              className="h-7 w-36 text-[11px]"
            >
              <option value="">+ 自建节点...</option>
              {manualNodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name} ({n.protocol})
                </option>
              ))}
            </Select>
          )}

          <Button
            size="xs"
            variant="outline"
            onClick={addDynamicFilter}
            className="ml-auto h-7 text-[11px]"
          >
            <Plus className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
            <Sparkles className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
            添加动态节点筛选
          </Button>
        </div>
      )}
    </>
  );
}
