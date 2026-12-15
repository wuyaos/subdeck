import type { ClientViewSnapshot, Diagnostic, SourceSummaryDto } from '@subdeck/shared';
import { Code2, GitBranch, Layers, Loader2 } from 'lucide-react';
import { Badge, Select } from '@/components/ui/Primitives';

export type InspectorTargetClient = 'mihomo' | 'mihomo-js' | 'singbox';
export type PlatformOverride = 'auto' | 'router' | 'desktop' | 'mobile';
export type InspectorViewMode = 'cards' | 'code' | 'topology';

export function VisualGraphHeader({
  isFetching,
  isSynced,
  clientView,
  targetClient,
  setTargetClient,
  platformFilter,
  setPlatformFilter,
  sourceFilter,
  setSourceFilter,
  enabledSources,
  viewMode,
  setViewMode,
  allExpanded,
  expandAll,
  collapseAll,
  cycleDiagnostics,
}: {
  isFetching: boolean;
  isSynced: boolean;
  clientView: ClientViewSnapshot | undefined;
  targetClient: InspectorTargetClient;
  setTargetClient: (c: InspectorTargetClient) => void;
  platformFilter: PlatformOverride;
  setPlatformFilter: (p: PlatformOverride) => void;
  sourceFilter: string;
  setSourceFilter: (s: string) => void;
  enabledSources: SourceSummaryDto[];
  viewMode: InspectorViewMode;
  setViewMode: (m: InspectorViewMode) => void;
  allExpanded: boolean;
  expandAll: () => void;
  collapseAll: () => void;
  cycleDiagnostics: Diagnostic[];
}) {
  return (
    <div className="space-y-2 border-b border-slate-100 p-2.5 dark:border-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
            <Layers className="h-3.5 w-3.5" />
          </span>
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            实时检视器
          </span>
          {isFetching ? (
            <Badge tone="indigo">
              <Loader2 className="h-3 w-3 animate-spin" /> 编译中…
            </Badge>
          ) : isSynced ? (
            <Badge tone="emerald">已同步</Badge>
          ) : null}
        </div>
        {clientView && (
          <div className="flex items-center gap-1">
            <Badge tone="indigo">{clientView.groups.length} 组</Badge>
            <Badge tone="emerald">{clientView.survivingNodeCount} 节点</Badge>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Select
          value={targetClient}
          onChange={(e) => setTargetClient(e.target.value as InspectorTargetClient)}
          className="h-7 w-auto text-[11px]"
        >
          <option value="mihomo">Mihomo</option>
          <option value="mihomo-js">Mihomo JS</option>
          <option value="singbox">Sing-box</option>
        </Select>
        <Select
          value={platformFilter}
          onChange={(e) => setPlatformFilter(e.target.value as PlatformOverride)}
          className="h-7 w-auto text-[11px]"
        >
          <option value="auto">自动端</option>
          <option value="router">路由器</option>
          <option value="desktop">桌面端</option>
          <option value="mobile">移动端</option>
        </Select>
        <Select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
          className="h-7 min-w-[110px] flex-1 text-[11px]"
        >
          <option value="all">全部启用源</option>
          {enabledSources.map((src) => (
            <option key={src.id} value={src.id}>
              {src.name} ({src.nodeCount})
            </option>
          ))}
        </Select>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setViewMode('cards')}
            disabled={targetClient === 'mihomo-js'}
            className={`cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-medium disabled:opacity-40 ${
              viewMode === 'cards'
                ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
            }`}
          >
            策略组
          </button>
          <button
            type="button"
            onClick={() => setViewMode('code')}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ${
              viewMode === 'code'
                ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
            }`}
          >
            <Code2 className="h-3 w-3" /> 实时源码
          </button>
          <button
            type="button"
            onClick={() => setViewMode('topology')}
            disabled={targetClient === 'mihomo-js'}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium disabled:opacity-40 ${
              viewMode === 'topology'
                ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
            }`}
          >
            <GitBranch className="h-3 w-3" /> 拓扑
          </button>
        </div>

        {viewMode === 'cards' && clientView && clientView.groups.length > 0 && (
          <button
            type="button"
            onClick={allExpanded ? collapseAll : expandAll}
            className="cursor-pointer rounded-md border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {allExpanded ? '全部收起' : '全部展开'}
          </button>
        )}
      </div>

      {cycleDiagnostics.length > 0 && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {cycleDiagnostics[0]!.message}
        </div>
      )}
    </div>
  );
}
