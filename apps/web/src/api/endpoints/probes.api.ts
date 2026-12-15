import type {
  NodeHealthListResponse,
  ProbeConfig,
  ProbePluginInfo,
  TestWebhookResponse,
} from '@subdeck/shared';
import { request } from '../request';

/** `GET/PUT /api/settings/probe` 的响应形状：保存后服务端热更新 croner 并回传下次执行时间。 */
export interface ProbeSettingsResponse {
  config: ProbeConfig;
  nextRunAt: number | null;
  schedulerSupported?: boolean;
  schedulerActive: boolean;
}

export interface ProbeAbortResponse {
  ok: boolean;
  aborted: boolean;
}

export const probesApi = {
  getProbePlugins: () =>
    request<{ available: boolean; corePath: string | null; plugins: ProbePluginInfo[] }>(
      '/api/probes/plugins',
    ),
  getProbeHealth: () => request<NodeHealthListResponse>('/api/probes/health'),
  /** 显式中止当前体检：服务端会落库已产出的部分结果并发 done{aborted:true} 帧。 */
  abortProbeRun: () => request<ProbeAbortResponse>('/api/probes/abort', { method: 'POST' }),
  getProbeSettings: () => request<ProbeSettingsResponse>('/api/settings/probe'),
  /** Zod 全量校验：必须先 GET 预填整份 config 再覆盖修改字段。Cron 非法 → 400 INVALID_CRON。 */
  updateProbeSettings: (body: ProbeConfig) =>
    request<ProbeSettingsResponse>('/api/settings/probe', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  /** 测试告警通道；不传 webhookUrl 时使用已保存配置。 */
  testProbeWebhook: (body: { webhookUrl?: string }) =>
    request<TestWebhookResponse>('/api/settings/probe/test-webhook', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};
