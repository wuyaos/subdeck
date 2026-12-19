import { useQuery } from '@tanstack/react-query';
import { Check, Copy, GitBranch, Layers, Server, Share2, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { useLocation } from 'wouter';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { PanelCard, PanelHead, SemanticBadge, V3Button } from '@/components/v3/Primitives';
import {
  cn,
  copyToClipboard,
  formatBytes,
  formatRelativeTime,
  TARGET_FORMAT_META,
} from '@/lib/format';

function daysRemaining(expireSec: number | null | undefined): string {
  if (!expireSec) return '无到期限制';
  const days = Math.ceil((expireSec * 1000 - Date.now()) / 86_400_000);
  if (days <= 0) return '已到期';
  return `剩 ${days} 天`;
}

function categoryTone(category: string) {
  switch (category) {
    case 'mcp':
      return 'violet' as const;
    case 'pull':
      return 'sky' as const;
    case 'probe':
      return 'emerald' as const;
    case 'alert':
      return 'amber' as const;
    case 'auth':
      return 'indigo' as const;
    default:
      return 'neutral' as const;
  }
}

export function OverviewPage() {
  const [, setLocation] = useLocation();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const sourcesQuery = useQuery({
    queryKey: queryKeys.sources.all(),
    queryFn: api.listSources,
  });
  const poolsQuery = useQuery({
    queryKey: queryKeys.pools.all(),
    queryFn: api.listPools,
  });
  const inspectQuery = useQuery({
    queryKey: queryKeys.pools.inspect({ status: 'available', limit: 1 }),
    queryFn: () => api.inspectNodes({ status: 'available', limit: 1 }),
  });
  const templatesQuery = useQuery({
    queryKey: queryKeys.templates.all(),
    queryFn: api.listTemplates,
  });
  const profilesQuery = useQuery({
    queryKey: queryKeys.profiles.all(),
    queryFn: api.listProfiles,
  });
  const logsQuery = useQuery({
    queryKey: queryKeys.system.auditLogs.dashboard(),
    queryFn: () => api.listAuditLogs(5),
  });

  const sources = sourcesQuery.data ?? [];
  const priority = { error: 0, fallback: 1, never: 2, ok: 3 };
  const enabledSources = sources
    .filter((s) => s.enabled)
    .sort((a, b) => priority[a.lastStatus] - priority[b.lastStatus]);
  const pending = enabledSources.filter((s) => s.lastStatus === 'never').length;
  const warnCount = enabledSources.filter(
    (s) => s.lastStatus === 'fallback' || s.lastStatus === 'error',
  ).length;
  const templates = templatesQuery.data ?? [];
  const modifiedBuiltins = templates.filter((t) => t.isBuiltin && t.isModified).length;
  const profiles = profilesQuery.data ?? [];
  const enabledProfiles = profiles.filter((p) => p.enabled);
  const pools = poolsQuery.data ?? [];
  const availableCount = inspectQuery.data?.counts.available ?? 0;
  const blockedCount = inspectQuery.data?.counts.blocked ?? 0;
  const recentLogs = logsQuery.data ?? [];

  const handleCopyProfileUrl = async (profileId: string) => {
    try {
      const detail = await api.getProfile(profileId);
      const url = detail.urls.auto || Object.values(detail.urls)[0] || '';
      if (!url) return;
      const ok = await copyToClipboard(url);
      if (ok) {
        setCopiedId(profileId);
        window.setTimeout(() => setCopiedId((cur) => (cur === profileId ? null : cur)), 1600);
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-3">
      {/* Top 4-column equal-height metric skeleton cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => setLocation('/nodes')}
          className="panel-card flex cursor-pointer flex-col justify-between p-3 text-left transition-colors hover:border-indigo-500/40"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              <Server className="h-3.5 w-3.5 text-indigo-500" />
              接入订阅源
            </span>
            <SemanticBadge
              tone={
                warnCount > 0 ? 'amber' : !enabledSources.length || pending ? 'neutral' : 'emerald'
              }
            >
              {warnCount > 0
                ? `${warnCount} 预警`
                : !enabledSources.length
                  ? '暂无启用源'
                  : pending
                    ? `${pending} 待同步`
                    : '全部正常'}
            </SemanticBadge>
          </div>
          <div className="my-2.5 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {enabledSources.length}
            </span>
            <span className="text-xs text-slate-500">/ {sources.length} 个源</span>
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <span>虚拟节点池 {pools.length} 个</span>
            <span className="font-mono">{sources.reduce((a, s) => a + s.nodeCount, 0)} 原始</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setLocation('/nodes')}
          className="panel-card flex cursor-pointer flex-col justify-between p-3 text-left transition-colors hover:border-indigo-500/40"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              <Layers className="h-3.5 w-3.5 text-emerald-500" />
              清洗后节点
            </span>
            <SemanticBadge tone="emerald">原地清洗</SemanticBadge>
          </div>
          <div className="my-2.5 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {availableCount}
            </span>
            {(() => {
              const alive = inspectQuery.data?.counts.alive ?? 0;
              const untested = inspectQuery.data?.counts.untested ?? 0;
              const dead = Math.max(0, availableCount - alive - untested);
              return (
                <span className="text-xs text-slate-500">
                  存活 {alive}
                  {dead > 0 ? ` · 离线 ${dead}` : ''} · 未测 {untested}
                </span>
              );
            })()}
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <span>已拦截伪/死/重复</span>
            <span className="font-mono">{blockedCount} 条</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setLocation('/strategies')}
          className="panel-card flex cursor-pointer flex-col justify-between p-3 text-left transition-colors hover:border-indigo-500/40"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              <GitBranch className="h-3.5 w-3.5 text-sky-500" />
              策略方案库
            </span>
            <SemanticBadge tone={modifiedBuiltins > 0 ? 'amber' : 'sky'}>
              {modifiedBuiltins > 0 ? `${modifiedBuiltins} 内置已改` : '标准基线'}
            </SemanticBadge>
          </div>
          <div className="my-2.5 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {templates.length}
            </span>
            <span className="text-xs text-slate-500">套方案</span>
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <span>内置 {templates.filter((t) => t.isBuiltin).length} 套</span>
            <span>自定义 {templates.filter((t) => !t.isBuiltin).length} 套</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setLocation('/outputs')}
          className="panel-card flex cursor-pointer flex-col justify-between p-3 text-left transition-colors hover:border-indigo-500/40"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              <Share2 className="h-3.5 w-3.5 text-violet-500" />
              多端分发出口
            </span>
            <SemanticBadge tone="indigo">实时编译</SemanticBadge>
          </div>
          <div className="my-2.5 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {enabledProfiles.length}
            </span>
            <span className="text-xs text-slate-500">/ {profiles.length} 终端</span>
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <span>累计订阅拉取</span>
            <span className="font-mono">{profiles.reduce((a, p) => a + p.accessCount, 0)} 次</span>
          </div>
        </button>
      </div>

      {/* Flat un-nested 4-column divide-x source health monitor strip */}
      <PanelCard>
        <PanelHead
          title="订阅源健康监控"
          count={enabledSources.length}
          right={
            <V3Button variant="ghost" size="xs" onClick={() => setLocation('/nodes')}>
              管理全部源
            </V3Button>
          }
        />
        {enabledSources.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-slate-400">
            暂无启用的订阅源，请前往「节点池」导入。
          </div>
        ) : (
          <div className="grid grid-cols-1 divide-y divide-slate-100 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x dark:divide-slate-800">
            {enabledSources.slice(0, 4).map((src) => {
              const used = (src.userinfo.upload ?? 0) + (src.userinfo.download ?? 0);
              const total = src.userinfo.total ?? 0;
              const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
              const isHighQuota = total > 0 && pct >= 80;
              const isWarn = src.lastStatus === 'fallback' || src.lastStatus === 'error';
              return (
                <div key={src.id} className="space-y-1.5 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {src.name}
                    </span>
                    <SemanticBadge
                      tone={isWarn ? 'amber' : src.lastStatus === 'never' ? 'neutral' : 'emerald'}
                    >
                      {src.lastStatus === 'fallback'
                        ? '▲ 回退'
                        : src.lastStatus === 'error'
                          ? '异常'
                          : src.lastStatus === 'never'
                            ? '待同步'
                            : '正常'}
                    </SemanticBadge>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{daysRemaining(src.userinfo.expire)}</span>
                    <span>
                      {src.lastStatus === 'fallback' ? '快照' : '成功'} ·{' '}
                      {formatRelativeTime(src.lastSuccessAt)}
                    </span>
                    <span className="font-mono">{src.nodeCount} 节点</span>
                  </div>
                  <div className="space-y-1">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className={cn(
                          'h-full rounded-full transition-all',
                          isHighQuota ? 'bg-amber-500' : 'bg-emerald-500',
                        )}
                        style={{ width: `${total > 0 ? pct : 0}%` }}
                      />
                    </div>
                    <div className="flex justify-between font-mono text-[10px] text-slate-400">
                      <span>
                        {total > 0 ? `${formatBytes(used)} / ${formatBytes(total)}` : '无流量头'}
                      </span>
                      <span>{total > 0 ? `${pct}%` : '—'}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </PanelCard>

      {/* Bottom 2-column split: Quick Device Outputs + Recent 5 Activity Logs */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <PanelCard className="lg:col-span-7">
          <PanelHead
            title="终端订阅快捷分发"
            count={profiles.length}
            right={
              <V3Button variant="ghost" size="xs" onClick={() => setLocation('/outputs')}>
                全部终端
              </V3Button>
            }
          />
          {profiles.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-400">
              尚未创建输出配置，前往「输出配置」新增。
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {profiles.slice(0, 5).map((prof) => {
                const fmtLabel =
                  prof.defaultTarget === 'auto'
                    ? 'UA 自适应'
                    : (TARGET_FORMAT_META[prof.defaultTarget]?.shortLabel ?? prof.defaultTarget);
                const copied = copiedId === prof.id;
                return (
                  <div
                    key={prof.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {prof.name}
                        </span>
                        <SemanticBadge tone="sky">{fmtLabel}</SemanticBadge>
                        {prof.poolName && (
                          <SemanticBadge tone="emerald">{prof.poolName}</SemanticBadge>
                        )}
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {prof.templateName ?? prof.templateId} · /sub/{prof.tokenPrefix}…
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <V3Button
                        variant="secondary"
                        size="xs"
                        className={cn(
                          copied &&
                            'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
                        )}
                        onClick={() => void handleCopyProfileUrl(prof.id)}
                      >
                        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        <span>{copied ? '已复制' : '复制'}</span>
                      </V3Button>
                      <V3Button
                        variant="ghost"
                        size="xs"
                        onClick={() => setLocation(`/outputs/${prof.id}`)}
                      >
                        <SlidersHorizontal className="h-3 w-3" />
                        <span>配置</span>
                      </V3Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </PanelCard>

        <PanelCard className="lg:col-span-5">
          <PanelHead
            title="近期运行动态"
            count={recentLogs.length}
            right={
              <V3Button variant="ghost" size="xs" onClick={() => setLocation('/settings')}>
                全部日志
              </V3Button>
            }
          />
          {recentLogs.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-400">暂无运行动态</div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentLogs.slice(0, 5).map((log) => (
                <div key={log.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <SemanticBadge tone={categoryTone(log.category)}>{log.category}</SemanticBadge>
                    <span className="truncate text-xs text-slate-700 dark:text-slate-200">
                      {log.action}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-slate-400">
                    {new Date(log.createdAt).toLocaleTimeString('zh-CN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </PanelCard>
      </div>
    </div>
  );
}
