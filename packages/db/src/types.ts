import type { BatchItem } from 'drizzle-orm/batch';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import type { SubDeckSchema } from './schema';

export type AppDatabase = BaseSQLiteDatabase<'async', unknown, SubDeckSchema>;

export type AppBatchItem = BatchItem<'sqlite'>;

export interface DbRuntime {
  readonly kind: 'local' | 'd1';
  readonly db: AppDatabase;
  runBatch(statements: readonly AppBatchItem[]): Promise<void>;
  close?(): void;
}
