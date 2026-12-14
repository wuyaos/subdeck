import YAML from 'yaml';
import { ApiError } from '../../middleware/error';
import type { AppDeps } from '../../types';
import { resolveStore } from '../store';
import { parseTemplateIr } from './template-dto';

export interface TemplateExportPayload {
  body: string;
  contentType: string;
  filename: string;
}

export async function exportTemplate(
  deps: AppDeps,
  id: string,
  format: 'json' | 'yaml',
): Promise<TemplateExportPayload> {
  const store = resolveStore(deps);
  const row = await store.templates.getTemplateById(id);
  if (!row) {
    throw new ApiError(404, 'Template not found', 'NOT_FOUND');
  }

  const sanitizedIr = parseTemplateIr(row.irJson);
  const filename = `${row.name.replace(/[^\w\u4e00-\u9fa5.-]+/g, '_')}.subdeck-template.${format}`;

  if (format === 'yaml') {
    return {
      body: YAML.stringify(sanitizedIr, { lineWidth: 0 }),
      contentType: 'text/yaml; charset=utf-8',
      filename,
    };
  }

  return {
    body: JSON.stringify(sanitizedIr, null, 2),
    contentType: 'application/json; charset=utf-8',
    filename,
  };
}
