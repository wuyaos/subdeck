import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/sqlite-proxy';
import { INITIAL_SCHEMA_SQL } from './migrations';
import { schema } from './schema';
import type { AppBatchItem, AppDatabase, DbRuntime } from './types';

export interface LocalDbOptions {
  /** SQLite file path or `:memory:`. */
  dbPath: string;
  /** Run initial DDL automatically on open (default: true). */
  autoMigrate?: boolean;
}

function toSqlParams(params: readonly unknown[]): SQLInputValue[] {
  return params.map((value) => {
    if (value === undefined || value === null) return null;
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'bigint' ||
      value instanceof Uint8Array
    ) {
      return value;
    }
    return String(value);
  });
}

function normalizeRowValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'bigint' ||
    value instanceof Uint8Array
  ) {
    return value;
  }
  return value;
}

function normalizeRow(row: unknown[]): unknown[] {
  return row.map(normalizeRowValue);
}

/**
 * Idempotent column migrations for pre-existing local databases. `INITIAL_SCHEMA_SQL` is
 * all `CREATE TABLE IF NOT EXISTS`, so columns added in later releases never appear on old
 * files — add them here with `ALTER TABLE`, swallowing only the "duplicate column" error.
 */
function execIdempotentAlter(sqlite: DatabaseSync, sqlText: string): void {
  try {
    sqlite.exec(sqlText);
  } catch (err) {
    if (!(err instanceof Error && /duplicate column name/i.test(err.message))) throw err;
  }
}

function applyLocalColumnMigrations(sqlite: DatabaseSync): void {
  execIdempotentAlter(
    sqlite,
    "ALTER TABLE `profiles` ADD COLUMN `default_platform` text DEFAULT 'auto' NOT NULL;",
  );
  execIdempotentAlter(sqlite, 'ALTER TABLE `templates` ADD COLUMN `override_ir_json` text;');
  execIdempotentAlter(sqlite, 'ALTER TABLE `templates` ADD COLUMN `override_base_hash` text;');
  execIdempotentAlter(sqlite, 'ALTER TABLE `profiles` ADD COLUMN `pool_id` text;');
  // Created after `pool_id` is guaranteed to exist on pre-existing local databases.
  sqlite.exec('CREATE INDEX IF NOT EXISTS `idx_profiles_pool` ON `profiles` (`pool_id`);');
  execIdempotentAlter(
    sqlite,
    'ALTER TABLE `node_health` ADD COLUMN `consecutive_failures` integer DEFAULT 0 NOT NULL;',
  );
  execIdempotentAlter(sqlite, 'ALTER TABLE `node_health` ADD COLUMN `circuit_open_since` integer;');
  execIdempotentAlter(sqlite, 'ALTER TABLE `node_health` ADD COLUMN `ewma_latency_ms` integer;');
  execIdempotentAlter(sqlite, 'ALTER TABLE `node_health` ADD COLUMN `last_latency_at` integer;');
  execIdempotentAlter(
    sqlite,
    "ALTER TABLE `sources` ADD COLUMN `chain_role` text DEFAULT 'normal' NOT NULL;",
  );
  execIdempotentAlter(
    sqlite,
    "ALTER TABLE `node_pools` ADD COLUMN `chain_role` text DEFAULT 'normal' NOT NULL;",
  );
  execIdempotentAlter(
    sqlite,
    'ALTER TABLE `node_pools` ADD COLUMN `auto_chain_match` integer DEFAULT 0 NOT NULL;',
  );
}

/**
 * Creates a local SQLite runtime backed by Node's built-in `node:sqlite` (`DatabaseSync`)
 * and `drizzle-orm/sqlite-proxy`. Zero native C++ addons required.
 */
export function createLocalDbRuntime(options: LocalDbOptions): DbRuntime {
  if (options.dbPath !== ':memory:') {
    mkdirSync(dirname(options.dbPath), { recursive: true });
  }

  const sqlite = new DatabaseSync(options.dbPath);

  if (options.dbPath !== ':memory:') {
    sqlite.exec('PRAGMA journal_mode = WAL;');
    sqlite.exec('PRAGMA synchronous = NORMAL;');
  }
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec('PRAGMA busy_timeout = 5000;');

  if (options.autoMigrate !== false) {
    sqlite.exec(INITIAL_SCHEMA_SQL);
  }

  applyLocalColumnMigrations(sqlite);

  const db = drizzle(
    async (sql, params, method) => {
      const bound = toSqlParams(params);
      const stmt = sqlite.prepare(sql);

      if (method === 'run') {
        stmt.run(...bound);
        return { rows: [] };
      }

      stmt.setReturnArrays(true);

      if (method === 'get') {
        const row = stmt.get(...bound) as unknown as unknown[] | undefined;
        return { rows: row ? normalizeRow(row) : (undefined as unknown as unknown[]) };
      }

      const rows = stmt.all(...bound) as unknown as unknown[][];
      return { rows: rows.map(normalizeRow) };
    },
    { schema },
  );

  return {
    kind: 'local',
    db: db as unknown as AppDatabase,
    async runBatch(statements: readonly AppBatchItem[]): Promise<void> {
      if (statements.length === 0) return;
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        for (const item of statements) {
          const query = (
            item as unknown as { toSQL(): { sql: string; params: unknown[] } }
          ).toSQL();
          const stmt = sqlite.prepare(query.sql);
          stmt.run(...toSqlParams(query.params));
        }
        sqlite.exec('COMMIT');
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
    close() {
      sqlite.close();
    },
  };
}
