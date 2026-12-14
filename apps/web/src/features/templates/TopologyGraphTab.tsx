import type { TemplateIRv1 } from '@subdeck/shared';
import { useMemo } from 'react';
import { TopologyGraphView } from '@/components/TopologyGraph';
import { buildLocalTopologyGraph } from '@/lib/ir-utils';

export function TopologyGraphTab({
  ir,
  onJumpToGroup,
}: {
  ir: TemplateIRv1;
  onJumpToGroup: (groupId: string) => void;
}) {
  const graph = useMemo(() => buildLocalTopologyGraph(ir), [ir]);

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
        实时拓扑图：左侧为启用的分流规则集，中间/右侧为策略组及内置出站。紫色虚线表示
        <strong>链式代理 (dialer)</strong>，红色边框与连线表示<strong>依赖环路</strong>
        。点击任意策略组节点可跳转到编排编辑器。
      </div>
      <TopologyGraphView graph={graph} onSelectGroupId={onJumpToGroup} />
    </div>
  );
}
