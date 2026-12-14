import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { manualNodes, sourceSnapshots, sources } from '../schema';
import type { DbRuntime, DbStatement } from '../types';

export type SourceRow = typeof sources.$inferSelect;
export type SourceInsert = typeof sources.$inferInsert;
/** Column subset accepted by `updateSource`; only the supplied keys are written. */
export type SourceUpdate = Partial<SourceInsert>;

export type SourceSnapshotRow = typeof sourceSnapshots.$inferSelect;
export type SourceSnapshotInsert = typeof sourceSnapshots.$inferInsert;

export type ManualNodeRow = typeof manualNodes.$inferSelect;
export type ManualNodeInsert = typeof manualNodes.$inferInsert;
export type ManualNodeUpdate = Partial<ManualNodeInsert>;

// ---------------------------------------------------------------------------
// sources
// ---------------------------------------------------------------------------

/** Unordered full dump (backup export). */
export function listAllSources(runtime: DbRuntime): Promise<SourceRow[]> {
  return runtime.db.select().from(sources);
}

/** Every source ordered by `sortOrder` then `createdAt` (admin list). */
export function listSources(runtime: DbRuntime): Promise<SourceRow[]> {
  return runtime.db.select().from(sources).orderBy(asc(sources.sortOrder), asc(sources.createdAt));
}

export function getSourceById(runtime: DbRuntime, id: string): Promise<SourceRow | undefined> {
  return runtime.db.select().from(sources).where(eq(sources.id, id)).get();
}

export function insertSource(runtime: DbRuntime, values: SourceInsert): DbStatement {
  return runtime.db.insert(sources).values(values);
}

export function updateSource(runtime: DbRuntime, id: string, set: SourceUpdate): DbStatement {
  return runtime.db.update(sources).set(set).where(eq(sources.id, id));
}

export function deleteSource(runtime: DbRuntime, id: string): DbStatement {
  return runtime.db.delete(sources).where(eq(sources.id, id));
}

export function deleteAllSources(runtime: DbRuntime): DbStatement {
  return runtime.db.delete(sources);
}

/** `id` of every enabled source, regardless of kind (probe targeting). */
export function listEnabledSourceIds(runtime: DbRuntime): Promise<Array<{ id: string }>> {
  return runtime.db.select({ id: sources.id }).from(sources).where(eq(sources.enabled, 1));
}

/** `id` of every enabled subscription source (scheduled sync). */
export function listEnabledSubscriptionSourceIds(
  runtime: DbRuntime,
): Promise<Array<{ id: string }>> {
  return runtime.db
    .select({ id: sources.id })
    .from(sources)
    .where(and(eq(sources.enabled, 1), eq(sources.kind, 'subscription')));
}

export async function getSourcesByIds(
  runtime: DbRuntime,
  ids: readonly string[],
): Promise<SourceRow[]> {
  if (ids.length === 0) return [];
  return runtime.db
    .select()
    .from(sources)
    .where(inArray(sources.id, [...ids]));
}

/** Enabled subset of `ids`, used by compile and subscription delivery. */
export async function getEnabledSourcesByIds(
  runtime: DbRuntime,
  ids: readonly string[],
): Promise<SourceRow[]> {
  if (ids.length === 0) return [];
  return runtime.db
    .select()
    .from(sources)
    .where(and(inArray(sources.id, [...ids]), eq(sources.enabled, 1)));
}

// ---------------------------------------------------------------------------
// source snapshots
// ---------------------------------------------------------------------------

/** Newest-first snapshot history of one source (source detail page). */
export function listRecentSourceSnapshots(
  runtime: DbRuntime,
  sourceId: string,
  limit: number,
): Promise<SourceSnapshotRow[]> {
  return runtime.db
    .select()
    .from(sourceSnapshots)
    .where(eq(sourceSnapshots.sourceId, sourceId))
    .orderBy(desc(sourceSnapshots.fetchedAt))
    .limit(limit);
}

/** Snapshot to serve: the current one, else the most recently fetched. */
export function getLatestSourceSnapshot(
  runtime: DbRuntime,
  sourceId: string,
): Promise<SourceSnapshotRow | undefined> {
  return runtime.db
    .select()
    .from(sourceSnapshots)
    .where(eq(sourceSnapshots.sourceId, sourceId))
    .orderBy(desc(sourceSnapshots.isCurrent), desc(sourceSnapshots.fetchedAt))
    .limit(1)
    .get();
}

