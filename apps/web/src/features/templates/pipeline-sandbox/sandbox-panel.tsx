import { ArrowRight, Database, FlaskConical, Search, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge, Card, Input } from '@/components/ui/Primitives';
import { filterRenamedItems, type SandboxNodeBadge } from './sandbox-view';
import type { PipelineSandboxState } from './use-pipeline-sandbox';

function formatLatency(ms: number | null): string {
  if (ms === null) return '—';
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** 合并到重命名对照行右侧的紧凑体检状态徽章（地区 + 存活/延迟/离线）。 */
function InlineHealthBadge({ badge }: { badge: SandboxNodeBadge }) {
  const offline = badge.alive === false;
  return (
    <span className="flex shrink-0 items-center gap-1">
      {badge.region && (
        <span className="rounded bg-slate-200/70 px-1 py-0.5 text-[10px] text-slate-600 dark:bg-slate-700/70 dark:text-slate-300">
          {badge.region}
        </span>
      )}
      {offline ? (
        <span className="rounded bg-slate-200/70 px-1 py-0.5 text-[10px] text-slate-500 dark:bg-slate-700/70 dark:text-slate-400">
          离线
        </span>
      ) : (
        <span className="flex items-center gap-1 rounded bg-emerald-100/70 px-1 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          {formatLatency(badge.latencyMs)}
        </span>
      )}
    </span>
  );
}

/** 右侧实时清洗对比沙盒面板：支持全量搜索、仅看已改名与仅看含徽章筛选。 */
export function SandboxPanel({ sandbox }: { sandbox: PipelineSandboxState }) {
  const { mode, setMode, view, realPoolEmpty, realLoading, realError } = sandbox;
  const isReal = mode === 'real';
  const [keyword, setKeyword] = useState('');
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [onlyWithBadge, setOnlyWithBadge] = useState(false);

  const filteredItems = useMemo(
    () => filterRenamedItems(view.renamedItems, { keyword, onlyChanged, onlyWithBadge }),
    [view.renamedItems, keyword, onlyChanged, onlyWithBadge],
  );

  const excludedShown = isReal ? view.excludedNodes.slice(0, 30) : view.excludedNodes;
  const excludedHidden = view.excludedNodes.length - excludedShown.length;

  return (
    <Card className="sticky top-4 space-y-2.5 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
          <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
          实时清洗对比沙盒
        </div>
        <Badge tone="indigo">体检徽章注入 {view.stats.badgeInjectedCount}</Badge>
      </div>

      {/* 数据源切换：内置示例 / 真实节点池 */}
      <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
        <button
          type="button"
          onClick={() => setMode('sample')}
          className={`flex cursor-pointer items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
            !isReal
              ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400'
              : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
          }`}
        >
          <FlaskConical className="h-3.5 w-3.5" /> 内置示例节点
        </button>
        <button
          type="button"
          onClick={() => setMode('real')}
          className={`flex cursor-pointer items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
            isReal
              ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400'
              : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
          }`}
        >
          <Database className="h-3.5 w-3.5" /> 真实节点池
        </button>
      </div>

      {realPoolEmpty && (
        <div className="rounded-lg border border-amber-200/70 bg-amber-50/60 px-2.5 py-1.5 text-[11px] text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300">
          暂无可用真实节点：请先添加并启用订阅源（完成同步），或在「手动节点」中添加节点。
        </div>
      )}
      {realError && (
        <div className="rounded-lg border border-rose-200/70 bg-rose-50/60 px-2.5 py-1.5 text-[11px] text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/30 dark:text-rose-300">
          真实节点池加载失败：{realError}
        </div>
      )}
      {realLoading && (
        <div className="text-[11px] text-slate-500 dark:text-slate-400">正在加载真实节点池…</div>
      )}

      <div className={`grid gap-1.5 text-center text-xs ${isReal ? 'grid-cols-4' : 'grid-cols-3'}`}>
        <div className="rounded-lg bg-slate-50 p-1.5 dark:bg-slate-800/70">
          <div className="text-[10px] text-slate-500">输入</div>
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {view.stats.inputNodeCount}
          </div>
        </div>
        <div className="rounded-lg bg-rose-50/70 p-1.5 dark:bg-rose-950/30">
          <div className="text-[10px] text-rose-600 dark:text-rose-400">已过滤</div>
          <div className="font-semibold text-rose-700 dark:text-rose-300">
            {view.stats.filteredOutCount}
          </div>
        </div>
        {isReal && (
          <div className="rounded-lg bg-amber-50/70 p-1.5 dark:bg-amber-950/30">
            <div className="text-[10px] text-amber-600 dark:text-amber-400">已去重</div>
            <div className="font-semibold text-amber-700 dark:text-amber-300">
              {view.stats.dedupedCount}
            </div>
          </div>
        )}
        <div className="rounded-lg bg-emerald-50/70 p-1.5 dark:bg-emerald-950/30">
          <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
            {isReal ? '重命名后保留' : '最终保留'}
          </div>
          <div className="font-semibold text-emerald-700 dark:text-emerald-300">
            {view.stats.finalCount}
          </div>
        </div>
      </div>

      {excludedShown.length > 0 && (
        <div className="space-y-1">
          <div className="text-[11px] font-medium text-rose-600 dark:text-rose-400">已剔除节点</div>
          {excludedShown.map((ex, i) => (
            <div
              key={`${ex.name}-${i}`}
              title={ex.reason}
              className="flex items-center justify-between gap-2 rounded-md border border-rose-200/60 bg-rose-50/50 px-2 py-1 text-[11px] dark:border-rose-900/50 dark:bg-rose-950/20"
            >
              <span className="truncate text-slate-500 line-through">{ex.name}</span>
              <span className="shrink-0 text-[10px] text-rose-600 dark:text-rose-400">
                {ex.reason}
              </span>
            </div>
          ))}
          {excludedHidden > 0 && (
            <div className="text-[10px] text-slate-400">…另有 {excludedHidden} 条已省略</div>
          )}
        </div>
      )}

      {/* 搜索与筛选芯片 */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-300">
          <span>
            重命名逐行对比（{filteredItems.length} / {view.renamedItems.length} 条）
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative min-w-[120px] flex-1">
            <Search className="pointer-events-none absolute top-2 left-2 h-3.5 w-3.5 text-slate-400" />
            <Input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索节点 / 来源 / 地区..."
              className="h-7 pl-7 text-[11px]"
            />
          </div>
          <button
            type="button"
            onClick={() => setOnlyChanged((v) => !v)}
            className={`cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors ${
              onlyChanged
                ? 'border-indigo-500 bg-indigo-600 text-white'
                : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
            }`}
          >
            仅看已改名
          </button>
          <button
            type="button"
            onClick={() => setOnlyWithBadge((v) => !v)}
            className={`cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors ${
              onlyWithBadge
                ? 'border-emerald-500 bg-emerald-600 text-white'
                : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
            }`}
          >
            仅看含徽章
          </button>
        </div>

        <div className="max-h-[320px] space-y-1 overflow-y-auto pr-0.5">
          {filteredItems.map((item) => {
            const offline = item.healthBadge?.alive === false;
            return (
              <div
                key={item.nodeId}
                className={`rounded-md border px-2 py-1 text-[11px] ${
                  offline
                    ? 'border-slate-200/60 bg-slate-50/40 opacity-75 dark:border-slate-800 dark:bg-slate-900/40'
                    : 'border-slate-200/80 bg-slate-50/60 dark:border-slate-700/80 dark:bg-slate-800/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-slate-400">{item.rawName}</span>
                  {item.healthBadge && <InlineHealthBadge badge={item.healthBadge} />}
                </div>
                <div className="mt-0.5 flex items-center gap-1 font-medium text-slate-900 dark:text-slate-100">
                  <ArrowRight className="h-3 w-3 shrink-0 text-indigo-500" />
                  <span className="truncate">{item.finalName}</span>
                </div>
              </div>
            );
          })}
          {filteredItems.length === 0 && (
            <div className="rounded-lg border border-slate-200/80 px-2.5 py-2 text-[11px] text-slate-400 dark:border-slate-700/80">
              当前筛选条件下没有匹配的节点。
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
