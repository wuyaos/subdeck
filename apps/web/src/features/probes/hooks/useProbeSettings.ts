import { useQuery } from '@tanstack/react-query';
import { api, type ProbeSettingsResponse } from '@/api/client';
import { queryKeys } from '@/api/query-keys';

/**
 * 定时体检 / 告警配置（GET /api/settings/probe）。手动体检面板用它解析
 * 「默认启用插件集」，抽屉用它预填整份 ProbeConfig 后全量 PUT。
 */
export function useProbeSettings() {
  return useQuery<ProbeSettingsResponse>({
    queryKey: queryKeys.settings.probe(),
    queryFn: api.getProbeSettings,
  });
}