export function getCurrentSourceSnapshot(
  runtime: DbRuntime,
  sourceId: string,
): Promise<SourceSnapshotRow | undefined> {
  return runtime.db
    .select()
    .from(sourceSnapshots)
    .where(and(eq(sourceSnapshots.sourceId, sourceId), eq(sourceSnapshots.isCurrent, 1)))
    .get();
}

export async function getCurrentSourceSnapshots(
  runtime: DbRuntime,
  sourceIds: readonly string[],
): Promise<SourceSnapshotRow[]> {
  if (sourceIds.length === 0) return [];
  return runtime.db
    .select()
    .from(sourceSnapshots)
    .where(
      and(inArray(sourceSnapshots.sourceId, [...sourceIds]), eq(sourceSnapshots.isCurrent, 1)),
    );
}

export function listAllSourceSnapshots(runtime: DbRuntime): Promise<SourceSnapshotRow[]> {
  return runtime.db.select().from(sourceSnapshots);
}

export function insertSourceSnapshot(
  runtime: DbRuntime,
  values: SourceSnapshotInsert,
): DbStatement {
  return runtime.db.insert(sourceSnapshots).values(values);
}

/**
 * Demotes the source's current snapshot. Pair with `insertSourceSnapshot({ isCurrent: 1 })`
 * inside one `runBatch` so the swap stays atomic.
 */
export function clearCurrentSourceSnapshot(runtime: DbRuntime, sourceId: string): DbStatement {
  return runtime.db
    .update(sourceSnapshots)
    .set({ isCurrent: 0 })
    .where(and(eq(sourceSnapshots.sourceId, sourceId), eq(sourceSnapshots.isCurrent, 1)));
}

export function deleteAllSourceSnapshots(runtime: DbRuntime): DbStatement {
  return runtime.db.delete(sourceSnapshots);
}

// ---------------------------------------------------------------------------
// manual nodes
// ---------------------------------------------------------------------------

/** Unordered full dump (backup export). */
export function listAllManualNodes(runtime: DbRuntime): Promise<ManualNodeRow[]> {
  return runtime.db.select().from(manualNodes);
}

/** Every manual node ordered by `sortOrder` then `createdAt` (admin list). */
export function listManualNodes(runtime: DbRuntime): Promise<ManualNodeRow[]> {
  return runtime.db
    .select()
    .from(manualNodes)
    .orderBy(asc(manualNodes.sortOrder), asc(manualNodes.createdAt));
}

export function getManualNodeById(
  runtime: DbRuntime,
  id: string,
): Promise<ManualNodeRow | undefined> {
  return runtime.db.select().from(manualNodes).where(eq(manualNodes.id, id)).get();
}

export function insertManualNode(runtime: DbRuntime, values: ManualNodeInsert): DbStatement {
  return runtime.db.insert(manualNodes).values(values);
}

export function updateManualNode(
  runtime: DbRuntime,
  id: string,
  set: ManualNodeUpdate,
): DbStatement {
  return runtime.db.update(manualNodes).set(set).where(eq(manualNodes.id, id));
}

export function deleteManualNode(runtime: DbRuntime, id: string): DbStatement {
  return runtime.db.delete(manualNodes).where(eq(manualNodes.id, id));
}

/** Enabled manual nodes in list order (compile: `includeAllManualNodes`). */
export function listEnabledManualNodes(runtime: DbRuntime): Promise<ManualNodeRow[]> {
  return runtime.db
    .select()
    .from(manualNodes)
    .where(eq(manualNodes.enabled, 1))
    .orderBy(asc(manualNodes.sortOrder), asc(manualNodes.createdAt));
}

/** Enabled subset of `ids` (compile: explicit `manualNodeIds`). */
export async function getEnabledManualNodesByIds(
  runtime: DbRuntime,
  ids: readonly string[],
): Promise<ManualNodeRow[]> {
  if (ids.length === 0) return [];
  return runtime.db
    .select()
    .from(manualNodes)
    .where(and(inArray(manualNodes.id, [...ids]), eq(manualNodes.enabled, 1)));
}

export function deleteAllManualNodes(runtime: DbRuntime): DbStatement {
  return runtime.db.delete(manualNodes);
}
