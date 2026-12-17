import type {
  AuditLogDto,
  AuthStatusDto,
  BackupExportRequest,
  BackupInspectRequest,
  BackupInspectResponse,
  BackupRestoreRequest,
  ChangePasswordRequest,
  LoginRequest,
  SetupAdminRequest,
  SystemHealthDto,
  SystemSettingsDto,
  UpdateSystemSettingsRequest,
} from '@subdeck/shared';
import { ApiError, request, unwrapArray } from '../request';

export const authApi = {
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
};

export const backupApi = {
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
};

export const systemApi = {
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
  queryAuditLogs: (params: { category?: string; limit?: number; offset?: number } = {}) => {
    const sp = new URLSearchParams();
    if (params.category && params.category !== 'all') sp.set('category', params.category);
    if (params.limit !== undefined) sp.set('limit', String(params.limit));
    if (params.offset !== undefined) sp.set('offset', String(params.offset));
    const qs = sp.toString();
    return request<{ items: AuditLogDto[]; total: number }>(
      `/api/system/audit-logs${qs ? `?${qs}` : ''}`,
    );
  },
  clearAuditLogs: () => request<{ ok: boolean }>('/api/system/audit-logs', { method: 'DELETE' }),
};
