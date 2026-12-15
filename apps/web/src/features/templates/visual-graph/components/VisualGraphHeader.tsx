import type { ClientViewSnapshot, Diagnostic, SourceSummaryDto } from '@subdeck/shared';
import { GitBranch, Layers, Loader2 } from 'lucide-react';
import { Badge, Select } from '@/components/ui/Primitives';

export function VisualGraphHeader({
  isFetching,
  clientView,
  targetClient,
  setTargetClient,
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
  clientView: ClientViewSnapshot | undefined;
  targetClient: 'mihomo' | 'singbox';
  setTargetClient: (c: 'mihomo' | 'singbox') => void;
  sourceFilter: string;
  setSourceFilter: (s: string) => void;
  enabledSources: SourceSummaryDto[];
  viewMode: 'cards' | 'topology';
  setViewMode: (m: 'cards' | 'topology') => void;
  allExpanded: boolean;
  expandAll: () => void;
  collapseAll: () => void;
  cycleDiagnostics: Diagnostic[];
}) {
  return (
    <>
      {/* Sticky Header Bar */}
      <div className="space-y-2.5 border-b border-slate-100 p-3.5 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Layers className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                客户端实际策略视图
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                代理软件最终加载到的真实策略组、默认出口与节点命中
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {isFetching && <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />}
            {clientView && (
              <>
                <Badge tone="indigo">{clientView.groups.length} 个策略组</Badge>
                <Badge tone="emerald">{clientView.survivingNodeCount} 节点</Badge>
              </>
            )}
          </div>
        </div>

        {/* Client, Source & View Toggle Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
              {(['mihomo', 'singbox'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setTargetClient(fmt)}
                  className={`cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    targetClient === fmt
                      ? 'bg-white text-indigo-600 shadow-2xs dark:bg-slate-900 dark:text-indigo-400'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {fmt === 'mihomo' ? 'Clash / Mihomo' : 'Sing-box 1.12+'}
                </button>
              ))}
            </div>

            <Select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="h-7 w-40 text-[11px]"
            >
              <option value="all">全部启用订阅源</option>
              {enabledSources.map((src) => (
                <option key={src.id} value={src.id}>
                  {src.name} ({src.nodeCount})
                </option>
              ))}
            </Select>
          </div>

          <div className="flex items-center gap-1.5">
            {viewMode === 'cards' && clientView && clientView.groups.length > 0 && (
              <button
                type="button"
                onClick={allExpanded ? collapseAll : expandAll}
                className="cursor-pointer rounded-lg border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {allExpanded ? '全部收起' : '全部展开'}
              </button>
            )}
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                  viewMode === 'cards'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                策略卡片
              </button>
              <button
                type="button"
                onClick={() => setViewMode('topology')}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                  viewMode === 'topology'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                <GitBranch className="h-3 w-3" /> DAG 拓扑
              </button>
            </div>
          </div>
        </div>

        {cycleDiagnostics.length > 0 && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            {cycleDiagnostics[0]!.message}
          </div>
        )}
      </div>
    </>
  );
}
