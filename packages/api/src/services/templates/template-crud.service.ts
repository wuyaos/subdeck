import { validateTemplateIR } from '@subdeck/engine';
import { computeTemplateIrHash, resolveEffectiveTemplateIrJson } from '@subdeck/db';
import { StrategyExportV3Schema } from '@subdeck/shared';
import { generateUuid } from '@subdeck/shared/crypto';
import { type TemplateIRv1, TemplateIRv1Schema } from '@subdeck/shared/ir';
import {
  type CreateTemplateRequest,
  type ImportTemplateRequest,
  type TemplateDetailDto,
  type TemplateSummaryDto,
  UpdateTemplateRequestSchema,
} from '@subdeck/shared/models';
import YAML from 'yaml';
import { ApiError } from '../../middleware/error';
import type { AppDeps } from '../../types';
import { writeAuditLog } from '../audit';
import { resolveStore } from '../store';
import {
  parseTemplateIr,
  toTemplateDetailAsync,
  toTemplateSummaryAsync,
} from './template-dto';

export async function listTemplates(deps: AppDeps): Promise<{ items: TemplateSummaryDto[] }> {
  const store = resolveStore(deps);
  const [templateRows, profileRows] = await Promise.all([
    store.templates.listTemplatesBuiltinFirst(),
    store.profiles.listProfileTemplateIds(),
  ]);

  const refCounts = new Map<string, number>();
  for (const p of profileRows) {
    refCounts.set(p.templateId, (refCounts.get(p.templateId) ?? 0) + 1);
  }

  const items = await Promise.all(
    templateRows.map((row) => toTemplateSummaryAsync(row, refCounts.get(row.id) ?? 0)),
  );
  return { items };
}

