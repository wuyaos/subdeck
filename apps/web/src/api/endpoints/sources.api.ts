import type {
  CreateManualNodeRequest,
  CreateSourceRequest,
  ImportManualNodesRequest,
  ManualNodeDto,
  ProbeExistingSourceRequest,
  ProbeSourceRequest,
  ProbeSourceResponse,
  RedactedProxyNode,
  SourceDetailDto,
  SourceSummaryDto,
  SourceSyncResult,
  UpdateManualNodeRequest,
  UpdateSourceRequest,
} from '@subdeck/shared';
import { request, unwrapArray, unwrapItem } from '../request';

export const sourcesApi = {
  listSources: async () =>
    unwrapArray<SourceSummaryDto>(await request<unknown>('/api/sources'), 'sources'),
  getSource: async (id: string) =>
    unwrapItem<SourceDetailDto>(
      await request<unknown>(`/api/sources/${encodeURIComponent(id)}`),
      'source',
    ),
  probeSource: (body: ProbeSourceRequest) =>
    request<ProbeSourceResponse>('/api/sources/probe', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  probeExistingSource: (id: string, body: ProbeExistingSourceRequest) =>
    request<ProbeSourceResponse>(`/api/sources/${encodeURIComponent(id)}/probe`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createSource: async (body: Omit<CreateSourceRequest, 'name'> & { name?: string }) =>
    unwrapItem<SourceSummaryDto>(
      await request<unknown>('/api/sources', { method: 'POST', body: JSON.stringify(body) }),
      'source',
    ),
  updateSource: async (id: string, body: UpdateSourceRequest) =>
    unwrapItem<SourceSummaryDto>(
      await request<unknown>(`/api/sources/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
      'source',
    ),
  deleteSource: (id: string) =>
    request<{ ok: boolean }>(`/api/sources/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  syncSource: async (id: string) =>
    unwrapItem<SourceSyncResult>(
      await request<unknown>(`/api/sources/${encodeURIComponent(id)}/sync`, { method: 'POST' }),
      'result',
    ),
  syncAllSources: async () =>
    unwrapArray<SourceSyncResult>(
      await request<unknown>('/api/sources/sync-all', { method: 'POST' }),
      'results',
    ),
  listSourceNodes: async (id: string) =>
    unwrapArray<RedactedProxyNode>(
      await request<unknown>(`/api/sources/${encodeURIComponent(id)}/nodes`),
      'nodes',
    ),
};

export const manualNodesApi = {
  listManualNodes: async () =>
    unwrapArray<ManualNodeDto>(await request<unknown>('/api/manual-nodes'), 'nodes', 'manualNodes'),
  getManualNode: async (id: string) =>
    unwrapItem<ManualNodeDto>(
      await request<unknown>(`/api/manual-nodes/${encodeURIComponent(id)}`),
      'node',
      'manualNode',
    ),
  createManualNode: async (body: CreateManualNodeRequest) =>
    unwrapItem<ManualNodeDto>(
      await request<unknown>('/api/manual-nodes', { method: 'POST', body: JSON.stringify(body) }),
      'node',
      'manualNode',
    ),
  importManualNodesUri: (body: ImportManualNodesRequest) =>
    request<{
      items?: ManualNodeDto[];
      importedCount?: number;
      count?: number;
      nodes?: ManualNodeDto[];
      warnings?: string[];
    }>('/api/manual-nodes/import-uri', { method: 'POST', body: JSON.stringify(body) }),
  updateManualNode: async (id: string, body: UpdateManualNodeRequest) =>
    unwrapItem<ManualNodeDto>(
      await request<unknown>(`/api/manual-nodes/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
      'node',
      'manualNode',
    ),
  deleteManualNode: (id: string) =>
    request<{ ok: boolean }>(`/api/manual-nodes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
