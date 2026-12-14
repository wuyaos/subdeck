import type { BatchItem } from 'drizzle-orm/batch';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import type { SubDeckSchema } from './schema';

export type AppDatabase = BaseSQLiteDatabase<'async', unknown, SubDeckSchema>;

export type AppBatchItem = BatchItem<'sqlite'>;

/**
 * A pending write statement produced by repository write helpers.
 *
 * Drizzle query builders are both a `Promise` (executes standalone when awaited) and a
 * `BatchItem` (accepted by `DbRuntime.runBatch()`), so every repository write can be used
 * either way without a duplicated `*Statement` / `write*` variant:
 *
 *   `await updateSource(runtime, id, set);`                                      // standalone
 *   `await runtime.runBatch([deleteSource(runtime, id), createAuditLogStatement(…)]);` // atomic
 */
export type DbStatement = AppBatchItem & PromiseLike<unknown>;

export interface DbRuntime {
  readonly kind: 'local' | 'd1';
  readonly db: AppDatabase;
  runBatch(statements: readonly AppBatchItem[]): Promise<void>;
  close?(): void;
}
