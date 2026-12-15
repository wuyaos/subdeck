import type { SourceHealthScorecard } from '@subdeck/shared';
import { Activity } from 'lucide-react';

/** 订阅源卡片内的单行体检摘要条；点击直跳对应订阅源的质量体检视图。 */
export function SourceHealthSummaryStrip({
  scorecard,
  disabled = false,
  onInspect,
}: {
  scorecard?: SourceHealthScorecard;
  disabled?: boolean;
  onInspect?: () => void;
}) {
  const hasChecked = Boolean(scorecard && scorecard.checkedNodes > 0);
  const summaryText = disabled
    ? '已禁用订阅源不参与质量体检'
    : hasChecked && scorecard
      ? `存活 ${scorecard.aliveNodes}/${scorecard.totalNodes} · AI ${scorecard.aiUnlockedNodes} · 流媒体 ${scorecard.streamingUnlockedNodes} · 家宽 ${scorecard.residentialNodes}${
          scorecard.avgLatencyMs !== null ? ` · ${scorecard.avgLatencyMs}ms` : ''
        }`
      : '尚未体检 · 点击进入测活';

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => !disabled && onInspect?.()}
      className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition-colors ${
        disabled
          ? 'cursor-not-allowed border-dashed border-slate-200 bg-slate-50/40 text-slate-400 dark:border-slate-800 dark:bg-slate-900/30 dark:text-slate-500'
          : hasChecked
            ? 'cursor-pointer border-indigo-200/70 bg-indigo-50/40 text-slate-700 hover:bg-indigo-50/80 dark:border-indigo-800/50 dark:bg-indigo-950/20 dark:text-slate-200 dark:hover:bg-indigo-950/40'
            : 'cursor-pointer border-dashed border-slate-200 bg-slate-50/60 text-slate-500 hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700/80 dark:bg-slate-900/40 dark:text-slate-400 dark:hover:text-indigo-400'
      }`}
      title={disabled ? '启用该订阅源后即可参与质量体检' : '点击进入质量体检（自动筛选当前订阅源）'}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <Activity className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
        <span className="truncate font-medium">{summaryText}</span>
      </span>
      {!disabled && (
        <span className="shrink-0 text-[10px] text-indigo-600 dark:text-indigo-400">查看 →</span>
      )}
    </button>
  );
}
