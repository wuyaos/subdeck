import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createLocalDbRuntime } from '../src/adapter-local';

/**
 * D1 侧迁移靠 `wrangler d1 migrations apply` 按文件名顺序带外执行，仓库里没有 D1 夹具；
 * 这里用真实迁移文件在空库上顺序执行，锁定两件事：
 * 1. 整条链必须能一路执行到底（已发布的迁移文件不可再改，新结构只能靠新增迁移追加，
 *    否则全新 D1 库会在后面的 ALTER 上撞 duplicate column）；
 * 2. 链的终点 schema 必须与本地 runtime 的建表结果一致（两个部署形态不能漂移）。
 */
const MIGRATIONS_DIR = fileURLToPath(new URL('../drizzle', import.meta.url));

type ColumnRow = {
  table: string;
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
};

function listMigrations(): string[] {
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort();
  expect(files.length).toBeGreaterThan(0);
  return files;
}

function applyMigration(db: DatabaseSync, file: string): void {
  db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
}

/** 表 → 列定义（类型名大小写无关）与索引名，作为结构指纹。 */
function schemaFingerprint(db: DatabaseSync): { columns: ColumnRow[]; indexes: string[] } {
  const tables = db
    .prepare(
      "SELECT name AS name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all()
    .map((row) => String(row.name));
  const columns: ColumnRow[] = [];
  for (const table of tables) {
    for (const row of db
      .prepare(
        `SELECT name AS name, type AS type, [notnull] AS "notnull", dflt_value AS dflt_value FROM pragma_table_info('${table}')`,
      )
      .all()) {
      columns.push({
        table,
        name: String(row.name),
        type: String(row.type).toLowerCase(),
        notnull: Number(row.notnull),
        dflt_value: (row.dflt_value as string | null) ?? null,
      });
    }
  }
  const indexes = db
    .prepare("SELECT name AS name FROM sqlite_master WHERE type = 'index' ORDER BY name")
    .all()
    .map((row) => String(row.name));
  columns.sort((a, b) => (a.table + a.name).localeCompare(b.table + b.name));
  return { columns, indexes };
}

describe('D1 migration chain — drizzle/*.sql', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
    tempDirs.length = 0;
  });

  it('applies in order on an empty database and converges with the local runtime schema', () => {
    const d1 = new DatabaseSync(':memory:');
    try {
      // 任一迁移失败（例如 duplicate column）会在这里直接抛错。
      for (const file of listMigrations()) applyMigration(d1, file);

      const dir = mkdtempSync(join(tmpdir(), 'subdeck-chain-'));
      tempDirs.push(dir);
      const dbPath = join(dir, 'subdeck.db');
      const runtime = createLocalDbRuntime({ dbPath, autoMigrate: true });
      runtime.close?.();
      const local = new DatabaseSync(dbPath);
      try {
        expect(schemaFingerprint(d1)).toEqual(schemaFingerprint(local));
      } finally {
        local.close();
      }
    } finally {
      d1.close();
    }
  });

  it('brings a database that already applied the earlier migrations up to date with the last one', () => {
    const files = listMigrations();
    const last = files.at(-1);
    if (!last) throw new Error('no migrations found');

    const d1 = new DatabaseSync(':memory:');
    try {
      // 0000 自带 templates 父表；node:sqlite 默认启用外键，先建父行再建旧 profiles 行。
      for (const file of files.slice(0, -1)) applyMigration(d1, file);
      d1.prepare(
        `INSERT INTO templates (id, name, ir_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      ).run('tpl-legacy', '旧模板', '{}', 1, 1);
      d1.prepare(
        `INSERT INTO profiles (id, name, template_id, token_hash, token_enc, token_prefix, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run('p-legacy', '旧配置', 'tpl-legacy', 'hash-legacy', 'enc-legacy', 'sd_legacy', 1, 1);

      applyMigration(d1, last);

      expect(
        d1
          .prepare('SELECT default_platform, pool_id FROM profiles WHERE id = ?')
          .get('p-legacy'),
      ).toEqual({ default_platform: 'auto', pool_id: null });

      expect(
        d1
          .prepare('SELECT override_ir_json, override_base_hash FROM templates WHERE id = ?')
          .get('tpl-legacy'),
      ).toEqual({ override_ir_json: null, override_base_hash: null });

      d1.prepare(
        `INSERT INTO node_pools (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`,
      ).run('pool-1', '全部可用池', 1, 1);
      d1.prepare(
        `INSERT INTO mcp_snapshots (id, tool_name, summary, payload_json, created_at) VALUES (?, ?, ?, ?, ?)`,
      ).run('snap-1', 'subdeck_update_cleaning', 'test', '{}', 1);
      expect(d1.prepare('SELECT id, name FROM node_pools WHERE id = ?').get('pool-1')).toEqual({
        id: 'pool-1',
        name: '全部可用池',
      });
      expect(
        d1.prepare('SELECT id, tool_name FROM mcp_snapshots WHERE id = ?').get('snap-1'),
      ).toEqual({ id: 'snap-1', tool_name: 'subdeck_update_cleaning' });
    } finally {
      d1.close();
    }
  });
});
