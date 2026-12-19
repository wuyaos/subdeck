import type {
  CreateNodePoolRequest,
  GlobalConfigV3,
  InPlaceCleaningConfig,
  McpSettingsDto,
  McpSnapshotSummary,
  NodeHealthDto,
  NodePoolDto,
  UpdateInPlaceCleaningConfig,
  UpdateMcpSettingsRequest,
  UpdateNodePoolRequest,
} from '@subdeck/shared';
import { ApiError, request, unwrapArray } from '../request';

export interface InspectedNodeItemDto {
  id: string;
  dedupKey?: string;
  name: string;
  originalName: string;
  status: 'available' | 'blocked';
  blockReason?: string;
  sourceId: string;
  sourceName: string;
  isManual: boolean;
  protocol: string;
  server: string;
  port: number;
  region?: string;
  multiplier?: number;
  health?: NodeHealthDto;
}

export interface InspectNodesResponseDto {
  items: InspectedNodeItemDto[];
  counts: {
    input: number;
    available: number;
    blocked: number;
    filteredOut: number;
    deduped: number;
    matched: number;
    alive?: number;
    untested?: number;
    blockReasons?: Record<string, number>;
  };
  cleaningConfig: InPlaceCleaningConfig;
  poolMissingHealthCount: number;
  diagnostics: Array<{ code: string; severity: string; message: string; hint?: string }>;
}

export interface McpToolCatalogItem {
  name: string;
  domain: 'nodes' | 'strategies' | 'outputs';
  access: 'read' | 'write';
  labelZh: string;
  description: string;
}

export const poolsApi = {
  listPools: async () => unwrapArray<NodePoolDto>(await request<unknown>('/api/pools'), 'pools'),
  createPool: (body: CreateNodePoolRequest) =>
    request<NodePoolDto>('/api/pools', { method: 'POST', body: JSON.stringify(body) }),
  updatePool: (id: string, body: UpdateNodePoolRequest) =>
    request<NodePoolDto>(`/api/pools/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deletePool: (id: string) =>
    request<{ ok: boolean; detachedProfiles: number }>(`/api/pools/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  inspectNodes: (
    params: {
      poolId?: string;
      sourceId?: string;
      status?: 'available' | 'blocked' | 'all';
      region?: string;
      onlyQuality?: boolean;
      onlyAi?: boolean;
      keyword?: string;
      limit?: number;
    } = {},
  ) => {
    const sp = new URLSearchParams();
    if (params.poolId) sp.set('poolId', params.poolId);
    if (params.sourceId) sp.set('sourceId', params.sourceId);
    if (params.status) sp.set('status', params.status);
    if (params.region) sp.set('region', params.region);
    if (params.onlyQuality) sp.set('onlyQuality', 'true');
    if (params.onlyAi) sp.set('onlyAi', 'true');
    if (params.keyword) sp.set('keyword', params.keyword);
    if (params.limit) sp.set('limit', String(params.limit));
    const qs = sp.toString();
    return request<InspectNodesResponseDto>(`/api/pools/inspect${qs ? `?${qs}` : ''}`);
  },
};

export const cleaningApi = {
  getCleaningConfig: () =>
    request<{ config: InPlaceCleaningConfig; updatedAt: number | null }>('/api/settings/cleaning'),
  patchCleaningConfig: (patch: UpdateInPlaceCleaningConfig) =>
    request<{ config: InPlaceCleaningConfig; updatedAt: number }>('/api/settings/cleaning', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
};

export const mcpApi = {
  getMcpSettings: () =>
    request<{
      settings: McpSettingsDto;
      endpointUrl: string;
      tools: McpToolCatalogItem[];
    }>('/api/mcp/settings'),
  updateMcpSettings: (patch: UpdateMcpSettingsRequest) =>
    request<{ settings: McpSettingsDto }>('/api/mcp/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  rotateMcpToken: () =>
    request<{ token: string; settings: McpSettingsDto }>('/api/mcp/rotate-token', {
      method: 'POST',
    }),
  listMcpSnapshots: async (limit = 20) =>
    unwrapArray<McpSnapshotSummary>(
      await request<unknown>(`/api/mcp/snapshots?limit=${limit}`),
      'snapshots',
    ),
  rollbackMcpSnapshot: (snapshotId: string) =>
    request<{ ok: boolean; snapshotId: string; restoredAt: number }>('/api/mcp/rollback', {
      method: 'POST',
      body: JSON.stringify({ snapshotId }),
    }),
  fetchMcpSkillMd: async (modules?: string[], customRules?: string) => {
    const sp = new URLSearchParams();
    if (modules && modules.length > 0) sp.set('modules', modules.join(','));
    if (customRules?.trim()) sp.set('custom', customRules.trim());
    const qs = sp.toString();
    const res = await fetch(`/api/mcp/skill.md${qs ? `?${qs}` : ''}`, { credentials: 'include' });
    if (!res.ok) throw new ApiError(`获取 SKILL.md 失败 (${res.status})`, res.status);
    return res.text();
  },
};

export const configV3Api = {
  exportConfigV3: (maskSecrets = true) =>
    request<GlobalConfigV3>('/api/backup/config-v3/export', {
      method: 'POST',
      body: JSON.stringify({ maskSecrets }),
    }),
  importConfigV3: (config: unknown, mode: 'merge' | 'replace' = 'merge') =>
    request<{
      ok: boolean;
      mode: 'merge' | 'replace';
      warnings: string[];
      counts: Record<string, number>;
    }>('/api/backup/config-v3/import', {
      method: 'POST',
      body: JSON.stringify({ config, mode }),
    }),
};
