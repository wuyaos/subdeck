import { BUILTIN_TEMPLATES } from '@subdeck/shared/presets';
import { eq } from 'drizzle-orm';
import { templates } from './schema';
import type { DbRuntime } from './types';

/**
 * Idempotently seeds all built-in template presets into the database.
 * Existing built-in rows are updated if their IR or metadata changed so upgrades stay in sync.
 */
export async function seedBuiltinTemplates(runtime: DbRuntime, now = Date.now()): Promise<void> {
  const existingRows = await runtime.db
    .select({
      id: templates.id,
      presetKey: templates.presetKey,
      irJson: templates.irJson,
      name: templates.name,
      description: templates.description,
    })
    .from(templates)
    .where(eq(templates.isBuiltin, 1));

  const byId = new Map(existingRows.map((row) => [row.id, row]));
  const statements = [];

  for (const entry of BUILTIN_TEMPLATES) {
    const irJson = JSON.stringify(entry.ir);
    const existing = byId.get(entry.id);
    if (!existing) {
      statements.push(
        runtime.db
          .insert(templates)
          .values({
            id: entry.id,
            name: entry.ir.meta.name,
            description: entry.ir.meta.description,
            isBuiltin: 1,
            presetKey: entry.presetKey,
            schemaVersion: 1,
            irJson,
            revision: 1,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing(),
      );
    } else if (
      existing.irJson !== irJson ||
      existing.name !== entry.ir.meta.name ||
      existing.description !== entry.ir.meta.description ||
      existing.presetKey !== entry.presetKey
    ) {
      statements.push(
        runtime.db
          .update(templates)
          .set({
            name: entry.ir.meta.name,
            description: entry.ir.meta.description,
            presetKey: entry.presetKey,
            irJson,
            updatedAt: now,
          })
          .where(eq(templates.id, entry.id)),
      );
    }
  }

  if (statements.length > 0) {
    await runtime.runBatch(statements);
  }
}
