import { BUILTIN_TEMPLATES, RETIRED_BUILTIN_MIGRATIONS } from '@subdeck/shared/presets';
import { listAllProfiles, updateProfile } from './repositories/profiles.repo';
import {
  deleteTemplate,
  insertTemplateIfAbsent,
  listBuiltinTemplates,
  listTemplateIdNames,
  updateTemplate,
} from './repositories/templates.repo';
import type { DbRuntime, DbStatement } from './types';

function mergeMultiPortPackOverride(
  rawJson: string | null | undefined,
  pack: 'ai-scraper-dual',
): string {
  let parsed: Record<string, unknown> = {};
  if (rawJson) {
    try {
      const obj = JSON.parse(rawJson) as unknown;
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        parsed = { ...(obj as Record<string, unknown>) };
      }
    } catch {
      parsed = {};
    }
  }
  if (!parsed.multiPortPack) {
    parsed.multiPortPack = pack;
  }
  return JSON.stringify(parsed);
}

/**
 * Idempotently seeds all built-in template presets into the database.
 * - Existing built-in rows are updated if their IR or metadata changed so upgrades stay in sync.
 * - Retired derivative OpenClash presets (`app-proxy`, `multiport`, `router-multiport`) are
 *   migrated seamlessly onto their base template (+ orthogonal `multiPortPack` when applicable),
 *   so existing subscription links continue serving equivalent configs with zero downtime.
 */
export async function seedBuiltinTemplates(runtime: DbRuntime, now = Date.now()): Promise<void> {
  const existingRows = await listBuiltinTemplates(runtime);

  const byId = new Map(existingRows.map((row) => [row.id, row]));
  const upsertStatements: DbStatement[] = [];

  for (const entry of BUILTIN_TEMPLATES) {
    const irJson = JSON.stringify(entry.ir);
    const existing = byId.get(entry.id);
    if (!existing) {
      upsertStatements.push(
        insertTemplateIfAbsent(runtime, {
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
        }),
      );
    } else if (
      existing.irJson !== irJson ||
      existing.name !== entry.ir.meta.name ||
      existing.description !== entry.ir.meta.description ||
      existing.presetKey !== entry.presetKey
    ) {
      upsertStatements.push(
        updateTemplate(runtime, entry.id, {
          name: entry.ir.meta.name,
          description: entry.ir.meta.description,
          presetKey: entry.presetKey,
          irJson,
          updatedAt: now,
        }),
      );
    }
  }

  if (upsertStatements.length > 0) {
    await runtime.runBatch(upsertStatements);
  }

  // Zero-downtime migration for retired built-in presets
  const retiredPresent = existingRows.filter((row) => row.id in RETIRED_BUILTIN_MIGRATIONS);
  if (retiredPresent.length === 0) return;

  const [allProfiles, existingTemplates] = await Promise.all([
    listAllProfiles(runtime),
    listTemplateIdNames(runtime),
  ]);
  const usedTemplateIds = new Set(existingTemplates.map((t) => t.id));
  const migrationStatements: DbStatement[] = [];

  for (const retiredRow of retiredPresent) {
    const rule = RETIRED_BUILTIN_MIGRATIONS[retiredRow.id];
    if (!rule) continue;

    // If the user had saved an in-place override on the retired built-in, preserve it as a
    // standalone custom template so zero user edits are lost.
    if (retiredRow.overrideIrJson) {
      let preservedId = `custom-${retiredRow.id}`;
      let suffix = 2;
      while (usedTemplateIds.has(preservedId)) {
        preservedId = `custom-${retiredRow.id}-${suffix++}`;
      }
      usedTemplateIds.add(preservedId);
      migrationStatements.push(
        insertTemplateIfAbsent(runtime, {
          id: preservedId,
          name: `${retiredRow.name} (已迁移副本)`,
          description: retiredRow.description,
          isBuiltin: 0,
          presetKey: null,
          schemaVersion: 1,
          irJson: retiredRow.overrideIrJson,
          revision: 1,
          createdAt: now,
          updatedAt: now,
        }),
      );
      for (const prof of allProfiles) {
        if (prof.templateId === retiredRow.id) {
          migrationStatements.push(
            updateProfile(runtime, prof.id, {
              templateId: preservedId,
              updatedAt: now,
            }),
          );
        }
      }
      migrationStatements.push(deleteTemplate(runtime, retiredRow.id));
      continue;
    }

    // Untouched retired built-in: rebind profiles to base template (+ orthogonal multiPortPack)
    for (const prof of allProfiles) {
      if (prof.templateId === retiredRow.id) {
        migrationStatements.push(
          updateProfile(runtime, prof.id, {
            templateId: rule.targetTemplateId,
            ...(rule.multiPortPack
              ? {
                  queryOverridesJson: mergeMultiPortPackOverride(
                    prof.queryOverridesJson,
                    rule.multiPortPack,
                  ),
                }
              : {}),
            updatedAt: now,
          }),
        );
      }
    }
    migrationStatements.push(deleteTemplate(runtime, retiredRow.id));
  }

  if (migrationStatements.length > 0) {
    await runtime.runBatch(migrationStatements);
  }
}
