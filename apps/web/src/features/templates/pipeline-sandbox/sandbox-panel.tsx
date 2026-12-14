import { ArrowRight, Database, FlaskConical, Sparkles } from 'lucide-react';
import { Badge, Card } from '@/components/ui/Primitives';
import {
  type PipelineSandboxState,
  REAL_NODE_LIST_LIMIT,
  type RealNodeListRow,
} from './use-pipeline-sandbox';

function formatLatency(ms: number | null): string {
  if (ms === null) return '—';
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** 真实池节点行的体检徽章：存活/延迟/地区，离线整行置灰。 */
function NodeBadgeRow({ row }: { row: RealNodeListRow }) {
  const { badge, node } = row;
  const offline = badge.alive === false;
  return (
    <div
      className={`flex items-center justify-between gap-2 rounded-md border px-2 py-1 text-[11px] ${
        offline
          ? 'border-slate-200/60 bg-slate-50/40 text-slate-400 opacity-70 dark:border-slate-800 dark:bg-slate-900/40'
          : 'border-slate-200/80 bg-slate-50/60 dark:border-slate-700/80 dark:bg-slate-800/50'
      }`}
    >
      <span
        className={`truncate ${offline ? 'text-slate-400' : 'text-slate-700 dark:text-slate-200'}`}
      >
        {node.name}
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        {badge.region && (
          <span className="rounded bg-slate-200/70 px-1 py-0.5 text-[10px] text-slate-600 dark:bg-slate-700/70 dark:text-slate-300">
            {badge.region}
          </span>
        )}
        {badge.alive === null ? (
          <span className="text-[10px] text-slate-400">未体检</span>
        ) : offline ? (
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
    </div>
  );
}

/** 右侧实时清洗对比沙盒面板（示例模式保持原有展示，真实池新增徽章与统计）。 */
export function SandboxPanel({ sandbox }: { sandbox: PipelineSandboxState }) {
  const {
    mode,
    setMode,
    view,
    realPoolEmpty,
    realLoading,
    realError,
    realNodeRows,
    realNodeTotal,
  } = sandbox;
  const isReal = mode === 'real';
  const excludedShown = isReal ? view.excludedNodes.slice(0, 30) : view.excludedNodes;
  const excludedHidden = view.excludedNodes.length - excludedShown.length;

  return (
    <Card className="sticky top-4 space-y-3 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
          <Sparkles className="h-4 w-4 text-indigo-500" />
          实时清洗对比沙盒
        </div>
        <Badge tone="indigo">本地毫秒级预览</Badge>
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
          disabled={realPoolEmpty}
          onClick={() => setMode('real')}
          className={`flex items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
            realPoolEmpty
              ? 'cursor-not-allowed text-slate-300 dark:text-slate-600'
              : isReal
                ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400'
                : 'cursor-pointer text-slate-500 hover:text-slate-700 dark:text-slate-400'
          }`}
        >
          <Database className="h-3.5 w-3.5" /> 真实节点池
        </button>
      </div>

      {realPoolEmpty && (
        <div className="rounded-lg border border-amber-200/70 bg-amber-50/60 px-2.5 py-2 text-[11px] text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300">
          暂无可用真实节点：请先添加并启用订阅源（完成同步），或在「手动节点」中添加节点。示例模式仍可预览。
        </div>
      )}
      {realError && (
        <div className="rounded-lg border border-rose-200/70 bg-rose-50/60 px-2.5 py-2 text-[11px] text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/30 dark:text-rose-300">
          真实节点池加载失败：{realError}
        </div>
      )}
      {realLoading && (
        <div className="text-[11px] text-slate-500 dark:text-slate-400">正在加载真实节点池…</div>
      )}

      <div className={`grid gap-2 text-center text-xs ${isReal ? 'grid-cols-4' : 'grid-cols-3'}`}>
        <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/70">
          <div className="text-[11px] text-slate-500">输入</div>
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {view.stats.inputNodeCount}
          </div>
        </div>
        <div className="rounded-lg bg-rose-50/70 p-2 dark:bg-rose-950/30">
          <div className="text-[11px] text-rose-600 dark:text-rose-400">已过滤</div>
          <div className="font-semibold text-rose-700 dark:text-rose-300">
            {view.stats.filteredOutCount}
          </div>
        </div>
        {isReal && (
          <div className="rounded-lg bg-amber-50/70 p-2 dark:bg-amber-950/30">
            <div className="text-[11px] text-amber-600 dark:text-amber-400">已去重</div>
            <div className="font-semibold text-amber-700 dark:text-amber-300">
              {view.stats.dedupedCount}
            </div>
          </div>
        )}
        <div className="rounded-lg bg-emerald-50/70 p-2 dark:bg-emerald-950/30">
          <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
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
              key={i}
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

      {isReal && realNodeRows.length > 0 && (
        <div className="space-y-1">
          <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
            节点池体检（{isReal ? `共 ${realNodeTotal} 个` : ''}，展示前{' '}
            {Math.min(realNodeTotal, REAL_NODE_LIST_LIMIT)} 个）
          </div>
          {realNodeRows.map((row) => (
            <NodeBadgeRow key={row.node.id} row={row} />
          ))}
        </div>
      )}

      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
          {isReal
            ? `重命名前后对照（clean_badges / custom 抽样前 ${view.renamedSamples.length} 条）`
            : '重命名逐行对比'}
        </div>
        {(isReal ? view.renamedSamples : view.renamePreview).map((item) => (
          <div
            key={item.nodeId}
            className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-2.5 py-1.5 text-[11px] dark:border-slate-700/80 dark:bg-slate-800/50"
          >
            <div className="truncate text-slate-400">{item.originalName}</div>
            <div className="mt-0.5 flex items-center gap-1 font-medium text-slate-900 dark:text-slate-100">
              <ArrowRight className="h-3 w-3 shrink-0 text-indigo-500" />
              <span className="truncate">{item.finalName}</span>
            </div>
          </div>
        ))}
        {isReal && view.renamePreview.length === 0 && (
          <div className="rounded-lg border border-slate-200/80 px-2.5 py-2 text-[11px] text-slate-400 dark:border-slate-700/80">
            过滤后没有节点可重命名：调整过滤条件或切换回示例模式。
          </div>
        )}
      </div>
    </Card>
  );
}
