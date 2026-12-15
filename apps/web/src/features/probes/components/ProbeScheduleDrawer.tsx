import type { ProbeConfig } from '@subdeck/shared';
import { useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { Button, Input } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { useProbeSettings } from '../hooks/useProbeSettings';
import { PluginCatalogPicker } from './PluginCatalogPicker';

export interface ProbeScheduleDrawerProps {
  open: boolean;
  onClose: () => void;
  /** 共享的默认启用插件集（与手动体检面板同一 state，切换由父级统一处理）。 */
  selectedPluginIds: readonly string[];
  onTogglePlugin: (pluginId: string) => void;
}

interface ScheduleFormState {
  enabled: boolean;
  cron: string;
  alertWebhookUrl: string;
}

const CRON_PRESETS: ReadonlyArray<{ label: string; cron: string }> = [
  { label: '每 5 分钟', cron: '*/5 * * * *' },
  { label: '每小时', cron: '0 * * * *' },
  { label: '每天凌晨', cron: '0 3 * * *' },
];

const PROVIDER_LABELS: Record<string, string> = {
  telegram: 'Telegram',
  bark: 'Bark',
  generic: '通用 Webhook',
  webhook: '通用 Webhook',
  none: '未配置告警通道',
};

function toFormState(config: ProbeConfig): ScheduleFormState {
  return {
    enabled: config.enabled,
    cron: config.cron,
    alertWebhookUrl: config.alertWebhookUrl ?? '',
  };
}

export function toProbeConfig(
  config: ProbeConfig,
  form: ScheduleFormState,
  selectedPluginIds: readonly string[],
): ProbeConfig {
  const url = form.alertWebhookUrl.trim();
  return {
    ...config,
    enabled: form.enabled,
    cron: form.cron.trim(),
    enabledPlugins: [...selectedPluginIds],
    alertWebhookUrl: url === '' ? undefined : url,
  };
}

interface TestResultState {
  ok: boolean;
  provider: string;
  error?: string;
}

/** 定时体检 / 告警配置抽屉：启用开关、Cron、默认插件集（与面板共享 state）、Webhook 测试。 */
export function ProbeScheduleDrawer({
  open,
  onClose,
  selectedPluginIds,
  onTogglePlugin,
}: ProbeScheduleDrawerProps) {
  const qc = useQueryClient();
  const toast = useToast();
  const settingsQuery = useProbeSettings();
  const config = settingsQuery.data?.config;
  const schedulerSupported = settingsQuery.data?.schedulerSupported ?? true;
  const schedulerActive = settingsQuery.data?.schedulerActive ?? false;
  const nextRunAt = settingsQuery.data?.nextRunAt ?? null;

  const [form, setForm] = useState<ScheduleFormState | null>(null);
  const [cronError, setCronError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResultState | null>(null);

  useEffect(() => {
    if (open && config) setForm(toFormState(config));
  }, [open, config]);

  const nextRunLabel = useMemo(() => {
    if (!schedulerSupported) return '当前环境不支持定时任务';
    if (!schedulerActive || !nextRunAt) return '未排程（定时未启用）';
    return new Date(nextRunAt).toLocaleString('zh-CN', { hour12: false });
  }, [schedulerSupported, schedulerActive, nextRunAt]);

  if (!open) return null;

  const handleSave = async () => {
    if (!config || !form) return;
    setSaving(true);
    setCronError(null);
    try {
      await api.updateProbeSettings(toProbeConfig(config, form, selectedPluginIds));
      await qc.invalidateQueries({ queryKey: queryKeys.settings.probe() });
      toast.success('定时与告警配置已保存');
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'INVALID_CRON') {
        setCronError('Cron 表达式无效，请检查格式（分 时 日 月 周）');
      } else {
        toast.error('保存失败', err instanceof Error ? err.message : String(err));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const webhookUrl = form?.alertWebhookUrl.trim();
      const res = await api.testProbeWebhook(webhookUrl ? { webhookUrl } : {});
      setTestResult({ ok: res.ok, provider: res.provider, error: res.error });
    } catch (err) {
      setTestResult({
        ok: false,
        provider: 'none',
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} aria-hidden="true" />
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            定时与告警设置
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-4">
          {!schedulerSupported && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
              当前运行环境（server-cf）不支持定时任务，配置仅保存
            </div>
          )}

          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">定时体检</h3>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={form?.enabled ?? false}
                onChange={(e) =>
                  setForm((prev) => (prev ? { ...prev, enabled: e.target.checked } : prev))
                }
                className="h-3.5 w-3.5 accent-indigo-600"
              />
              <span className="text-sm text-slate-700 dark:text-slate-200">启用定时体检</span>
            </label>
            <div>
              <Input
                value={form?.cron ?? ''}
                onChange={(e) => {
                  setForm((prev) => (prev ? { ...prev, cron: e.target.value } : prev));
                  setCronError(null);
                }}
                placeholder="*/30 * * * *"
                className="h-8 font-mono text-xs"
              />
              {cronError && <p className="mt-1 text-xs text-rose-500">{cronError}</p>}
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {CRON_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setForm((prev) => (prev ? { ...prev, cron: p.cron } : prev));
                      setCronError(null);
                    }}
                    className="cursor-pointer rounded border border-slate-200 px-2 py-0.5 text-[11px] text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-slate-400">下次执行：{nextRunLabel}</p>
            </div>
          </section>

          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              默认启用插件集
            </h3>
            <p className="text-[11px] text-slate-400">
              与手动体检面板的「检测项」实时联动，保存后作为服务端默认插件列表
            </p>
            <PluginCatalogPicker
              grouped
              selectedIds={selectedPluginIds}
              onToggle={onTogglePlugin}
            />
          </section>

          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              告警 Webhook
            </h3>
            <Input
              value={form?.alertWebhookUrl ?? ''}
              onChange={(e) =>
                setForm((prev) => (prev ? { ...prev, alertWebhookUrl: e.target.value } : prev))
              }
              placeholder="https://...（Telegram Bot / Bark / 通用 Webhook）"
              className="h-8 text-xs"
            />
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                loading={testing}
                onClick={() => void handleTest()}
              >
                发送测试
              </Button>
              {testResult && (
                <span
                  className={`text-xs ${
                    testResult.ok
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-500 dark:text-rose-400'
                  }`}
                >
                  {testResult.ok ? '测试通过' : '测试失败'} ·{' '}
                  {PROVIDER_LABELS[testResult.provider] ?? testResult.provider}
                  {testResult.error ? `：${testResult.error}` : ''}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400">
              输入框为空时，「发送测试」使用已保存配置中的 Webhook 地址
            </p>
          </section>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <Button size="sm" variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button size="sm" loading={saving} onClick={() => void handleSave()}>
            保存
          </Button>
        </div>
      </aside>
    </div>
  );
}
