import { AlertTriangle } from 'lucide-react';
import type { CycleDetectionResult } from '@/lib/ir-utils';

interface SubRuleSyncBannerProps {
  cycleResult: CycleDetectionResult;
}

export function SubRuleSyncBanner(props: SubRuleSyncBannerProps) {
  const { cycleResult } = props;
  return (
    <>
      {/* Live Cycle Banner */}
      {cycleResult.hasCycle && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
          <div>
            <div className="font-semibold">检测到策略组循环引用 (保存或发布前请断开环路)</div>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
              {cycleResult.cycleDescriptions.map((desc, idx) => (
                <li key={idx}>{desc}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
