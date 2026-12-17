/**
 * API 客户端聚合门面：底层 `request` 封装在 `./request`，按资源域分片在 `./endpoints/*`。
 * 此文件仅做聚合重导出，保持既有调用方 `import { api, ApiError } from '@/api/client'` 零改动。
 */

import { probesApi } from './endpoints/probes.api';
import { profilesApi } from './endpoints/profiles.api';
import { manualNodesApi, sourcesApi } from './endpoints/sources.api';
import { authApi, backupApi, systemApi } from './endpoints/system.api';
import { catalogApi, templatesApi } from './endpoints/templates.api';
import { cleaningApi, configV3Api, mcpApi, poolsApi } from './endpoints/v3.api';

export type { ProbeAbortResponse, ProbeSettingsResponse } from './endpoints/probes.api';
export { ApiError, setUnauthorizedHandler } from './request';

export const api = {
  ...authApi,
  ...sourcesApi,
  ...probesApi,
  ...manualNodesApi,
  ...templatesApi,
  ...profilesApi,
  ...catalogApi,
  ...backupApi,
  ...systemApi,
  ...poolsApi,
  ...cleaningApi,
  ...mcpApi,
  ...configV3Api,
};
