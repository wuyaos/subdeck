import { CheckCircle2, Gauge, Server, Share2 } from 'lucide-react';
import { Card } from '@/components/ui/Primitives';
import { formatBytes, type formatExpiry } from '@/lib/format';

interface OverviewStatCardsProps {
  summary: {
    enabledSourcesCount: number;
    healthySources: number;
    issueSources: number;
    subNodeCount: number;
    enabledManualCount: number;
    totalNodes: number;
    totalQuota: number;
    totalUsed: number;
    nearestExpire: number | null;
    enabledProfiles: number;
    totalAccess: number;
  };
  sourcesCount: number;
  manualNodesCount: number;
  profilesCount: number;
  templatesCount: number;
  usagePct: number;
  expiryInfo: ReturnType<typeof formatExpiry>;
}

export function OverviewStatCards({
  summary,
  sourcesCount,
  manualNodesCount,
  profilesCount,
  templatesCount,
  usagePct,
  expiryInfo,
}: OverviewStatCardsProps) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Card className="p-5">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">订阅源健康度</p>
            <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {summary.healthySources}{' '}
              <span className="text-sm font-medium text-slate-400 dark:text-slate-500">
                / {sourcesCount}
              </span>
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
            <CheckCircle2 className="h-5 w-5" />
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          已启用 {summary.enabledSourcesCount} 个
          {summary.issueSources > 0
            ? ` | 异常或回退 ${summary.issueSources} 个`
            : ' | 全部运行正常'}
        </p>
      </Card>

      <Card className="p-5">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">节点资产总数</p>
            <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {summary.totalNodes}
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
            <Server className="h-5 w-5" />
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          订阅节点 {summary.subNodeCount} / 自建节点 {manualNodesCount} (启用{' '}
          {summary.enabledManualCount})
        </p>
      </Card>

      <Card className="p-5">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              总流量与最近到期
            </p>
            <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {summary.totalQuota > 0 ? `${usagePct}%` : '-'}
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
            <Gauge className="h-5 w-5" />
          </div>
        </div>
        <div className="mt-3 space-y-1.5">
          {summary.totalQuota > 0 ? (
            <>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all ${
                    usagePct >= 90
                      ? 'bg-rose-500'
                      : usagePct >= 70
                        ? 'bg-amber-500'
                        : 'bg-indigo-500'
                  }`}
                  style={{ width: `${usagePct}%` }}
                />
              </div>
              <p className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  已用 {formatBytes(summary.totalUsed)} / {formatBytes(summary.totalQuota)}
                </span>
                <span className="opacity-40">|</span>
                <span>{summary.nearestExpire ? expiryInfo.label : '未报告到期时间'}</span>
              </p>
            </>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {summary.nearestExpire ? `最近到期: ${expiryInfo.label}` : '暂无流量统计信息'}
            </p>
          )}
        </div>
      </Card>

      <Card className="p-5">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              分发 Profile 与拉取
            </p>
            <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {summary.enabledProfiles}{' '}
              <span className="text-sm font-medium text-slate-400 dark:text-slate-500">
                / {profilesCount}
              </span>
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-400">
            <Share2 className="h-5 w-5" />
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          累计拉取 {summary.totalAccess} 次 | 模板 {templatesCount} 个
        </p>
      </Card>
    </div>
  );
}
