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
  'id' | 'presetKey' | 'irJson' | 'name' | 'description'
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
    })
    .from(templates)
    .where(eq(templates.isBuiltin, 1));
}
