import { resolveEffectiveTemplateIrJson } from '@subdeck/db';
import type { StrategyExportV3 } from '@subdeck/shared';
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
  format: 'json' | 'yaml' | 'v3',
): Promise<TemplateExportPayload> {
  const store = resolveStore(deps);
  const row = await store.templates.getTemplateById(id);
  if (!row) {
    throw new ApiError(404, 'Template not found', 'NOT_FOUND');
  }

  const sanitizedIr = parseTemplateIr(resolveEffectiveTemplateIrJson(row));
  const safeBase = row.name.replace(/[^\w\u4e00-\u9fa5.-]+/g, '_');

  if (format === 'yaml') {
    return {
      body: YAML.stringify(sanitizedIr, { lineWidth: 0 }),
      contentType: 'text/yaml; charset=utf-8',
      filename: `${safeBase}.subdeck-template.yaml`,
    };
  }

  if (format === 'v3') {
    const envelope: StrategyExportV3 = {
      schema: 'subdeck.strategy.v3',
      exportedAt: new Date().toISOString(),
      strategy: {
        name: row.name,
        description: row.description,
        ir: sanitizedIr,
      },
    };
    return {
      body: JSON.stringify(envelope, null, 2),
      contentType: 'application/json; charset=utf-8',
      filename: `${safeBase}.subdeck-strategy-v3.json`,
    };
  }

  return {
    body: JSON.stringify(sanitizedIr, null, 2),
    contentType: 'application/json; charset=utf-8',
    filename: `${safeBase}.subdeck-template.json`,
  };
}
