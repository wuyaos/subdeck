import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  Eye,
  Gauge,
  Layers,
  RefreshCw,
  Server,
  Share2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import type { NavTab } from '@/components/layout/AppShell';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { formatBytes, formatExpiry, formatRelativeTime, TARGET_FORMAT_META } from '@/lib/format';

export function DashboardPage({
  onNavigate,
  onOpenPreview,
}: {
  onNavigate: (tab: NavTab) => void;
  onOpenPreview: (profileId: string) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [syncingId, setSyncingId] = useState<string | null>(null);

  const sourcesQuery = useQuery({ queryKey: queryKeys.sources.all(), queryFn: api.listSources });
  const manualNodesQuery = useQuery({
    queryKey: queryKeys.manualNodes.all(),
    queryFn: api.listManualNodes,
  });
  const profilesQuery = useQuery({ queryKey: queryKeys.profiles.all(), queryFn: api.listProfiles });
  const templatesQuery = useQuery({
    queryKey: queryKeys.templates.all(),
    queryFn: api.listTemplates,
  });
  const logsQuery = useQuery({
    queryKey: queryKeys.system.auditLogs.dashboard(),
    queryFn: () => api.listAuditLogs(8),
  });

  const sources = sourcesQuery.data ?? [];
  const manualNodes = manualNodesQuery.data ?? [];
  const profiles = profilesQuery.data ?? [];
  const templates = templatesQuery.data ?? [];
  const logs = logsQuery.data ?? [];

  const syncAllMutation = useMutation({
    mutationFn: api.syncAllSources,
    onSuccess: (results) => {
      qc.invalidateQueries({ queryKey: queryKeys.sources.all() });
      qc.invalidateQueries({ queryKey: queryKeys.system.auditLogs.all() });
      const okCount = results.filter((r) => r.status === 'ok').length;
      toast.success('全部订阅同步完成', `成功 ${okCount} / ${results.length}`);
    },
    onError: (err) => toast.error('批量同步失败', err instanceof Error ? err.message : undefined),
  });

  const syncOneMutation = useMutation({
    mutationFn: async (id: string) => {
      setSyncingId(id);
      return api.syncSource(id);
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: queryKeys.sources.all() });
      qc.invalidateQueries({ queryKey: queryKeys.system.auditLogs.all() });
      if (res.status === 'ok') {
        toast.success('订阅同步成功', `解析 ${res.nodeCount} 个节点`);
      } else {
        toast.warn('同步异常或使用快照回退', res.error ?? undefined);
      }
    },
    onError: (err) => toast.error('同步失败', err instanceof Error ? err.message : undefined),
    onSettled: () => setSyncingId(null),
  });

  const summary = useMemo(() => {
    const enabledSources = sources.filter((s) => s.enabled);
    const healthySources = sources.filter((s) => s.lastStatus === 'ok').length;
    const issueSources = sources.filter(
      (s) => s.lastStatus === 'error' || s.lastStatus === 'fallback',
    ).length;

    const subNodeCount = sources.reduce((acc, s) => acc + s.nodeCount, 0);
    const enabledManualCount = manualNodes.filter((n) => n.enabled).length;
    const totalNodes = subNodeCount + manualNodes.length;

    let totalQuota = 0;
    let totalUsed = 0;
    let nearestExpire: number | null = null;
    for (const s of sources) {
      if (s.userinfo.total && s.userinfo.total > 0) {
        totalQuota += s.userinfo.total;
        totalUsed += (s.userinfo.upload ?? 0) + (s.userinfo.download ?? 0);
      }
      if (s.userinfo.expire && s.userinfo.expire > 0) {
        if (nearestExpire === null || s.userinfo.expire < nearestExpire) {
          nearestExpire = s.userinfo.expire;
        }
      }
    }

    const enabledProfiles = profiles.filter((p) => p.enabled).length;
    const totalAccess = profiles.reduce((acc, p) => acc + p.accessCount, 0);

    return {
      enabledSourcesCount: enabledSources.length,
      healthySources,
      issueSources,
      subNodeCount,
      enabledManualCount,
      totalNodes,
      totalQuota,
      totalUsed,
      nearestExpire,
      enabledProfiles,
      totalAccess,
    };
  }, [sources, manualNodes, profiles]);

  const templateNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of templates) map.set(t.id, t.name);
    return map;
  }, [templates]);

  const expiryInfo = formatExpiry(summary.nearestExpire);
  const usagePct =
    summary.totalQuota > 0
      ? Math.min(100, Math.round((summary.totalUsed / summary.totalQuota) * 100))
      : 0;

  return (
    <div className="space-y-6">
      {/* Header & Quick Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            总览面板
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            集中掌握订阅源健康状态、节点资产规模、分发链接调用与系统审计动态
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            loading={syncAllMutation.isPending}
            disabled={sources.length === 0}
            onClick={() => syncAllMutation.mutate()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            全部同步订阅
          </Button>
          <Button size="sm" variant="outline" onClick={() => onNavigate('sources')}>
            <Database className="h-3.5 w-3.5" />
            管理订阅源
          </Button>
          <Button size="sm" variant="outline" onClick={() => onNavigate('templates')}>
            <Layers className="h-3.5 w-3.5" />
            进入模板工坊
          </Button>
          <Button size="sm" variant="outline" onClick={() => onNavigate('profiles')}>
            <Share2 className="h-3.5 w-3.5" />
            管理分发链接
          </Button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">订阅源健康度</p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {summary.healthySources}{' '}
                <span className="text-sm font-medium text-slate-400 dark:text-slate-500">
                  / {sources.length}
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
            订阅节点 {summary.subNodeCount} / 自建节点 {manualNodes.length} (启用{' '}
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
                  / {profiles.length}
                </span>
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-400">
              <Share2 className="h-5 w-5" />
            </div>
          </div>
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            累计拉取 {summary.totalAccess} 次 | 模板 {templates.length} 个
          </p>
        </Card>
      </div>

      {/* 2-Column Lower Section */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Subscription sources status & traffic */}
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
                            onClick={() => syncOneMutation.mutate(src.id)}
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
                              pct >= 90
                                ? 'bg-rose-500'
                                : pct >= 75
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-500'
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

        {/* Right: Active Profiles + Recent Audit Logs */}
        <div className="space-y-6 lg:col-span-5">
          <Card className="p-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Share2 className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  活跃分发配置
                </h2>
              </div>
              <Button size="xs" variant="outline" onClick={() => onNavigate('profiles')}>
                管理全部
              </Button>
            </div>

            {profiles.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-xs text-slate-400 dark:text-slate-500">尚未创建分发 Profile</p>
                <Button size="xs" className="mt-3" onClick={() => onNavigate('profiles')}>
                  创建分发链接
                </Button>
              </div>
            ) : (
              <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                {profiles.slice(0, 6).map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-1"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                          {p.name}
                        </span>
                        <Badge tone={p.enabled ? 'emerald' : 'neutral'}>
                          {p.enabled ? '启用' : '停用'}
                        </Badge>
                      </div>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="max-w-[140px] truncate">
                          {p.templateName || templateNameMap.get(p.templateId) || p.templateId}
                        </span>
                        <span className="opacity-40">|</span>
                        <span>
                          {p.defaultTarget === 'auto'
                            ? '自动识别'
                            : TARGET_FORMAT_META[p.defaultTarget].shortLabel}
                        </span>
                        <span className="opacity-40">|</span>
                        <span>拉取 {p.accessCount} 次</span>
                      </p>
                    </div>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => onOpenPreview(p.id)}
                      className="shrink-0"
                    >
                      <Eye className="h-3 w-3" />
                      预览输出
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  近期审计日志
                </h2>
              </div>
              <Button size="xs" variant="outline" onClick={() => onNavigate('settings')}>
                查看全部
              </Button>
            </div>

            {logs.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400 dark:text-slate-500">
                暂无审计日志
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {logs.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Badge
                        tone={
                          log.level === 'error'
                            ? 'rose'
                            : log.level === 'warn'
                              ? 'amber'
                              : 'neutral'
                        }
                      >
                        {log.category}
                      </Badge>
                      <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                        {log.action}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-slate-400 dark:text-slate-500">
                      {formatRelativeTime(log.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
