import type {
  CreateTemplateRequest,
  ImportTemplateRequest,
  PreviewTemplateRequest,
  PreviewTemplateResponse,
  SimulateRouteRequest,
  SimulateRouteResponse,
  TemplateDetailDto,
  TemplateSummaryDto,
  UpdateTemplateRequest,
  ValidateTemplateRequest,
  ValidateTemplateResponse,
} from '@subdeck/shared';
import type { CatalogRuleSetEntry, QureIconRule, RegionEmojiEntry } from '@subdeck/shared/presets';
import { ApiError, request, unwrapArray, unwrapItem } from '../request';

export const templatesApi = {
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
  resetBuiltinTemplate: async (id: string) =>
    unwrapItem<TemplateDetailDto>(
      await request<unknown>(`/api/templates/${encodeURIComponent(id)}/reset`, { method: 'POST' }),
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
  exportTemplateText: async (id: string, format: 'json' | 'yaml' | 'v3'): Promise<string> => {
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
  previewTemplateRulesFlat: (id: string, body: PreviewTemplateRequest) =>
    request<{
      entries: Array<{
        order: number;
        source: string;
        sourceId?: string;
        sourceName?: string;
        line: string;
        target: string;
      }>;
      text: string;
      cleaningSource: 'global' | 'template';
    }>(`/api/templates/${encodeURIComponent(id)}/rules-flat`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};

export const catalogApi = {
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
};
