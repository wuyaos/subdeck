import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Database, Layers, RefreshCw, Share2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import type { NavTab } from '@/components/layout/AppShell';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { formatExpiry, formatRelativeTime } from '@/lib/format';
import { ExpiringSourcesPanel } from './components/ExpiringSourcesPanel';
import { OverviewStatCards } from './components/OverviewStatCards';
import { QuickProfileLinksPanel } from './components/QuickProfileLinksPanel';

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
      <OverviewStatCards
        summary={summary}
        sourcesCount={sources.length}
        manualNodesCount={manualNodes.length}
        profilesCount={profiles.length}
        templatesCount={templates.length}
        usagePct={usagePct}
        expiryInfo={expiryInfo}
      />

      {/* 2-Column Lower Section */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Subscription sources status & traffic */}
        <ExpiringSourcesPanel
          sources={sources}
          syncingId={syncingId}
          onSyncOne={(id) => syncOneMutation.mutate(id)}
          onNavigate={onNavigate}
        />

        {/* Right: Active Profiles + Recent Audit Logs */}
        <div className="space-y-6 lg:col-span-5">
          <QuickProfileLinksPanel
            profiles={profiles}
            templateNameMap={templateNameMap}
            onOpenPreview={onOpenPreview}
            onNavigate={onNavigate}
          />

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
