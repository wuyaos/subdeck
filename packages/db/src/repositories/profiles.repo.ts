import { desc, eq } from 'drizzle-orm';
import { profiles } from '../schema';
import type { DbRuntime, DbStatement } from '../types';

export type ProfileRow = typeof profiles.$inferSelect;
export type ProfileInsert = typeof profiles.$inferInsert;
/** Column subset accepted by `updateProfile`; only the supplied keys are written. */
export type ProfileUpdate = Partial<ProfileInsert>;

/** Unordered full dump (backup export, reference cleanup on source/node delete). */
export function listAllProfiles(runtime: DbRuntime): Promise<ProfileRow[]> {
  return runtime.db.select().from(profiles);
}

/** Newest first (admin list). */
export function listProfilesByCreatedAtDesc(runtime: DbRuntime): Promise<ProfileRow[]> {
  return runtime.db.select().from(profiles).orderBy(desc(profiles.createdAt));
}

export function getProfileById(runtime: DbRuntime, id: string): Promise<ProfileRow | undefined> {
  return runtime.db.select().from(profiles).where(eq(profiles.id, id)).get();
}

/** Subscription delivery lookup; callers must still check `enabled === 1`. */
export function getProfileByTokenHash(
  runtime: DbRuntime,
  tokenHash: string,
): Promise<ProfileRow | undefined> {
  return runtime.db.select().from(profiles).where(eq(profiles.tokenHash, tokenHash)).get();
}

export function insertProfile(runtime: DbRuntime, values: ProfileInsert): DbStatement {
  return runtime.db.insert(profiles).values(values);
}

export function updateProfile(runtime: DbRuntime, id: string, set: ProfileUpdate): DbStatement {
  return runtime.db.update(profiles).set(set).where(eq(profiles.id, id));
}

export function deleteProfile(runtime: DbRuntime, id: string): DbStatement {
  return runtime.db.delete(profiles).where(eq(profiles.id, id));
}

export function deleteAllProfiles(runtime: DbRuntime): DbStatement {
  return runtime.db.delete(profiles);
}

/** `templateId` of every profile, for reference counts on the template list. */
export function listProfileTemplateIds(runtime: DbRuntime): Promise<Array<{ templateId: string }>> {
  return runtime.db.select({ templateId: profiles.templateId }).from(profiles);
}

/** Profiles bound to a template; non-empty blocks template deletion with a 409. */
export function listProfilesReferencingTemplate(
  runtime: DbRuntime,
  templateId: string,
): Promise<Array<{ id: string; name: string }>> {
  return runtime.db
    .select({ id: profiles.id, name: profiles.name })
    .from(profiles)
    .where(eq(profiles.templateId, templateId));
}

/** `id`-only projection of profiles bound to a template (reference counts on GET/PUT). */
export function listProfileIdsByTemplate(
  runtime: DbRuntime,
  templateId: string,
): Promise<Array<{ id: string }>> {
  return runtime.db
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.templateId, templateId));
}

/** Profiles bound to a virtual node pool. */
export function listProfilesReferencingPool(
  runtime: DbRuntime,
  poolId: string,
): Promise<Array<{ id: string; name: string }>> {
  return runtime.db
    .select({ id: profiles.id, name: profiles.name })
    .from(profiles)
    .where(eq(profiles.poolId, poolId));
}

/** Detach all profiles from a deleted virtual pool so they cleanly fall back to own source lists. */
export function clearProfilePoolId(
  runtime: DbRuntime,
  poolId: string,
  now = Date.now(),
): DbStatement {
  return runtime.db
    .update(profiles)
    .set({ poolId: null, updatedAt: now })
    .where(eq(profiles.poolId, poolId));
}
