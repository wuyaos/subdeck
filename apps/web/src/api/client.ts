import type {
  AuditLogDto,
  AuthStatusDto,
  BackupExportRequest,
  BackupInspectRequest,
  BackupInspectResponse,
  BackupRestoreRequest,
  ChangePasswordRequest,
  CreateManualNodeRequest,
  CreateProfileRequest,
  CreateSourceRequest,
  CreateTemplateRequest,
  ImportManualNodesRequest,
  ImportTemplateRequest,
  LoginRequest,
  ManualNodeDto,
  NodeHealthListResponse,
  PreviewTemplateRequest,
  PreviewTemplateResponse,
  ProbeConfig,
  ProbePluginInfo,
  ProbeSourceRequest,
  ProbeSourceResponse,
  ProfileDetailDto,
  ProfileSummaryDto,
  RedactedProxyNode,
  SetupAdminRequest,
  SimulateRouteRequest,
  SimulateRouteResponse,
  SourceDetailDto,
  SourceSummaryDto,
  SourceSyncResult,
  SystemHealthDto,
  SystemSettingsDto,
  TemplateDetailDto,
  TemplateSummaryDto,
  TestWebhookResponse,
  UpdateManualNodeRequest,
  UpdateProfileRequest,
  UpdateSourceRequest,
  UpdateSystemSettingsRequest,
  UpdateTemplateRequest,
  ValidateTemplateRequest,
  ValidateTemplateResponse,
} from '@subdeck/shared';
import type { CatalogRuleSetEntry, QureIconRule, RegionEmojiEntry } from '@subdeck/shared/presets';

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(fn: (() => void) | null) {
  unauthorizedHandler = fn;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');
  const payload = isJson ? await res.json().catch(() => null) : await res.text().catch(() => null);

  if (!res.ok) {
    if (res.status === 401 && unauthorizedHandler) {
      unauthorizedHandler();
    }
    const obj = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
    const msg =
      (typeof obj.error === 'string' && obj.error) ||
      (typeof obj.message === 'string' && obj.message) ||
      `请求失败 (${res.status})`;
    const code = typeof obj.code === 'string' ? obj.code : undefined;
    throw new ApiError(msg, res.status, code, obj.details ?? payload);
  }

  return payload as T;
}

/** `GET/PUT /api/settings/probe` 的响应形状：保存后服务端热更新 croner 并回传下次执行时间。 */
export interface ProbeSettingsResponse {
  config: ProbeConfig;
  nextRunAt: number | null;
  schedulerActive: boolean;
}

export interface ProbeAbortResponse {
  ok: boolean;
  aborted: boolean;
}

function unwrapArray<T>(data: unknown, ...keys: string[]): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === 'object') {
    const rec = data as Record<string, unknown>;
    for (const key of keys) {
      if (Array.isArray(rec[key])) return rec[key] as T[];
    }
    if (Array.isArray(rec.items)) return rec.items as T[];
    if (Array.isArray(rec.data)) return rec.data as T[];
  }
  return [];
}

function unwrapItem<T>(data: unknown, ...keys: string[]): T {
  if (data && typeof data === 'object') {
    const rec = data as Record<string, unknown>;
    for (const key of keys) {
      if (rec[key] !== undefined) return rec[key] as T;
    }
  }
  return data as T;
}

