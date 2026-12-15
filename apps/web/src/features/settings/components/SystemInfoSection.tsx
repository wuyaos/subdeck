import type { UseMutationResult, UseQueryResult } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import type { api } from '@/api/client';
import { Button, Card, FieldLabel, Input, Switch } from '@/components/ui/Primitives';

type SettingsData = Awaited<ReturnType<typeof api.getSettings>>;

interface SystemInfoSectionProps {
  brandingTitle: string;
  setBrandingTitle: (v: string) => void;
  defaultUa: string;
  setDefaultUa: (v: string) => void;
  upstreamProxyEnabled: boolean;
  setUpstreamProxyEnabled: (v: boolean) => void;
  upstreamProxyUrl: string;
  setUpstreamProxyUrl: (v: string) => void;
  settingsQuery: UseQueryResult<SettingsData, Error>;
  updateSettingsMutation: UseMutationResult<
    Awaited<ReturnType<typeof api.updateSettings>>,
    Error,
    void
  >;
}

export function SystemInfoSection({
  brandingTitle,
  setBrandingTitle,
  defaultUa,
  setDefaultUa,
  upstreamProxyEnabled,
  setUpstreamProxyEnabled,
  upstreamProxyUrl,
  setUpstreamProxyUrl,
  settingsQuery,
  updateSettingsMutation,
}: SystemInfoSectionProps) {
  return (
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
  );
}