export async function importTemplate(
  deps: AppDeps,
  body: ImportTemplateRequest,
): Promise<TemplateDetailDto> {
  const store = resolveStore(deps);
  let rawObj: unknown;
  try {
    if (body.format === 'json') {
      rawObj = JSON.parse(body.content);
    } else if (body.format === 'yaml') {
      rawObj = YAML.parse(body.content);
    } else {
      const trimmed = body.content.trimStart();
      rawObj = trimmed.startsWith('{') ? JSON.parse(body.content) : YAML.parse(body.content);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to parse template content';
    throw new ApiError(400, msg, 'TEMPLATE_PARSE_ERROR');
  }

  const v3 = StrategyExportV3Schema.safeParse(rawObj);
  const ir = v3.success
    ? {
        ...v3.data.strategy.ir,
        meta: {
          ...v3.data.strategy.ir.meta,
          name: v3.data.strategy.name,
          description: v3.data.strategy.description,
        },
      }
    : TemplateIRv1Schema.parse(rawObj);
  const nextName = body.nameOverride ?? ir.meta.name;
  const sanitizedIr: TemplateIRv1 = {
    ...ir,
    meta: {
      ...ir.meta,
      name: nextName,
      presetOrigin: 'custom',
    },
  };

  const validation = validateTemplateIR(sanitizedIr);
  if (!validation.valid) {
    throw new ApiError(400, 'Imported template failed validation', 'TEMPLATE_INVALID', {
      diagnostics: validation.diagnostics,
    });
  }

  const now = Date.now();
  const id = generateUuid();
  await store.templates.insertTemplate({
    id,
    name: nextName,
    description: sanitizedIr.meta.description,
    isBuiltin: 0,
    presetKey: null,
    schemaVersion: 1,
    irJson: JSON.stringify(sanitizedIr),
    revision: 1,
    createdAt: now,
    updatedAt: now,
  });

  await writeAuditLog(deps.dbRuntime, {
    category: 'template',
    action: 'import',
    targetId: id,
    level: 'info',
    detail: { name: nextName },
    createdAt: now,
  });

  const created = await store.templates.getTemplateById(id);
  if (!created) throw new ApiError(500, 'Failed to read imported template');
  return toTemplateDetailAsync(created, 0);
}

export async function createTemplate(
  deps: AppDeps,
  body: CreateTemplateRequest,
): Promise<TemplateDetailDto> {
  const store = resolveStore(deps);
  const validation = validateTemplateIR(body.ir);
  if (!validation.valid) {
    throw new ApiError(400, 'Template validation failed', 'TEMPLATE_INVALID', {
      diagnostics: validation.diagnostics,
    });
  }

  const now = Date.now();
  const id = generateUuid();
  const sanitizedIr: TemplateIRv1 = {
    ...body.ir,
    meta: {
      ...body.ir.meta,
      name: body.name,
      description: body.description,
    },
  };

  await store.templates.insertTemplate({
    id,
    name: body.name,
    description: body.description,
    isBuiltin: 0,
    presetKey: null,
    schemaVersion: 1,
    irJson: JSON.stringify(sanitizedIr),
    revision: 1,
    createdAt: now,
    updatedAt: now,
  });

  await writeAuditLog(deps.dbRuntime, {
    category: 'template',
    action: 'create',
    targetId: id,
    level: 'info',
    detail: { name: body.name },
    createdAt: now,
  });

  const created = await store.templates.getTemplateById(id);
  if (!created) throw new ApiError(500, 'Failed to read created template');
  return toTemplateDetailAsync(created, 0);
}

export async function cloneTemplate(
  deps: AppDeps,
  id: string,
  nameOverride: string | undefined,
): Promise<TemplateDetailDto> {
  const store = resolveStore(deps);
  const source = await store.templates.getTemplateById(id);
  if (!source) {
    throw new ApiError(404, 'Template not found', 'NOT_FOUND');
  }

  const sourceIr = parseTemplateIr(resolveEffectiveTemplateIrJson(source));
  const clonedName = nameOverride ?? `${source.name} (副本)`;
  const clonedIr: TemplateIRv1 = {
    ...sourceIr,
    meta: {
      ...sourceIr.meta,
      name: clonedName,
      presetOrigin: sourceIr.meta.presetOrigin,
    },
  };

  const now = Date.now();
  const newId = generateUuid();
  await store.templates.insertTemplate({
    id: newId,
    name: clonedName,
    description: source.description,
    isBuiltin: 0,
    presetKey: null,
    schemaVersion: 1,
    irJson: JSON.stringify(clonedIr),
    revision: 1,
    createdAt: now,
    updatedAt: now,
  });

  await writeAuditLog(deps.dbRuntime, {
    category: 'template',
    action: 'clone',
    targetId: newId,
    level: 'info',
    detail: { fromTemplateId: id, name: clonedName },
    createdAt: now,
  });

  const created = await store.templates.getTemplateById(newId);
  if (!created) throw new ApiError(500, 'Failed to read cloned template');
  return toTemplateDetailAsync(created, 0);
}

export async function getTemplate(deps: AppDeps, id: string): Promise<TemplateDetailDto> {
  const store = resolveStore(deps);
  const row = await store.templates.getTemplateById(id);
  if (!row) {
    throw new ApiError(404, 'Template not found', 'NOT_FOUND');
  }

  const refProfiles = await store.profiles.listProfileIdsByTemplate(id);
  return toTemplateDetailAsync(row, refProfiles.length);
}

export async function updateTemplate(
  deps: AppDeps,
  id: string,
  rawBody: unknown,
): Promise<TemplateDetailDto> {
  const store = resolveStore(deps);
  const existing = await store.templates.getTemplateById(id);
  if (!existing) {
    throw new ApiError(404, 'Template not found', 'NOT_FOUND');
  }

  const body = UpdateTemplateRequestSchema.parse(rawBody);
  if (body.revision !== existing.revision) {
    throw new ApiError(
      409,
      'Template revision conflict; reload the latest version.',
      'REVISION_CONFLICT',
      {
        currentRevision: existing.revision,
      },
    );
  }

  const nextName = existing.isBuiltin === 1 ? existing.name : (body.name ?? existing.name);
  const nextDesc =
    existing.isBuiltin === 1 ? existing.description : (body.description ?? existing.description);
  const nextIr: TemplateIRv1 = {
    ...body.ir,
    meta: {
      ...body.ir.meta,
      name: nextName,
      description: nextDesc,
    },
  };

  const validation = validateTemplateIR(nextIr);
  if (!validation.valid) {
    throw new ApiError(400, 'Template validation failed', 'TEMPLATE_INVALID', {
      diagnostics: validation.diagnostics,
    });
  }

  const now = Date.now();
  if (existing.isBuiltin === 1) {
    const overrideBaseHash = await computeTemplateIrHash(existing.irJson);
    await store.templates.saveBuiltinTemplateOverride(id, {
      overrideIrJson: JSON.stringify(nextIr),
      overrideBaseHash,
      revision: existing.revision,
      now,
    });
    await writeAuditLog(deps.dbRuntime, {
      category: 'template',
      action: 'override_builtin',
      targetId: id,
      level: 'info',
      detail: { revision: existing.revision + 1 },
      createdAt: now,
    });
  } else {
    await store.templates.updateTemplate(id, {
      name: nextName,
      description: nextDesc,
      irJson: JSON.stringify(nextIr),
      revision: existing.revision + 1,
      updatedAt: now,
    });
    await writeAuditLog(deps.dbRuntime, {
      category: 'template',
      action: 'update',
      targetId: id,
      level: 'info',
      detail: { revision: existing.revision + 1 },
      createdAt: now,
    });
  }

  const updated = await store.templates.getTemplateById(id);
  if (!updated) throw new ApiError(404, 'Template not found', 'NOT_FOUND');

  const refProfiles = await store.profiles.listProfileIdsByTemplate(id);
  return toTemplateDetailAsync(updated, refProfiles.length);
}

/** POST /api/templates/:id/reset — restore a built-in template override back to official defaults. */
export async function resetBuiltinTemplate(
  deps: AppDeps,
  id: string,
): Promise<TemplateDetailDto> {
  const store = resolveStore(deps);
  const existing = await store.templates.getTemplateById(id);
  if (!existing) {
    throw new ApiError(404, 'Template not found', 'NOT_FOUND');
  }
  if (existing.isBuiltin !== 1) {
    throw new ApiError(400, 'Only built-in templates can be reset to defaults.', 'NOT_BUILTIN');
  }

  const now = Date.now();
  await store.templates.resetBuiltinTemplateOverride(id, {
    revision: existing.revision,
    now,
  });
  await writeAuditLog(deps.dbRuntime, {
    category: 'template',
    action: 'reset_builtin',
    targetId: id,
    level: 'info',
    detail: { revision: existing.revision + 1 },
    createdAt: now,
  });

  const updated = await store.templates.getTemplateById(id);
  if (!updated) throw new ApiError(404, 'Template not found', 'NOT_FOUND');

  const refProfiles = await store.profiles.listProfileIdsByTemplate(id);
  return toTemplateDetailAsync(updated, refProfiles.length);
}

export async function deleteTemplate(deps: AppDeps, id: string): Promise<{ ok: true }> {
  const store = resolveStore(deps);
  const existing = await store.templates.getTemplateById(id);
  if (!existing) {
    throw new ApiError(404, 'Template not found', 'NOT_FOUND');
  }
  if (existing.isBuiltin === 1) {
    throw new ApiError(403, 'Built-in preset templates cannot be deleted.', 'BUILTIN_READONLY');
  }

  const referencing = await store.profiles.listProfilesReferencingTemplate(id);
  if (referencing.length > 0) {
    throw new ApiError(
      409,
      `Template is referenced by ${referencing.length} profile(s). Reassign or delete those profiles first.`,
      'TEMPLATE_IN_USE',
      { referencingProfiles: referencing },
    );
  }

  await store.templates.deleteTemplate(id);
  await writeAuditLog(deps.dbRuntime, {
    category: 'template',
    action: 'delete',
    targetId: id,
    level: 'info',
    detail: { name: existing.name },
  });

  return { ok: true };
}
