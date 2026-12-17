import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { createLocalDbRuntime } from '../src/adapter-local';
import { nodePools, profiles, templates } from '../src/schema';

/**
 * `templates` / `profiles` 建表语句逐字取自 v2.0 基线（ed7ccd9 的 migrations.ts），`profiles` 尚无
 * `default_platform` 列。用来构造“存量用户的老库文件”，覆盖 `applyLocalColumnMigrations`
 * 真正补列的那条分支（:memory: 测试都走新 DDL，只会命中 duplicate column 的 catch 分支）。
 * `node:sqlite` 默认启用外键，所以旧库必须带有被引用的 `templates` 父表与父行。
 */
const LEGACY_V2_DDL = `
CREATE TABLE IF NOT EXISTS \`templates\` (
  \`id\` text PRIMARY KEY NOT NULL,
  \`name\` text NOT NULL,
  \`description\` text DEFAULT '' NOT NULL,
  \`is_builtin\` integer DEFAULT 0 NOT NULL,
  \`preset_key\` text,
  \`schema_version\` integer DEFAULT 1 NOT NULL,
  \`ir_json\` text NOT NULL,
  \`revision\` integer DEFAULT 1 NOT NULL,
  \`created_at\` integer NOT NULL,
  \`updated_at\` integer NOT NULL
);
CREATE TABLE IF NOT EXISTS \`profiles\` (
  \`id\` text PRIMARY KEY NOT NULL,
  \`name\` text NOT NULL,
  \`description\` text DEFAULT '' NOT NULL,
  \`template_id\` text NOT NULL,
  \`source_ids_json\` text DEFAULT '[]' NOT NULL,
  \`include_all_manual_nodes\` integer DEFAULT 1 NOT NULL,
  \`manual_node_ids_json\` text DEFAULT '[]' NOT NULL,
  \`token_hash\` text NOT NULL,
  \`token_enc\` text NOT NULL,
  \`token_prefix\` text NOT NULL,
  \`default_target\` text DEFAULT 'auto' NOT NULL,
  \`query_overrides_json\` text DEFAULT '{}' NOT NULL,
  \`enabled\` integer DEFAULT 1 NOT NULL,
  \`auto_sync_on_fetch\` integer DEFAULT 0 NOT NULL,
  \`access_count\` integer DEFAULT 0 NOT NULL,
  \`last_access_at\` integer,
  \`last_access_ua\` text,
  \`created_at\` integer NOT NULL,
  \`updated_at\` integer NOT NULL,
  FOREIGN KEY (\`template_id\`) REFERENCES \`templates\`(\`id\`) ON UPDATE no action ON DELETE restrict
);
`;

function tableInfo(dbPath: string, table: string): Array<Record<string, unknown>> {
  const db = new DatabaseSync(dbPath);
  try {
    const rows = db
      .prepare(
        `SELECT name, type, [notnull] AS "notnull", dflt_value FROM pragma_table_info('${table}')`,
      )
      .all() as Array<Record<string, unknown>>;
    // node:sqlite 返回无原型对象，深比较（比较构造器）前规整为普通对象。
    return rows.map((row) => ({ ...row }));
  } finally {
    db.close();
  }
}

describe('local column migration — pre-existing v2.0 database file', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
    tempDirs.length = 0;
  });

  function seedLegacyDatabase(): string {
    const dir = mkdtempSync(join(tmpdir(), 'subdeck-legacy-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'subdeck.db');

    const legacy = new DatabaseSync(dbPath);
    legacy.exec(LEGACY_V2_DDL);
    legacy
      .prepare(
        `INSERT INTO templates (id, name, ir_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      )
      .run('tpl-legacy', '旧模板', '{}', 1, 1);
    legacy
      .prepare(
        `INSERT INTO profiles (id, name, template_id, token_hash, token_enc, token_prefix, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('p-legacy', '旧配置', 'tpl-legacy', 'hash-legacy', 'enc-legacy', 'sd_legacy', 1, 1);
    legacy.close();

    // 前置条件：老库确实没有新列，否则这个用例测不到补列分支。
    expect(tableInfo(dbPath, 'profiles').map((c) => c.name)).not.toContain('default_platform');
    return dbPath;
  }

  it('adds default_platform (NOT NULL DEFAULT auto) to an existing database, keeps legacy rows, and is idempotent', async () => {
    const dbPath = seedLegacyDatabase();

    const runtime = createLocalDbRuntime({ dbPath, autoMigrate: true });
    try {
      const legacyRows = await runtime.db
        .select({ id: profiles.id, platform: profiles.defaultPlatform })
        .from(profiles);
      expect(legacyRows).toEqual([{ id: 'p-legacy', platform: 'auto' }]);

      await runtime.db
        .update(profiles)
        .set({ defaultPlatform: 'router' })
        .where(eq(profiles.id, 'p-legacy'));
    } finally {
      runtime.close?.();
    }

    // 类型名按 ALTER 语句原样记录（大小写不保证），只断言语义：TEXT / NOT NULL / DEFAULT 'auto'。
    const column = tableInfo(dbPath, 'profiles').find((c) => c.name === 'default_platform');
    expect(column).toMatchObject({ notnull: 1, dflt_value: "'auto'" });
    expect(String(column?.type).toLowerCase()).toBe('text');
    const persisted = new DatabaseSync(dbPath);
    try {
      expect(
        persisted.prepare('SELECT default_platform FROM profiles WHERE id = ?').get('p-legacy'),
      ).toEqual({ default_platform: 'router' });
    } finally {
      persisted.close();
    }

    // V3 增量列与新表同样已幂等补齐。
    expect(tableInfo(dbPath, 'templates').map((c) => c.name)).toEqual(
      expect.arrayContaining(['override_ir_json', 'override_base_hash']),
    );
    expect(tableInfo(dbPath, 'profiles').map((c) => c.name)).toContain('pool_id');

    const v3Check = createLocalDbRuntime({ dbPath, autoMigrate: true });
    try {
      const tplRows = await v3Check.db
        .select({
          id: templates.id,
          overrideIrJson: templates.overrideIrJson,
          overrideBaseHash: templates.overrideBaseHash,
        })
        .from(templates);
      expect(tplRows).toEqual([
        { id: 'tpl-legacy', overrideIrJson: null, overrideBaseHash: null },
      ]);
      await v3Check.db.insert(nodePools).values({
        id: 'pool-migrated',
        name: '迁移后池',
        createdAt: 10,
        updatedAt: 10,
      });
      expect(await v3Check.db.select({ id: nodePools.id }).from(nodePools)).toEqual([
        { id: 'pool-migrated' },
      ]);
    } finally {
      v3Check.close?.();
    }

    // 幂等：同一库文件再次打开不得因 duplicate column 抛错，且已写入的值保留。
    const reopened = createLocalDbRuntime({ dbPath, autoMigrate: true });
    try {
      const rows = await reopened.db.select({ platform: profiles.defaultPlatform }).from(profiles);
      expect(rows).toEqual([{ platform: 'router' }]);
    } finally {
      reopened.close?.();
    }
  });
});
