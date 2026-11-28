import type { DrizzleD1Database } from 'drizzle-orm/d1';
import { drizzle } from 'drizzle-orm/d1';
import { schema, type SubDeckSchema } from './schema';
import type { AppBatchItem, AppDatabase, DbRuntime } from './types';

export type D1Binding = Parameters<typeof drizzle>[0];

export function createD1DbRuntime(d1: D1Binding): DbRuntime {
  const d1Db: DrizzleD1Database<SubDeckSchema> = drizzle(d1, { schema });

  return {
    kind: 'd1',
    db: d1Db as unknown as AppDatabase,
    async runBatch(statements: readonly AppBatchItem[]): Promise<void> {
      if (statements.length === 0) return;
      await d1Db.batch(statements as [AppBatchItem, ...AppBatchItem[]]);
    },
  };
}