export const api = {
  // Auth
  authStatus: () => request<AuthStatusDto>('/api/auth/status'),
  setupAdmin: (body: SetupAdminRequest) =>
    request<{ ok?: boolean; user?: { id: string; username: string } }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  login: (body: LoginRequest) =>
    request<{ ok?: boolean; user?: { id: string; username: string } }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  changePassword: (body: ChangePasswordRequest) =>
    request<{ ok: boolean }>('/api/auth/password', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  // Sources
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

  // Probes & Node Quality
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

  // Manual Nodes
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

  // Templates
  listTemplates: async () =>
    unwrapArray<TemplateSummaryDto>(await request<unknown>('/api/templates'), 'templates'),
  getTemplate: async (id: string) =>
    unwrapItem<TemplateDetailDto>(
      await request<unknown>(`/api/templates/${encodeURIComponent(id)}`),
      'template',
    ),
  createTemplate: async (body: CreateTemplateRequest) =>
    unwrapItem<TemplateDetailDto>(
      await request<unknown>('/api/templates', { method: 'POST', body: JSON.stringify(body) }),
      'template',
    ),
  cloneTemplate: async (id: string, name?: string) =>
    unwrapItem<TemplateDetailDto>(
      await request<unknown>(`/api/templates/${encodeURIComponent(id)}/clone`, {
        method: 'POST',
        body: JSON.stringify(name ? { name } : {}),
      }),
      'template',
    ),
  updateTemplate: async (id: string, body: UpdateTemplateRequest) =>
    unwrapItem<TemplateDetailDto>(
      await request<unknown>(`/api/templates/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      }),
      'template',
    ),
  deleteTemplate: (id: string) =>
    request<{ ok: boolean }>(`/api/templates/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  validateTemplate: (body: ValidateTemplateRequest) =>
    request<ValidateTemplateResponse>('/api/templates/validate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  simulateRoute: (body: SimulateRouteRequest) =>
    request<SimulateRouteResponse>('/api/templates/simulate-route', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  importTemplate: async (body: ImportTemplateRequest) =>
    unwrapItem<TemplateDetailDto>(
      await request<unknown>('/api/templates/import', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
      'template',
    ),
  exportTemplateText: async (id: string, format: 'json' | 'yaml'): Promise<string> => {
    const res = await fetch(`/api/templates/${encodeURIComponent(id)}/export?format=${format}`, {
      credentials: 'include',
    });
    if (!res.ok) {
      throw new ApiError(`导出模板失败 (${res.status})`, res.status);
    }
    return res.text();
  },
  previewTemplate: (id: string, body: PreviewTemplateRequest) =>
    request<PreviewTemplateResponse>(`/api/templates/${encodeURIComponent(id)}/preview`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Profiles
  listProfiles: async () =>
    unwrapArray<ProfileSummaryDto>(await request<unknown>('/api/profiles'), 'profiles'),
  getProfile: async (id: string) =>
    unwrapItem<ProfileDetailDto>(
      await request<unknown>(`/api/profiles/${encodeURIComponent(id)}`),
      'profile',
    ),
  createProfile: async (body: CreateProfileRequest) =>
    unwrapItem<ProfileDetailDto>(
      await request<unknown>('/api/profiles', { method: 'POST', body: JSON.stringify(body) }),
      'profile',
    ),
  updateProfile: async (id: string, body: UpdateProfileRequest) =>
    unwrapItem<ProfileDetailDto>(
      await request<unknown>(`/api/profiles/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
      'profile',
    ),
  rotateProfileToken: async (id: string) =>
    unwrapItem<ProfileDetailDto>(
      await request<unknown>(`/api/profiles/${encodeURIComponent(id)}/rotate-token`, {
        method: 'POST',
      }),
      'profile',
    ),
  deleteProfile: (id: string) =>
    request<{ ok: boolean }>(`/api/profiles/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Catalog
  listCatalogRulesets: async () =>
    unwrapArray<CatalogRuleSetEntry>(
      await request<unknown>('/api/catalog/rulesets'),
      'rulesets',
      'catalog',
    ),
  listCatalogIcons: () =>
    request<{
      baseUrl?: string;
      icons?: Array<{ keyword: string; file: string; url?: string }>;
      rules?: QureIconRule[];
      regions?: Array<{ flag: string; label?: string; code?: string }>;
    }>('/api/catalog/icons'),
  listCatalogEmojiRules: () =>
    request<{ regions?: RegionEmojiEntry[] }>('/api/catalog/emoji-rules'),

  // Backup
  exportBackup: async (body: BackupExportRequest) => {
    const res = await fetch('/api/backup/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const errObj = await res.json().catch(() => ({}));
      throw new ApiError(
        (errObj as { error?: string }).error || `备份导出失败 (${res.status})`,
        res.status,
      );
    }
    return res.text();
  },
  inspectBackup: (body: BackupInspectRequest) =>
    request<BackupInspectResponse>('/api/backup/inspect', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  restoreBackup: (body: BackupRestoreRequest) =>
    request<{ ok: boolean }>('/api/backup/restore', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // System
  health: () => request<SystemHealthDto>('/api/system/health'),
  getSettings: () => request<SystemSettingsDto>('/api/system/settings'),
  testMirrors: () =>
    request<{
      results: Array<{
        id: string;
        name: string;
        url: string;
        ok: boolean;
        latencyMs: number | null;
        statusCode?: number;
        error?: string;
      }>;
    }>('/api/system/test-mirrors'),
  updateSettings: (body: UpdateSystemSettingsRequest) =>
    request<SystemSettingsDto>('/api/system/settings', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  listAuditLogs: async (limit = 50) =>
    unwrapArray<AuditLogDto>(
      await request<unknown>(`/api/system/audit-logs?limit=${limit}`),
      'logs',
      'auditLogs',
    ),
};
