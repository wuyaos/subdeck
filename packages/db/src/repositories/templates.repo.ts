import { sha256Hex } from '@subdeck/shared/crypto';
import { asc, desc, eq } from 'drizzle-orm';
import { templates } from '../schema';
import type { DbRuntime, DbStatement } from '../types';

export type TemplateRow = typeof templates.$inferSelect;
export type TemplateInsert = typeof templates.$inferInsert;
/** Column subset accepted by `updateTemplate`; only the supplied keys are written. */
export type TemplateUpdate = Partial<TemplateInsert>;

/** Columns `seedBuiltinTemplates` compares to decide whether a preset drifted. */
export type BuiltinTemplateSeedRow = Pick<
  TemplateRow,
  'id' | 'presetKey' | 'irJson' | 'name' | 'description' | 'overrideIrJson'
>;

/** Unordered full dump (backup export). */
export function listAllTemplates(runtime: DbRuntime): Promise<TemplateRow[]> {
  return runtime.db.select().from(templates);
}

/** Built-in presets first, then oldest first (admin list and probe dialer lookup). */
export function listTemplatesBuiltinFirst(runtime: DbRuntime): Promise<TemplateRow[]> {
  return runtime.db
    .select()
    .from(templates)
    .orderBy(desc(templates.isBuiltin), asc(templates.createdAt));
}

/** `{ id, name }` pairs for decorating profiles with their template name. */
export function listTemplateIdNames(
  runtime: DbRuntime,
): Promise<Array<{ id: string; name: string }>> {
  return runtime.db.select({ id: templates.id, name: templates.name }).from(templates);
}

export function getTemplateById(runtime: DbRuntime, id: string): Promise<TemplateRow | undefined> {
  return runtime.db.select().from(templates).where(eq(templates.id, id)).get();
}

/** Existence + display name check used before binding a profile to a template. */
export function getTemplateIdNameById(
  runtime: DbRuntime,
  id: string,
): Promise<{ id: string; name: string } | undefined> {
  return runtime.db
    .select({ id: templates.id, name: templates.name })
    .from(templates)
    .where(eq(templates.id, id))
    .get();
}

export function insertTemplate(runtime: DbRuntime, values: TemplateInsert): DbStatement {
  return runtime.db.insert(templates).values(values);
}

/** Insert that silently keeps the existing row on any conflict (seed path). */
export function insertTemplateIfAbsent(runtime: DbRuntime, values: TemplateInsert): DbStatement {
  return runtime.db.insert(templates).values(values).onConflictDoNothing();
}

export function updateTemplate(runtime: DbRuntime, id: string, set: TemplateUpdate): DbStatement {
  return runtime.db.update(templates).set(set).where(eq(templates.id, id));
}

export function deleteTemplate(runtime: DbRuntime, id: string): DbStatement {
  return runtime.db.delete(templates).where(eq(templates.id, id));
}

/** Removes user templates only; built-in presets survive a backup restore. */
export function deleteNonBuiltinTemplates(runtime: DbRuntime): DbStatement {
  return runtime.db.delete(templates).where(eq(templates.isBuiltin, 0));
}

export function listBuiltinTemplates(runtime: DbRuntime): Promise<BuiltinTemplateSeedRow[]> {
  return runtime.db
    .select({
      id: templates.id,
      presetKey: templates.presetKey,
      irJson: templates.irJson,
      name: templates.name,
      description: templates.description,
      overrideIrJson: templates.overrideIrJson,
    })
    .from(templates)
    .where(eq(templates.isBuiltin, 1));
}

/** Compute SHA-256 hex digest of an IR JSON string for built-in baseline drift detection. */
export function computeTemplateIrHash(irJson: string): Promise<string> {
  return sha256Hex(irJson);
}

/** Return the active IR JSON for a template row (built-in override takes precedence when set). */
export function resolveEffectiveTemplateIrJson(
  row: Pick<TemplateRow, 'irJson' | 'overrideIrJson'>,
): string {
  return row.overrideIrJson ?? row.irJson;
}

/**
 * Returns true when a built-in preset has a user override whose recorded baseline hash no
 * longer matches the latest official `ir_json` written by `seedBuiltinTemplates`.
 */
export async function hasBuiltinUpstreamChanged(
  row: Pick<TemplateRow, 'isBuiltin' | 'irJson' | 'overrideIrJson' | 'overrideBaseHash'>,
): Promise<boolean> {
  if (row.isBuiltin !== 1 || row.overrideIrJson === null || row.overrideBaseHash === null) {
    return false;
  }
  const currentBaseHash = await computeTemplateIrHash(row.irJson);
  return currentBaseHash !== row.overrideBaseHash;
}

/**
 * Persist an in-place user override on a built-in template without mutating its official
 * `ir_json`. Increments `revision + 1` and updates `updated_at` so downstream ETags invalidate.
 */
export function saveBuiltinTemplateOverride(
  runtime: DbRuntime,
  id: string,
  input: {
    overrideIrJson: string;
    overrideBaseHash: string;
    revision: number;
    now?: number;
  },
): DbStatement {
  return runtime.db
    .update(templates)
    .set({
      overrideIrJson: input.overrideIrJson,
      overrideBaseHash: input.overrideBaseHash,
      revision: input.revision + 1,
      updatedAt: input.now ?? Date.now(),
    })
    .where(eq(templates.id, id));
}

/**
 * Clear a built-in template's user override back to the official default.
 * Increments `revision + 1` and updates `updated_at` so downstream ETags invalidate.
 */
export function resetBuiltinTemplateOverride(
  runtime: DbRuntime,
  id: string,
  input: {
    revision: number;
    now?: number;
  },
): DbStatement {
  return runtime.db
    .update(templates)
    .set({
      overrideIrJson: null,
      overrideBaseHash: null,
      revision: input.revision + 1,
      updatedAt: input.now ?? Date.now(),
    })
    .where(eq(templates.id, id));
}
