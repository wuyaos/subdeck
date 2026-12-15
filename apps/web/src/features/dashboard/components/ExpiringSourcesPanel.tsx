import type { SourceSummaryDto } from '@subdeck/shared';
import { AlertTriangle, Clock, Database, RefreshCw } from 'lucide-react';
import type { NavTab } from '@/components/layout/AppShell';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import { formatBytes, formatExpiry, formatRelativeTime } from '@/lib/format';

interface ExpiringSourcesPanelProps {
  sources: SourceSummaryDto[];
  syncingId: string | null;
  onSyncOne: (id: string) => void;
  onNavigate: (tab: NavTab) => void;
}

export function ExpiringSourcesPanel({
  sources,
  syncingId,
  onSyncOne,
  onNavigate,
}: ExpiringSourcesPanelProps) {
  return (
    <Card className="flex flex-col p-5 lg:col-span-7">
      <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            订阅源运行状态与流量
          </h2>
        </div>
        <Button size="xs" variant="outline" onClick={() => onNavigate('sources')}>
          全部管理
        </Button>
      </div>

      {sources.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
          <p className="text-xs text-slate-400 dark:text-slate-500">尚未添加任何订阅源</p>
          <Button size="xs" className="mt-3" onClick={() => onNavigate('sources')}>
            前往添加订阅源
          </Button>
        </div>
      ) : (
        <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
          {sources.map((src) => {
            const used = (src.userinfo.upload ?? 0) + (src.userinfo.download ?? 0);
            const total = src.userinfo.total ?? 0;
            const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : null;
            const exp = formatExpiry(src.userinfo.expire);

            const statusBadge =
              src.lastStatus === 'ok' ? (
                <Badge tone="emerald">正常</Badge>
              ) : src.lastStatus === 'fallback' ? (
                <Badge tone="amber">快照回退</Badge>
              ) : src.lastStatus === 'error' ? (
                <Badge tone="rose">失败</Badge>
              ) : (
                <Badge tone="neutral">未同步</Badge>
              );

            return (
              <div key={src.id} className="space-y-2 py-3 first:pt-1 last:pb-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                      {src.name}
                    </span>
                    {statusBadge}
                    {!src.enabled && <Badge tone="neutral">已停用</Badge>}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                      {src.nodeCount} 节点
                    </span>
                    {src.kind === 'subscription' && (
                      <Button
                        size="xs"
                        variant="outline"
                        loading={syncingId === src.id}
                        onClick={() => onSyncOne(src.id)}
                      >
                        <RefreshCw className="h-3 w-3" />
                        同步
                      </Button>
                    )}
                  </div>
                </div>

                {pct !== null && (
                  <div className="space-y-1">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full ${
                          pct >= 90 ? 'bg-rose-500' : pct >= 75 ? 'bg-amber-500' : 'bg-emerald-500'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span>
                        流量: {formatBytes(used)} / {formatBytes(total)} ({pct}%)
                      </span>
                      <span>{exp.label}</span>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 dark:text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    最近同步: {formatRelativeTime(src.lastSyncAt)}
                  </span>
                  {src.lastError && (
                    <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                      <AlertTriangle className="h-3 w-3" />
                      {src.lastError}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
