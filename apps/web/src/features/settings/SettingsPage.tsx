import type { BackupInspectResponse, RuleMirror } from '@subdeck/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  KeyRound,
  RefreshCw,
  Save,
  Upload,
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { Badge, Button, Card, FieldLabel, Input, Select, Switch } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { downloadTextFile, formatDateTime } from '@/lib/format';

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

  // Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  // Backup Export state
  const [exportPassphrase, setExportPassphrase] = useState('');
  const [includeSnapshots, setIncludeSnapshots] = useState(true);

  // Backup Restore Wizard state
  const [restoreRawText, setRestoreRawText] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [inspectResult, setInspectResult] = useState<BackupInspectResponse | null>(null);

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

  const changePasswordMutation = useMutation({
    mutationFn: () => {
      if (newPassword.length < 10) throw new Error('新密码至少需要 10 位字符');
      if (newPassword !== confirmNewPassword) throw new Error('两次输入的新密码不一致');
      return api.changePassword({ currentPassword, newPassword });
    },
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      toast.success('管理员密码已更新', '其他设备旧会话已失效');
    },
    onError: (err) => toast.error('修改密码失败', err instanceof Error ? err.message : undefined),
  });

  const exportBackupMutation = useMutation({
    mutationFn: () =>
      api.exportBackup({
        passphrase: exportPassphrase.trim() || undefined,
        includeSnapshots,
      }),
    onSuccess: (text) => {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      downloadTextFile(
        `subdeck-backup-${stamp}.subdeck-backup.json`,
        text,
        'application/json;charset=utf-8',
      );
      toast.success(
        '全库备份已导出',
        exportPassphrase ? '已使用 PBKDF2 + AES-256-GCM 加密' : '明文 JSON 备份',
      );
    },
    onError: (err) => toast.error('导出备份失败', err instanceof Error ? err.message : undefined),
  });

  const inspectBackupMutation = useMutation({
    mutationFn: () => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(restoreRawText);
      } catch {
        throw new Error('备份文件不是有效的 JSON 格式');
      }
      return api.inspectBackup({
        backup: parsed,
        passphrase: restorePassphrase || undefined,
      });
    },
    onSuccess: (res) => {
      setInspectResult(res);
      toast.success('备份校验成功', '请核对下方统计后执行恢复');
    },
    onError: (err) => {
      setInspectResult(null);
      toast.error('解析备份失败', err instanceof ApiError ? err.message : (err as Error).message);
    },
  });

  const restoreBackupMutation = useMutation({
    mutationFn: () => {
      const parsed = JSON.parse(restoreRawText);
      return api.restoreBackup({
        backup: parsed,
        passphrase: restorePassphrase || undefined,
        mode: 'replace',
      });
    },
    onSuccess: () => {
      qc.invalidateQueries();
      setInspectResult(null);
      setRestoreRawText('');
      setRestorePassphrase('');
      toast.success('全库数据已恢复并重新加密', '跨服务器迁移完成');
    },
    onError: (err) => toast.error('恢复失败', err instanceof Error ? err.message : undefined),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            系统设置与加密备份
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            配置全局拉取代理、修改管理员密码，或导出/恢复独立加密的全库迁移备份
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Global Settings */}
        <Card className="space-y-4 p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            全局拉取与外观设置
          </h2>
          <FieldLabel label="控制台标题">
            <Input value={brandingTitle} onChange={(e) => setBrandingTitle(e.target.value)} />
          </FieldLabel>
          <FieldLabel label="默认订阅拉取 User-Agent">
            <Input
              value={defaultUa}
              onChange={(e) => setDefaultUa(e.target.value)}
              className="font-mono text-xs"
            />
          </FieldLabel>
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-700 dark:bg-slate-800/60">
            <Switch
              checked={upstreamProxyEnabled}
              onChange={setUpstreamProxyEnabled}
              label="启用全局上游拉取代理"
            />
            {settingsQuery.data?.hasUpstreamProxy && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                当前已配置代理:{' '}
                <code className="font-mono text-slate-700 dark:text-slate-200">
                  {settingsQuery.data.upstreamProxyUrlRedacted}
                </code>
              </p>
            )}
            <FieldLabel label="更新上游代理 URL (留空保持不变)">
              <Input
                value={upstreamProxyUrl}
                onChange={(e) => setUpstreamProxyUrl(e.target.value)}
                placeholder="http://127.0.0.1:7890"
                className="font-mono text-xs"
              />
            </FieldLabel>
          </div>
          <div className="flex justify-end">
            <Button
              size="sm"
              loading={updateSettingsMutation.isPending}
              onClick={() => updateSettingsMutation.mutate()}
            >
              <Save className="h-3.5 w-3.5" /> 保存设置
            </Button>
          </div>
        </Card>

        {/* Password Change */}
        <Card className="space-y-4 p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            管理员密码安全
          </h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              changePasswordMutation.mutate();
            }}
            className="space-y-3"
          >
            <FieldLabel label="当前密码">
              <Input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </FieldLabel>
            <FieldLabel label="新密码" hint="至少 10 位">
              <Input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </FieldLabel>
            <FieldLabel label="确认新密码">
              <Input
                type="password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                required
              />
            </FieldLabel>
            <div className="flex justify-end pt-2">
              <Button
                type="submit"
                size="sm"
                variant="primary"
                loading={changePasswordMutation.isPending}
              >
                <KeyRound className="h-3.5 w-3.5" /> 更新密码
              </Button>
            </div>
          </form>
        </Card>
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
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Export */}
        <Card className="space-y-4 p-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              一键导出全库备份 (.subdeck-backup.json)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              解密当前库中的订阅 URL、Token 与自建节点后重新打包，可跨不同 APP_SECRET
              的服务器无损迁移
            </p>
          </div>

          <FieldLabel label="备份保护口令 (强烈建议设置)" hint="留空则导出明文 JSON">
            <Input
              type="password"
              value={exportPassphrase}
              onChange={(e) => setExportPassphrase(e.target.value)}
              placeholder="设置导出加密口令（使用 PBKDF2-SHA256 + AES-256-GCM）"
            />
          </FieldLabel>

          <Switch
            checked={includeSnapshots}
            onChange={setIncludeSnapshots}
            label="包含订阅最新缓存快照（断网迁移后即可直接分发）"
          />

          <div className="flex justify-end">
            <Button
              size="sm"
              loading={exportBackupMutation.isPending}
              onClick={() => exportBackupMutation.mutate()}
            >
              <Download className="h-3.5 w-3.5" /> 导出全库备份
            </Button>
          </div>
        </Card>

        {/* Inspect + Restore Wizard */}
        <Card className="space-y-4 p-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              校验并恢复全库备份
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              先预览备份包内容统计，确认无误后再以目标服务器密钥重新加密入库
            </p>
          </div>

          <div className="space-y-3">
            <input
              type="file"
              accept=".json,.subdeck-backup.json"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) {
                  setRestoreRawText(await file.text());
                  setInspectResult(null);
                }
              }}
              className="block text-xs text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-200 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100 dark:text-slate-400 dark:file:border-slate-700 dark:file:bg-slate-800 dark:file:text-slate-200 dark:hover:file:bg-slate-700"
            />

            <FieldLabel label="备份解密口令 (若导出时设置了口令)">
              <Input
                type="password"
                value={restorePassphrase}
                onChange={(e) => setRestorePassphrase(e.target.value)}
                placeholder="未加密备份可留空"
              />
            </FieldLabel>

            <div className="flex justify-end pt-1">
              <Button
                size="sm"
                variant="outline"
                disabled={!restoreRawText}
                loading={inspectBackupMutation.isPending}
                onClick={() => inspectBackupMutation.mutate()}
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> 1. 校验并预览备份
              </Button>
            </div>

            {inspectResult && (
              <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-100">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">
                    备份解析成功 (v{inspectResult.formatVersion})
                  </span>
                  <Badge tone={inspectResult.encrypted ? 'emerald' : 'neutral'}>
                    {inspectResult.encrypted ? '加密信封' : '明文信封'}
                  </Badge>
                </div>
                <p>导出时间: {formatDateTime(inspectResult.exportedAt)}</p>
                <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
                  <span>订阅源: {inspectResult.counts.sources}</span>
                  <span>快照: {inspectResult.counts.snapshots}</span>
                  <span>自建节点: {inspectResult.counts.manualNodes}</span>
                  <span>模板: {inspectResult.counts.templates}</span>
                  <span>分发配置: {inspectResult.counts.profiles}</span>
                  <span>设置项: {inspectResult.counts.settings}</span>
                </div>
                <div className="flex items-center justify-between border-t border-amber-200/80 pt-2.5 dark:border-amber-800/60">
                  <span className="inline-flex items-center gap-1 text-[11px] text-rose-700 dark:text-rose-300">
                    <AlertTriangle className="h-3.5 w-3.5" /> 恢复将覆盖当前全部数据
                  </span>
                  <Button
                    size="xs"
                    variant="danger"
                    loading={restoreBackupMutation.isPending}
                    onClick={() => {
                      if (confirm('确定要覆盖当前数据库并恢复此备份吗？此操作不可撤销。')) {
                        restoreBackupMutation.mutate();
                      }
                    }}
                  >
                    <Upload className="h-3 w-3" /> 2. 确认覆盖恢复
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>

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
