import type { SourceHealthScorecard, SourceSummaryDto } from '@subdeck/shared';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  Globe,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  XCircle,
  Zap,
} from 'lucide-react';
import { Badge, Button, Card, EmptyState } from '@/components/ui/Primitives';
import { formatBytes, formatExpiry, formatRelativeTime } from '@/lib/format';
import type { useSourcesActions } from '../hooks/useSourcesActions';
import { SourceHealthSummaryStrip } from './SourceHealthSummaryStrip';

type SourcesActions = ReturnType<typeof useSourcesActions>;

interface SourceCardListProps {
  sources: SourceSummaryDto[];
  isLoading: boolean;
  syncMutation: SourcesActions['syncMutation'];
  deleteSourceMutation: SourcesActions['deleteSourceMutation'];
  openCreateSource: SourcesActions['openCreateSource'];
  openEditSource: SourcesActions['openEditSource'];
  openLaunchSource: SourcesActions['openLaunchSource'];
  onViewNodes: (src: SourceSummaryDto) => void;
  onInspectQuality: (sourceId: string) => void;
  scorecardBySourceId?: ReadonlyMap<string, SourceHealthScorecard>;
}

export function SourceCardList({
  sources,
  isLoading,
  syncMutation,
  deleteSourceMutation,
  openCreateSource,
  openEditSource,
  openLaunchSource,
  onViewNodes,
  onInspectQuality,
  scorecardBySourceId,
}: SourceCardListProps) {
  return isLoading ? (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {[1, 2, 3].map((i) => (
        <Card key={i} className="h-52 animate-pulse bg-slate-100/70 p-5 dark:bg-slate-800/50">
          {null}
        </Card>
      ))}
    </div>
  ) : sources.length === 0 ? (
    <EmptyState
      icon={Globe}
      title="暂无机场订阅源"
      description="添加您的第一个机场订阅链接，SubDeck 会自动加密存储 URL、解析流量与到期信息并保留安全快照。"
      action={
        <Button size="sm" onClick={openCreateSource}>
          <Plus className="h-3.5 w-3.5" /> 添加订阅源
        </Button>
      }
    />
  ) : (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {sources.map((src) => {
        const usedBytes = (src.userinfo.upload ?? 0) + (src.userinfo.download ?? 0);
        const totalBytes = src.userinfo.total ?? 0;
        const pct = totalBytes > 0 ? Math.min(100, (usedBytes / totalBytes) * 100) : 0;
        const expiry = formatExpiry(src.userinfo.expire);

        const statusBadge =
          src.lastStatus === 'ok' ? (
            <Badge tone="emerald">
              <CheckCircle2 className="h-3 w-3" /> 正常
            </Badge>
          ) : src.lastStatus === 'fallback' ? (
            <Badge tone="amber">
              <AlertTriangle className="h-3 w-3" /> 降级缓存
            </Badge>
          ) : src.lastStatus === 'error' ? (
            <Badge tone="rose">
              <XCircle className="h-3 w-3" /> 失败
            </Badge>
          ) : (
            <Badge tone="neutral">
              <Clock className="h-3 w-3" /> 未同步
            </Badge>
          );

        return (
          <Card
            key={src.id}
            className={`flex flex-col justify-between p-5 ${!src.enabled ? 'opacity-65' : ''}`}
          >
            <div className="space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {src.name}
                    </h3>
                    {src.prefixTag && <Badge tone="indigo">[{src.prefixTag}]</Badge>}
                    {!src.enabled && <Badge tone="neutral">已禁用</Badge>}
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                    <span>{src.kind === 'subscription' ? '远程订阅' : '手动合集'}</span>
                    <span className="opacity-40">/</span>
                    <span>{src.nodeCount} 节点</span>
                    <span className="opacity-40">/</span>
                    <span className="whitespace-nowrap">
                      上次同步 {formatRelativeTime(src.lastSyncAt)}
                    </span>
                  </p>
                </div>
                {statusBadge}
              </div>

              {/* Traffic Progress */}
              <div className="space-y-1.5 rounded-xl border border-slate-100/80 bg-slate-50/80 p-3.5 dark:border-slate-800/60 dark:bg-slate-950/40">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">已用流量</span>
                  <span className="font-mono font-medium text-slate-800 tabular-nums dark:text-slate-200">
                    {totalBytes > 0
                      ? `${formatBytes(usedBytes)} / ${formatBytes(totalBytes)}`
                      : usedBytes > 0
                        ? `${formatBytes(usedBytes)} / 不限`
                        : '暂无流量信息'}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all ${
                      pct > 90 ? 'bg-rose-500' : pct > 75 ? 'bg-amber-500' : 'bg-indigo-600'
                    }`}
                    style={{ width: `${totalBytes > 0 ? Math.max(2, pct) : 0}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>到期时间</span>
                  <span
                    className={expiry.expired ? 'font-medium text-rose-600 dark:text-rose-400' : ''}
                  >
                    {expiry.label}
                  </span>
                </div>
              </div>

              <SourceHealthSummaryStrip
                scorecard={scorecardBySourceId?.get(src.id)}
                disabled={!src.enabled}
                onInspect={() => onInspectQuality(src.id)}
              />
              {src.lastError && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
                  {src.lastError}
                </div>
              )}
            </div>

            <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <div className="grid grid-cols-3 gap-1.5">
                <Button
                  size="xs"
                  variant="outline"
                  className="w-full truncate px-1"
                  disabled={src.kind !== 'subscription'}
                  loading={
                    src.kind === 'subscription' &&
                    syncMutation.isPending &&
                    syncMutation.variables === src.id
                  }
                  onClick={() => syncMutation.mutate(src.id)}
                  title={
                    src.kind === 'subscription' ? '拉取最新节点与流量数据' : '手动合集无需同步'
                  }
                >
                  <RefreshCw className="h-3 w-3 shrink-0" /> 同步订阅
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  className="w-full truncate px-1 text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/50"
                  disabled={src.kind !== 'subscription'}
                  onClick={() => openLaunchSource(src)}
                  title={
                    src.kind === 'subscription'
                      ? '一键调起 Clash、小火箭等客户端导入此订阅源'
                      : '手动合集无需同步'
                  }
                >
                  <Zap className="h-3 w-3 shrink-0 fill-amber-500 text-amber-500" /> 调起客户端
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  className="w-full truncate px-1"
                  disabled={!src.enabled}
                  onClick={() => onInspectQuality(src.id)}
                  title={
                    src.enabled ? '跳转到质量体检并按此订阅源过滤' : '请先启用该订阅源后再参与体检'
                  }
                >
                  <Eye className="h-3 w-3 shrink-0" /> 节点与体检
                </Button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <Button
                  size="xs"
                  variant="outline"
                  className="w-full truncate px-1"
                  onClick={() => onViewNodes(src)}
                  title="查看最近一次同步的脱敏节点快照"
                >
                  原始快照
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  className="w-full truncate px-1"
                  onClick={() => openEditSource(src.id)}
                  title="编辑订阅源配置"
                >
                  <Pencil className="h-3 w-3 shrink-0" /> 编辑配置
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  className="w-full truncate px-1 text-rose-600 hover:border-rose-300 hover:text-rose-700 dark:text-rose-400"
                  title="删除订阅源及其快照缓存"
                  onClick={() => {
                    if (confirm(`确认删除订阅源「${src.name}」及其所有快照？`)) {
                      deleteSourceMutation.mutate(src.id);
                    }
                  }}
                >
                  <Trash2 className="h-3 w-3 shrink-0 text-rose-500" /> 删除订阅
                </Button>
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
