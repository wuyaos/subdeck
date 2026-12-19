import {
  type BackupInspectResponse,
  PROBE_PLUGIN_CATALOG,
  type ProbeConfig,
  type RuleMirror,
} from '@subdeck/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bell,
  Clock,
  Download,
  Gauge,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { useToast } from '@/components/ui/Toast';
import {
  PanelCard,
  PanelHead,
  SemanticBadge,
  V3Button,
  V3Dialog,
  V3Switch,
} from '@/components/v3/Primitives';
import { formatRelativeTime } from '@/lib/format';

const LOG_CATEGORY_OPTIONS = [
  { value: 'all', label: '全部分类' },
  { value: 'mcp', label: 'MCP 调用 (mcp)' },
  { value: 'pull', label: '客户端拉取 (pull)' },
  { value: 'source', label: '订阅同步 (source)' },
  { value: 'probe', label: '节点测活 (probe)' },
  { value: 'alert', label: '回退预警 (alert)' },
  { value: 'auth', label: '登录安全 (auth)' },
  { value: 'config', label: '配置变更 (config)' },
] as const;

export function SettingsLogsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const v3ImportInputRef = useRef<HTMLInputElement | null>(null);

  // Audit logs
  const [logCategory, setLogCategory] = useState<string>('all');
  const [clearLogsOpen, setClearLogsOpen] = useState(false);

  // V3 Config Export/Import
  const [maskSecrets, setMaskSecrets] = useState(true);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importText, setImportText] = useState('');
  const [importResult, setImportResult] = useState<{
    warnings: string[];
    counts: Record<string, number>;
  } | null>(null);

  // Legacy AES-GCM backup export & restore (for APP_SECRET rotation)
  const [legacyPassphrase, setLegacyPassphrase] = useState('');
  const [legacyRestoreText, setLegacyRestoreText] = useState('');
  const [legacyInspect, setLegacyInspect] = useState<BackupInspectResponse | null>(null);
  const legacyFileInputRef = useRef<HTMLInputElement | null>(null);

  // System settings local form
  const [brandingTitle, setBrandingTitle] = useState('SubDeck');
  const [defaultUa, setDefaultUa] = useState('mihomo');
  const [ruleMirror, setRuleMirror] = useState<RuleMirror>('jsdelivr-testingcf');
  const [ruleMirrorProxyPrefix, setRuleMirrorProxyPrefix] = useState('');
  const [upstreamProxyEnabled, setUpstreamProxyEnabled] = useState(false);
  const [upstreamProxyUrl, setUpstreamProxyUrl] = useState('');

  // Probe schedule & webhook form
  const [probeDraft, setProbeDraft] = useState<ProbeConfig | null>(null);

  // Password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const logsQuery = useQuery({
    queryKey: queryKeys.system.auditLogs.filtered(logCategory),
    queryFn: () => api.queryAuditLogs({ category: logCategory, limit: 120 }),
  });

  const settingsQuery = useQuery({
    queryKey: queryKeys.system.settings(),
    queryFn: api.getSettings,
  });

  const probeSettingsQuery = useQuery({
    queryKey: queryKeys.settings.probe(),
    queryFn: api.getProbeSettings,
  });

  useEffect(() => {
    const s = settingsQuery.data;
    if (!s) return;
    setBrandingTitle(s.brandingTitle);
    setDefaultUa(s.defaultFetchUserAgent);
    setRuleMirror(s.ruleMirror);
    setRuleMirrorProxyPrefix(s.ruleMirrorProxyPrefix ?? '');
    setUpstreamProxyEnabled(s.upstreamProxyEnabled);
  }, [settingsQuery.data]);

  useEffect(() => {
    if (probeSettingsQuery.data?.config) {
      setProbeDraft(probeSettingsQuery.data.config);
    }
  }, [probeSettingsQuery.data?.config]);

  const clearLogsMut = useMutation({
    mutationFn: () => api.clearAuditLogs(),
    onSuccess: () => {
      setClearLogsOpen(false);
      void qc.invalidateQueries({ queryKey: queryKeys.system.auditLogs.all() });
      toast.success('运行日志已清空');
    },
    onError: (err) => toast.error('清空日志失败', err instanceof Error ? err.message : String(err)),
  });

  const exportV3Mut = useMutation({
    mutationFn: () => api.exportConfigV3(maskSecrets),
    onSuccess: (payload) => {
      const json = JSON.stringify(payload, null, 2);
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = maskSecrets ? 'subdeck-config-v3-masked.json' : 'subdeck-config-v3-full.json';
      a.click();
      URL.revokeObjectURL(url);
      toast.success(maskSecrets ? '已导出脱敏全局配置' : '已导出含原始密钥的全局配置');
    },
    onError: (err) => toast.error('导出失败', err instanceof Error ? err.message : String(err)),
  });

  const importV3Mut = useMutation({
    mutationFn: async () => {
      const parsed = JSON.parse(importText.trim());
      return api.importConfigV3(parsed, importMode);
    },
    onSuccess: (res) => {
      setImportResult({ warnings: res.warnings, counts: res.counts });
      void qc.invalidateQueries({ queryKey: queryKeys.pools.all() });
      void qc.invalidateQueries({ queryKey: queryKeys.cleaning.config() });
      void qc.invalidateQueries({ queryKey: queryKeys.templates.all() });
      void qc.invalidateQueries({ queryKey: queryKeys.profiles.all() });
      void qc.invalidateQueries({ queryKey: queryKeys.sources.all() });
      void qc.invalidateQueries({ queryKey: queryKeys.system.settings() });
      toast.success('全局配置导入完成', `模式：${res.mode}`);
    },
    onError: (err) => toast.error('导入失败', err instanceof Error ? err.message : String(err)),
  });

  const legacyExportMut = useMutation({
    mutationFn: () =>
      api.exportBackup({
        passphrase: legacyPassphrase.trim() || undefined,
        includeSnapshots: false,
      }),
    onSuccess: (text) => {
      const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'subdeck-backup-v1.json';
      a.click();
      URL.revokeObjectURL(url);
      toast.success('已导出兼容 V1 加密备份');
    },
    onError: (err) => toast.error('导出失败', err instanceof Error ? err.message : String(err)),
  });

  const legacyInspectMut = useMutation({
    mutationFn: () =>
      api.inspectBackup({
        backup: JSON.parse(legacyRestoreText.trim()),
        passphrase: legacyPassphrase.trim() || undefined,
      }),
    onSuccess: (info) => {
      setLegacyInspect(info);
      toast.success('备份校验通过', '确认无误后点击「确认恢复」');
    },
    onError: (err) => {
      setLegacyInspect(null);
      toast.error('备份校验失败', err instanceof Error ? err.message : String(err));
    },
  });

  const legacyRestoreMut = useMutation({
    mutationFn: () =>
      api.restoreBackup({
        mode: 'replace',
        backup: JSON.parse(legacyRestoreText.trim()),
        passphrase: legacyPassphrase.trim() || undefined,
      }),
    onSuccess: () => {
      setLegacyRestoreText('');
      setLegacyInspect(null);
      void qc.invalidateQueries();
      toast.success('V1 加密备份已恢复', '已使用当前 APP_SECRET 重新加密落库');
    },
    onError: (err) => toast.error('恢复失败', err instanceof Error ? err.message : String(err)),
  });

  const saveSettingsMut = useMutation({
    mutationFn: () =>
      api.updateSettings({
        brandingTitle: brandingTitle.trim() || 'SubDeck',
        defaultFetchUserAgent: defaultUa.trim() || 'mihomo',
        ruleMirror,
        ruleMirrorProxyPrefix: ruleMirrorProxyPrefix.trim() || null,
        upstreamProxyEnabled,
        ...(upstreamProxyUrl.trim() ? { upstreamProxyUrl: upstreamProxyUrl.trim() } : {}),
      }),
    onSuccess: () => {
      setUpstreamProxyUrl('');
      void qc.invalidateQueries({ queryKey: queryKeys.system.settings() });
      toast.success('系统设置已保存');
    },
    onError: (err) => toast.error('保存失败', err instanceof Error ? err.message : String(err)),
  });

  const testMirrorsMut = useMutation({
    mutationFn: () => api.testMirrors(),
    onError: (err) => toast.error('镜像测速失败', err instanceof Error ? err.message : String(err)),
  });

  const saveProbeMut = useMutation({
    mutationFn: (cfg: ProbeConfig) => api.updateProbeSettings(cfg),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.settings.probe() });
      toast.success('定时巡检与告警配置已保存');
    },
    onError: (err) =>
      toast.error('保存巡检配置失败', err instanceof Error ? err.message : String(err)),
  });

  const testWebhookMut = useMutation({
    mutationFn: () =>
      api.testProbeWebhook({
        webhookUrl: probeDraft?.alertWebhookUrl?.trim() || undefined,
      }),
    onSuccess: (res) => {
      if (res.ok) {
        toast.success('测试告警发送成功', `通道：${res.provider}`);
      } else {
        toast.error('测试告警失败', res.error || `状态码 ${res.status ?? '未知'}`);
      }
    },
    onError: (err) => toast.error('测试告警失败', err instanceof Error ? err.message : String(err)),
  });

  const changePwdMut = useMutation({
    mutationFn: async () => {
      if (newPassword.length < 10) throw new Error('新密码长度至少 10 位');
      if (newPassword !== confirmPassword) throw new Error('两次输入的新密码不一致');
      return api.changePassword({ currentPassword, newPassword });
    },
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('管理员密码已更新', '所有旧会话 Cookie 将失效');
      void qc.invalidateQueries({ queryKey: queryKeys.auth.status() });
    },
    onError: (err) => toast.error('修改密码失败', err instanceof Error ? err.message : String(err)),
  });

  const handleLoadV3File = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setImportText(content);
      toast.info('已载入配置文件', '点击「导入配置」生效');
    } catch {
      toast.error('读取文件失败');
    } finally {
      e.target.value = '';
    }
  };

  const logs = logsQuery.data?.items ?? [];

  return (
    <div className="grid gap-3 lg:grid-cols-12">
      {/* Left 7 columns: Runtime & Audit Logs */}
      <div className="min-w-0 lg:col-span-7">
        <PanelCard>
          <PanelHead
            title="运行与审计日志"
            count={logsQuery.data?.total ?? logs.length}
            actions={
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label="按分类筛选日志"
                  value={logCategory}
                  onChange={(e) => setLogCategory(e.target.value)}
                  className="v3-select h-7 text-xs"
                >
                  {LOG_CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <V3Button
                  size="xs"
                  onClick={() =>
                    void qc.invalidateQueries({ queryKey: queryKeys.system.auditLogs.all() })
                  }
                >
                  <RefreshCw className="h-3 w-3" />
                  刷新
                </V3Button>
                <V3Button size="xs" variant="danger" onClick={() => setClearLogsOpen(true)}>
                  <Trash2 className="h-3 w-3" />
                  清空
                </V3Button>
              </div>
            }
          />
          <div className="max-h-[760px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/80">
            {logs.map((log) => (
              <div
                key={log.id}
                className="px-3 py-2 text-xs hover:bg-slate-50/60 dark:hover:bg-slate-800/30"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <SemanticBadge
                      tone={
                        log.level === 'error' ? 'rose' : log.level === 'warn' ? 'amber' : 'neutral'
                      }
                    >
                      {log.category}
                    </SemanticBadge>
                    <span className="font-mono text-[11px] font-medium text-slate-800 dark:text-slate-100">
                      {log.action}
                    </span>
                    {log.targetId && (
                      <code className="text-[10px] text-slate-400">{log.targetId}</code>
                    )}
                  </div>
                  <span className="text-[10px] text-slate-400">
                    {formatRelativeTime(log.createdAt)}
                  </span>
                </div>
                {Object.keys(log.detail ?? {}).length > 0 && (
                  <pre className="mt-1 overflow-x-auto rounded bg-slate-50 px-2 py-1 font-mono text-[10px] text-slate-600 dark:bg-slate-900/70 dark:text-slate-400">
                    {JSON.stringify(log.detail)}
                  </pre>
                )}
              </div>
            ))}
            {logs.length === 0 && (
              <div className="px-3 py-12 text-center text-xs text-slate-400 dark:text-slate-500">
                {logsQuery.isLoading ? '正在加载运行日志...' : '当前筛选下暂无日志记录'}
              </div>
            )}
          </div>
        </PanelCard>
      </div>

      {/* Right 5 columns: Global Config V3, System, Probe Schedule, Auth */}
      <div className="min-w-0 space-y-3 lg:col-span-5">
        {/* Global Config V3 Export/Import */}
        <PanelCard>
          <PanelHead
            title="全局配置导入导出 (V3)"
            badge={
              maskSecrets ? (
                <SemanticBadge tone="emerald">
                  <ShieldCheck className="h-3 w-3" />
                  已脱敏
                </SemanticBadge>
              ) : (
                <SemanticBadge tone="amber">
                  <AlertTriangle className="h-3 w-3" />
                  含原始密钥
                </SemanticBadge>
              )
            }
          />
          <div className="space-y-2.5 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <V3Switch
                label="脱敏导出模式"
                checked={maskSecrets}
                onCheckedChange={setMaskSecrets}
              />
              <V3Button
                size="xs"
                variant="primary"
                disabled={exportV3Mut.isPending}
                onClick={() => exportV3Mut.mutate()}
              >
                <Download className="h-3 w-3" />
                {exportV3Mut.isPending ? '导出中...' : '导出 JSON'}
              </V3Button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              脱敏模式会掩码上游订阅链接、自建密码、终端 Token 与 MCP 密钥，适合分享配置或交给 AI
              审计。
            </p>

            <div className="space-y-2 border-t border-slate-100 pt-2.5 dark:border-slate-800/80">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <select
                  aria-label="配置导入模式"
                  value={importMode}
                  onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
                  className="v3-select h-7 text-xs"
                >
                  <option value="merge">增量合并（保留既有密钥）</option>
                  <option value="replace">全量替换（按导入覆盖）</option>
                </select>
                <div className="flex items-center gap-1.5">
                  <input
                    ref={v3ImportInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={handleLoadV3File}
                  />
                  <V3Button size="xs" onClick={() => v3ImportInputRef.current?.click()}>
                    <Upload className="h-3 w-3" />
                    选择文件
                  </V3Button>
                  <V3Button
                    size="xs"
                    variant="primary"
                    disabled={!importText.trim() || importV3Mut.isPending}
                    onClick={() => importV3Mut.mutate()}
                  >
                    {importV3Mut.isPending ? '导入中...' : '导入配置'}
                  </V3Button>
                </div>
              </div>
              <textarea
                rows={3}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder="粘贴 subdeck.config.v3 JSON 或点击「选择文件」..."
                className="v3-input w-full py-1.5 font-mono text-[11px]"
              />
              {importResult && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2 text-[11px] text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
                  <div>导入统计：{JSON.stringify(importResult.counts)}</div>
                  {importResult.warnings.map((w) => (
                    <div key={w} className="mt-0.5 text-amber-700 dark:text-amber-300">
                      ⚠ {w}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <details className="border-t border-slate-100 pt-2 dark:border-slate-800/80">
              <summary className="cursor-pointer text-[11px] text-slate-500 hover:text-slate-700 dark:text-slate-400">
                口令加密备份与跨 APP_SECRET 恢复 (V1 AES-GCM)
              </summary>
              <div className="mt-2 space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    value={legacyPassphrase}
                    onChange={(e) => setLegacyPassphrase(e.target.value)}
                    placeholder="备份口令（更换 APP_SECRET 时推荐设置）"
                    className="v3-input h-7 flex-1 text-xs"
                  />
                  <V3Button
                    size="xs"
                    disabled={legacyExportMut.isPending}
                    onClick={() => legacyExportMut.mutate()}
                  >
                    导出 V1
                  </V3Button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    ref={legacyFileInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      try {
                        setLegacyRestoreText(await file.text());
                        setLegacyInspect(null);
                      } finally {
                        e.target.value = '';
                      }
                    }}
                  />
                  <V3Button size="xs" onClick={() => legacyFileInputRef.current?.click()}>
                    <Upload className="h-3 w-3" />
                    载入 V1 备份
                  </V3Button>
                  <V3Button
                    size="xs"
                    disabled={!legacyRestoreText.trim() || legacyInspectMut.isPending}
                    onClick={() => legacyInspectMut.mutate()}
                  >
                    校验口令
                  </V3Button>
                  <V3Button
                    size="xs"
                    variant="danger"
                    disabled={!legacyInspect || legacyRestoreMut.isPending}
                    onClick={() => legacyRestoreMut.mutate()}
                  >
                    {legacyRestoreMut.isPending ? '恢复中...' : '确认恢复'}
                  </V3Button>
                </div>
                {legacyInspect && (
                  <div className="rounded border border-emerald-500/30 bg-emerald-500/8 p-2 text-[11px] text-emerald-700 dark:text-emerald-300">
                    校验通过：源 {legacyInspect.counts.sources} · 自建{' '}
                    {legacyInspect.counts.manualNodes} · 模板 {legacyInspect.counts.templates} ·
                    终端 {legacyInspect.counts.profiles}
                  </div>
                )}
              </div>
            </details>
          </div>
        </PanelCard>

        {/* System Settings & Mirrors */}
        <PanelCard>
          <PanelHead
            title="系统参数与规则镜像"
            actions={
              <V3Button
                size="xs"
                disabled={testMirrorsMut.isPending}
                onClick={() => testMirrorsMut.mutate()}
              >
                <Gauge className="h-3 w-3" />
                {testMirrorsMut.isPending ? '测速中...' : '镜像测速'}
              </V3Button>
            }
          />
          <div className="space-y-2.5 p-3 text-xs">
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label htmlFor="sys-brand" className="mb-1 block text-[11px] text-slate-500">
                  面板标题
                </label>
                <input
                  id="sys-brand"
                  value={brandingTitle}
                  onChange={(e) => setBrandingTitle(e.target.value)}
                  className="v3-input h-8 w-full text-xs"
                />
              </div>
              <div>
                <label htmlFor="sys-ua" className="mb-1 block text-[11px] text-slate-500">
                  默认拉取 User-Agent
                </label>
                <input
                  id="sys-ua"
                  value={defaultUa}
                  onChange={(e) => setDefaultUa(e.target.value)}
                  className="v3-input h-8 w-full text-xs"
                />
              </div>
            </div>

            <div>
              <label htmlFor="sys-mirror" className="mb-1 block text-[11px] text-slate-500">
                默认规则集加速镜像
              </label>
              <select
                id="sys-mirror"
                value={ruleMirror}
                onChange={(e) => setRuleMirror(e.target.value as RuleMirror)}
                className="v3-select h-8 w-full text-xs"
              >
                <option value="jsdelivr-testingcf">jsDelivr TestingCF（推荐）</option>
                <option value="jsdelivr">jsDelivr 官方</option>
                <option value="jsdelivr-fastly">jsDelivr Fastly</option>
                <option value="ghproxy">GHProxy 代理</option>
                <option value="off">直连 GitHub Raw</option>
              </select>
            </div>

            {ruleMirror === 'ghproxy' && (
              <div>
                <label
                  htmlFor="sys-ghproxy-prefix"
                  className="mb-1 block text-[11px] text-slate-500"
                >
                  GHProxy 代理前缀 URL
                </label>
                <input
                  id="sys-ghproxy-prefix"
                  type="url"
                  value={ruleMirrorProxyPrefix}
                  onChange={(e) => setRuleMirrorProxyPrefix(e.target.value)}
                  placeholder="https://ghfast.top/"
                  className="v3-input h-8 w-full font-mono text-xs"
                />
              </div>
            )}

            {testMirrorsMut.data?.results && (
              <div className="flex flex-wrap gap-1.5">
                {testMirrorsMut.data.results.map((r) => (
                  <SemanticBadge key={r.id} tone={r.ok ? 'emerald' : 'rose'}>
                    {r.name}: {r.ok && r.latencyMs != null ? `${r.latencyMs}ms` : '失败'}
                  </SemanticBadge>
                ))}
              </div>
            )}

            <div className="space-y-1.5 border-t border-slate-100 pt-2 dark:border-slate-800/80">
              <V3Switch
                label="启用上游订阅拉取代理"
                checked={upstreamProxyEnabled}
                onCheckedChange={setUpstreamProxyEnabled}
              />
              {upstreamProxyEnabled && (
                <input
                  type="text"
                  value={upstreamProxyUrl}
                  onChange={(e) => setUpstreamProxyUrl(e.target.value)}
                  placeholder={
                    settingsQuery.data?.upstreamProxyUrlRedacted || 'http://127.0.0.1:7890'
                  }
                  className="v3-input h-8 w-full font-mono text-xs"
                />
              )}
            </div>

            <div className="flex justify-end">
              <V3Button
                size="xs"
                variant="primary"
                disabled={saveSettingsMut.isPending}
                onClick={() => saveSettingsMut.mutate()}
              >
                {saveSettingsMut.isPending ? '保存中...' : '保存系统设置'}
              </V3Button>
            </div>
          </div>
        </PanelCard>

        {/* Probe Schedule & Alert Webhook */}
        <PanelCard>
          <PanelHead
            title="定时体检与告警通知"
            badge={
              probeSettingsQuery.data?.schedulerSupported === false ? (
                <SemanticBadge tone="neutral">Workers 无常驻定时</SemanticBadge>
              ) : probeSettingsQuery.data?.schedulerActive ? (
                <SemanticBadge tone="emerald" dot>
                  调度运行中
                </SemanticBadge>
              ) : (
                <SemanticBadge tone="neutral">未开启</SemanticBadge>
              )
            }
          />
          {probeDraft && (
            <div className="space-y-2.5 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <V3Switch
                  label="启用定时巡检"
                  checked={probeDraft.enabled}
                  onCheckedChange={(checked) => setProbeDraft({ ...probeDraft, enabled: checked })}
                />
                {probeSettingsQuery.data?.nextRunAt && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                    <Clock className="h-3 w-3" />
                    下次 {new Date(probeSettingsQuery.data.nextRunAt).toLocaleString()}
                  </span>
                )}
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <label htmlFor="probe-cron" className="mb-1 block text-[11px] text-slate-500">
                    Cron 表达式
                  </label>
                  <input
                    id="probe-cron"
                    value={probeDraft.cron}
                    onChange={(e) => setProbeDraft({ ...probeDraft, cron: e.target.value })}
                    className="v3-input h-8 w-full font-mono text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor="probe-min-nodes"
                    className="mb-1 block text-[11px] text-slate-500"
                  >
                    主力降级阈值（存活数）
                  </label>
                  <input
                    id="probe-min-nodes"
                    type="number"
                    min={0}
                    max={50}
                    value={probeDraft.minSurvivingNodes}
                    onChange={(e) =>
                      setProbeDraft({
                        ...probeDraft,
                        minSurvivingNodes: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="v3-input h-8 w-full font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="probe-exp-days" className="mb-1 block text-[11px] text-slate-500">
                    订阅到期预警（天）
                  </label>
                  <input
                    id="probe-exp-days"
                    type="number"
                    min={0}
                    max={90}
                    value={probeDraft.alertOnExpiryDays}
                    onChange={(e) =>
                      setProbeDraft({
                        ...probeDraft,
                        alertOnExpiryDays: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="v3-input h-8 w-full font-mono text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor="probe-traffic-pct"
                    className="mb-1 block text-[11px] text-slate-500"
                  >
                    流量耗尽预警（%）
                  </label>
                  <input
                    id="probe-traffic-pct"
                    type="number"
                    min={0}
                    max={100}
                    value={probeDraft.alertOnTrafficPercent}
                    onChange={(e) =>
                      setProbeDraft({
                        ...probeDraft,
                        alertOnTrafficPercent: Math.min(
                          100,
                          Math.max(0, Number(e.target.value) || 0),
                        ),
                      })
                    }
                    className="v3-input h-8 w-full font-mono text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <span className="block text-[11px] text-slate-500">
                  定时启用探测插件 ({probeDraft.enabledPlugins.length})
                </span>
                <div className="flex flex-wrap gap-1">
                  {PROBE_PLUGIN_CATALOG.map((p) => {
                    const active = probeDraft.enabledPlugins.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setProbeDraft({
                            ...probeDraft,
                            enabledPlugins: active
                              ? probeDraft.enabledPlugins.filter((id) => id !== p.id)
                              : [...probeDraft.enabledPlugins, p.id],
                          })
                        }
                        className={
                          active
                            ? 'cursor-pointer rounded border border-indigo-500 bg-indigo-500/12 px-1.5 py-0.5 text-[10px] text-indigo-700 dark:text-indigo-300'
                            : 'cursor-pointer rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-500 dark:border-slate-700'
                        }
                      >
                        {p.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label htmlFor="probe-webhook" className="mb-1 block text-[11px] text-slate-500">
                  告警 Webhook（支持 Telegram / Bark / 通用 Webhook）
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="probe-webhook"
                    type="url"
                    value={probeDraft.alertWebhookUrl ?? ''}
                    onChange={(e) =>
                      setProbeDraft({
                        ...probeDraft,
                        alertWebhookUrl: e.target.value.trim() || undefined,
                      })
                    }
                    placeholder="https://api.day.app/xxx/ 或 Webhook URL"
                    className="v3-input h-8 flex-1 font-mono text-xs"
                  />
                  <V3Button
                    size="xs"
                    disabled={testWebhookMut.isPending}
                    onClick={() => testWebhookMut.mutate()}
                  >
                    <Bell className="h-3 w-3" />
                    测试
                  </V3Button>
                </div>
              </div>

              <div className="flex justify-end">
                <V3Button
                  size="xs"
                  variant="primary"
                  disabled={saveProbeMut.isPending}
                  onClick={() => saveProbeMut.mutate(probeDraft)}
                >
                  {saveProbeMut.isPending ? '保存中...' : '保存巡检配置'}
                </V3Button>
              </div>
            </div>
          )}
        </PanelCard>

        {/* Account Security */}
        <PanelCard>
          <PanelHead title="管理员安全与会话" />
          <div className="space-y-2.5 p-3 text-xs">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              敏感凭据由服务端环境变量 <code className="font-mono">APP_SECRET</code>{' '}
              加密保存；修改管理员密码会立即吊销现有登录 Cookie 会话。
            </p>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="当前密码"
              className="v3-input h-8 w-full text-xs"
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="新密码（至少 10 位）"
                className="v3-input h-8 w-full text-xs"
              />
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="确认新密码"
                className="v3-input h-8 w-full text-xs"
              />
            </div>
            <div className="flex justify-end">
              <V3Button
                size="xs"
                variant="secondary"
                disabled={changePwdMut.isPending || !currentPassword || !newPassword}
                onClick={() => changePwdMut.mutate()}
              >
                <KeyRound className="h-3 w-3" />
                {changePwdMut.isPending ? '更新中...' : '修改密码'}
              </V3Button>
            </div>
          </div>
        </PanelCard>
      </div>

      {/* Clear Logs Confirm */}
      <V3Dialog
        open={clearLogsOpen}
        onOpenChange={setClearLogsOpen}
        title="确认清空全部审计日志？"
        description="清空后不可恢复，不影响系统配置与订阅分发。"
        footer={
          <>
            <V3Button size="sm" onClick={() => setClearLogsOpen(false)}>
              取消
            </V3Button>
            <V3Button
              size="sm"
              variant="danger"
              disabled={clearLogsMut.isPending}
              onClick={() => clearLogsMut.mutate()}
            >
              {clearLogsMut.isPending ? '清空中...' : '确认清空'}
            </V3Button>
          </>
        }
      >
        <p className="text-xs text-slate-600 dark:text-slate-300">
          此操作会删除 `audit_logs` 表中的全部历史记录。
        </p>
      </V3Dialog>
    </div>
  );
}
