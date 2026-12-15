import type { RuleMirror } from '@subdeck/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, RefreshCw, Save, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { Badge, Button, Card, FieldLabel, Input, Select } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { formatDateTime } from '@/lib/format';
import { BackupRestoreSection } from './components/BackupRestoreSection';
import { SecurityPasswordSection } from './components/SecurityPasswordSection';
import { SystemInfoSection } from './components/SystemInfoSection';

export function SettingsPage() {
  const qc = useQueryClient();
  const toast = useToast();

  // System settings state
  const [brandingTitle, setBrandingTitle] = useState('SubDeck');
  const [defaultUa, setDefaultUa] = useState('clash-verge/v2.2.3');
  const [upstreamProxyEnabled, setUpstreamProxyEnabled] = useState(false);
  const [upstreamProxyUrl, setUpstreamProxyUrl] = useState('');

  // Rule-source mirror state
  const [ruleMirror, setRuleMirror] = useState<RuleMirror>('jsdelivr-testingcf');
  const [ruleMirrorProxyPrefix, setRuleMirrorProxyPrefix] = useState('');

  const settingsQuery = useQuery({
    queryKey: queryKeys.system.settings(),
    queryFn: api.getSettings,
  });
  const logsQuery = useQuery({
    queryKey: queryKeys.system.auditLogs.all(),
    queryFn: () => api.listAuditLogs(40),
  });

  // Domestic mirror connectivity test query
  const mirrorTestQuery = useQuery({
    queryKey: queryKeys.system.mirrorTests(),
    queryFn: api.testMirrors,
    staleTime: 60000,
  });
  const mirrorResults = mirrorTestQuery.data?.results ?? [];
  const selectedMirrorStatus = mirrorResults.find((m) => m.id === ruleMirror);

  useEffect(() => {
    if (settingsQuery.data) {
      setBrandingTitle(settingsQuery.data.brandingTitle);
      setDefaultUa(settingsQuery.data.defaultFetchUserAgent);
      setUpstreamProxyEnabled(settingsQuery.data.upstreamProxyEnabled);
      setRuleMirror(settingsQuery.data.ruleMirror ?? 'jsdelivr-testingcf');
      setRuleMirrorProxyPrefix(settingsQuery.data.ruleMirrorProxyPrefix ?? '');
    }
  }, [settingsQuery.data]);

  const updateSettingsMutation = useMutation({
    mutationFn: () =>
      api.updateSettings({
        brandingTitle: brandingTitle.trim() || 'SubDeck',
        defaultFetchUserAgent: defaultUa.trim() || 'clash-verge/v2.2.3',
        upstreamProxyEnabled,
        ...(upstreamProxyUrl.trim() ? { upstreamProxyUrl: upstreamProxyUrl.trim() } : {}),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.system.settings() });
      setUpstreamProxyUrl('');
      toast.success('系统设置已保存');
    },
    onError: (err) => toast.error('保存失败', err instanceof Error ? err.message : undefined),
  });

  const updateMirrorMutation = useMutation({
    mutationFn: () =>
      api.updateSettings({
        ruleMirror,
        ruleMirrorProxyPrefix: ruleMirrorProxyPrefix.trim() || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.system.settings() });
      toast.success('规则源镜像设置已保存');
    },
    onError: (err) => toast.error('保存失败', err instanceof Error ? err.message : undefined),
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
            系统设置与加密备份
          </h1>
          <span className="hidden text-xs text-slate-500 dark:text-slate-400 sm:inline">
            拉取代理、规则镜像、密码与全库加密迁移
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Global Settings */}
        <SystemInfoSection
          brandingTitle={brandingTitle}
          setBrandingTitle={setBrandingTitle}
          defaultUa={defaultUa}
          setDefaultUa={setDefaultUa}
          upstreamProxyEnabled={upstreamProxyEnabled}
          setUpstreamProxyEnabled={setUpstreamProxyEnabled}
          upstreamProxyUrl={upstreamProxyUrl}
          setUpstreamProxyUrl={setUpstreamProxyUrl}
          settingsQuery={settingsQuery}
          updateSettingsMutation={updateSettingsMutation}
        />

        {/* Password Change */}
        <SecurityPasswordSection />
      </div>

      {/* Rule-Source Mirror Acceleration */}
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                规则源镜像加速
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              编译订阅时自动将 GitHub 规则文件地址改写为镜像源，解决国内客户端直连 GitHub
              缓慢或超时的问题，Sing-box 改写后的规则集将自动走直连下载。
            </p>
          </div>
          <Button
            size="xs"
            variant="outline"
            loading={mirrorTestQuery.isFetching}
            onClick={() => mirrorTestQuery.refetch()}
            title="测试各国内镜像源当前连接性与往返延迟"
          >
            <RefreshCw className="h-3 w-3" /> 测速连接性
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <FieldLabel label="镜像源模式" hint="支持通过订阅参数 ?mirror= 临时覆盖">
            <Select
              value={ruleMirror}
              onChange={(e) => setRuleMirror(e.target.value as RuleMirror)}
            >
              <option value="off">关闭</option>
              <option value="jsdelivr">jsDelivr 主站</option>
              <option value="jsdelivr-testingcf">jsDelivr testingcf（推荐国内）</option>
              <option value="jsdelivr-fastly">jsDelivr Fastly</option>
              <option value="ghproxy">GitHub 代理前缀</option>
            </Select>
          </FieldLabel>

          {ruleMirror === 'ghproxy' && (
            <FieldLabel label="代理前缀地址" hint="留空默认使用 https://ghfast.top/">
              <Input
                value={ruleMirrorProxyPrefix}
                onChange={(e) => setRuleMirrorProxyPrefix(e.target.value)}
                placeholder="https://ghfast.top/"
                className="font-mono text-xs"
              />
            </FieldLabel>
          )}

          {/* Domestic Mirror Connectivity Indicator Grid */}
          <div className="col-span-full space-y-2 rounded-xl border border-slate-100/90 bg-slate-50/70 p-3.5 dark:border-slate-800/80 dark:bg-slate-950/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                <Activity className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>国内镜像实时连接性探测：</span>
                {selectedMirrorStatus && (
                  <Badge
                    tone={
                      !selectedMirrorStatus.ok
                        ? 'rose'
                        : (selectedMirrorStatus.latencyMs ?? 999) < 120
                          ? 'emerald'
                          : 'amber'
                    }
                  >
                    当前生效:{' '}
                    {selectedMirrorStatus.ok ? `${selectedMirrorStatus.latencyMs}ms` : '不可达'}
                  </Badge>
                )}
              </div>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                {mirrorTestQuery.isFetching ? '正在测速探针中...' : '由服务端环境发包直测'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {mirrorResults.length === 0 ? (
                <div className="col-span-full py-2 text-center text-xs text-slate-400">
                  {mirrorTestQuery.isFetching
                    ? '正在检测国内镜像连通性...'
                    : '点击上方「测速连接性」进行连通性检测'}
                </div>
              ) : (
                mirrorResults.map((m) => {
                  const isSelected = ruleMirror === m.id;
                  const latency = m.latencyMs;
                  const quality = !m.ok
                    ? { text: '连接超时', tone: 'rose' as const }
                    : latency !== null && latency < 100
                      ? { text: `${latency}ms 极佳`, tone: 'emerald' as const }
                      : latency !== null && latency < 250
                        ? { text: `${latency}ms 良好`, tone: 'amber' as const }
                        : { text: `${latency}ms 偏慢`, tone: 'neutral' as const };

                  return (
                    <div
                      key={m.id}
                      onClick={() => setRuleMirror(m.id as RuleMirror)}
                      className={`flex cursor-pointer items-center justify-between rounded-lg border p-2.5 transition-all ${
                        isSelected
                          ? 'border-indigo-500 bg-indigo-50/70 shadow-2xs dark:border-indigo-500/80 dark:bg-indigo-950/40'
                          : 'border-slate-200/80 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/80 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="min-w-0 pr-1">
                        <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {m.name}
                        </p>
                        <p className="truncate font-mono text-[10px] text-slate-400 dark:text-slate-500">
                          {m.url.replace('/geoip.dat', '').replace('https://', '')}
                        </p>
                      </div>
                      <Badge tone={quality.tone}>{quality.text}</Badge>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <Button
            size="sm"
            loading={updateMirrorMutation.isPending}
            onClick={() => updateMirrorMutation.mutate()}
          >
            <Save className="h-3.5 w-3.5" /> 保存镜像设置
          </Button>
        </div>
      </Card>

      {/* Backup & Restore */}
      <BackupRestoreSection />

      {/* Audit Logs */}
      <Card className="space-y-3 p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-slate-500 dark:text-slate-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              近期审计日志
            </h2>
          </div>
          <Button size="xs" variant="outline" onClick={() => logsQuery.refetch()}>
            刷新
          </Button>
        </div>
        {(logsQuery.data?.length ?? 0) === 0 ? (
          <p className="text-xs text-slate-400">暂无审计日志</p>
        ) : (
          <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2 font-medium">时间</th>
                  <th className="px-3 py-2 font-medium">级别</th>
                  <th className="px-3 py-2 font-medium">分类</th>
                  <th className="px-3 py-2 font-medium">动作</th>
                  <th className="px-3 py-2 font-medium">目标</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {logsQuery.data!.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {formatDateTime(log.createdAt)}
                    </td>
                    <td className="px-3 py-2">
                      <Badge
                        tone={
                          log.level === 'error'
                            ? 'rose'
                            : log.level === 'warn'
                              ? 'amber'
                              : 'neutral'
                        }
                      >
                        {log.level}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{log.category}</td>
                    <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                      {log.action}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {log.targetId ?? '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
