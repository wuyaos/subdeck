import {
  BUILTIN_TEMPLATES,
  OPENCLASH_APP_PROXY_TEMPLATE_IR,
  OPENCLASH_MULTIPORT_TEMPLATE_IR,
  OPENCLASH_ROUTER_MULTIPORT_TEMPLATE_IR,
} from '@subdeck/shared/presets';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { seedBuiltinTemplates } from '../src';
import { createLocalDbRuntime } from '../src/adapter-local';
import { profiles, sourceSnapshots, sources, templates } from '../src/schema';

describe('@subdeck/db local node:sqlite runtime', () => {
  const runtimes: ReturnType<typeof createLocalDbRuntime>[] = [];

  afterEach(() => {
    while (runtimes.length > 0) {
      runtimes.pop()?.close?.();
    }
  });

  it('seeds built-in templates idempotently and supports CRUD + runBatch rollback', async () => {
    const runtime = createLocalDbRuntime({ dbPath: ':memory:' });
    runtimes.push(runtime);

    await seedBuiltinTemplates(runtime, 1_700_000_000_000);
    await seedBuiltinTemplates(runtime, 1_700_000_000_100);

    const rows = await runtime.db.select().from(templates);
    expect(rows).toHaveLength(BUILTIN_TEMPLATES.length);

    const one = await runtime.db
      .select()
      .from(templates)
      .where(eq(templates.presetKey, 'openclash-general'))
      .get();
    expect(one?.isBuiltin).toBe(1);
    expect(one?.id).toBe('builtin-openclash-general');

    const missing = await runtime.db
      .select()
      .from(templates)
      .where(eq(templates.presetKey, 'does-not-exist'))
      .get();
    expect(missing).toBeUndefined();

    // Atomic batch insert
    await runtime.runBatch([
      runtime.db.insert(sources).values({
        id: 'src_1',
        name: 'Test Airport',
        kind: 'subscription',
        createdAt: 1000,
        updatedAt: 1000,
      }),
      runtime.db.insert(sourceSnapshots).values({
        id: 'snap_1',
        sourceId: 'src_1',
        isCurrent: 1,
        rawFormat: 'uri-list',
        payloadEnc: 'v1:abc:def',
        contentHash: 'hash1',
        nodeCount: 2,
        fetchedAt: 1000,
      }),
    ]);

    const snaps = await runtime.db.select().from(sourceSnapshots);
    expect(snaps).toHaveLength(1);

    // Foreign-key violation in runBatch rolls back the entire batch
    await expect(
      runtime.runBatch([
        runtime.db.insert(sources).values({
          id: 'src_2',
          name: 'Should Rollback',
          kind: 'subscription',
          createdAt: 2000,
          updatedAt: 2000,
        }),
        runtime.db.insert(profiles).values({
          id: 'prof_bad',
          name: 'Bad Profile',
          templateId: 'missing-template',
          tokenHash: 'th1',
          tokenEnc: 'te1',
          tokenPrefix: 'abc',
          createdAt: 2000,
          updatedAt: 2000,
        }),
      ]),
    ).rejects.toThrow();

    const allSources = await runtime.db.select().from(sources);
    expect(allSources).toHaveLength(1);
    expect(allSources[0]?.id).toBe('src_1');
  });

  it('migrates retired built-in OpenClash presets with zero downtime and preserves user overrides', async () => {
    const runtime = createLocalDbRuntime({ dbPath: ':memory:' });
    runtimes.push(runtime);

    // Seed legacy retired built-in rows + profiles bound to them
    await runtime.runBatch([
      runtime.db.insert(templates).values({
        id: 'builtin-openclash-multiport',
        name: 'OpenClash 通用三端口版',
        description: 'legacy multiport',
        isBuiltin: 1,
        presetKey: 'openclash-multiport',
        schemaVersion: 1,
        irJson: JSON.stringify(OPENCLASH_MULTIPORT_TEMPLATE_IR),
        revision: 1,
        createdAt: 1000,
        updatedAt: 1000,
      }),
      runtime.db.insert(templates).values({
        id: 'builtin-openclash-router-multiport',
        name: 'OpenClash 路由器三端口版',
        description: 'legacy router multiport',
        isBuiltin: 1,
        presetKey: 'openclash-router-multiport',
        schemaVersion: 1,
        irJson: JSON.stringify(OPENCLASH_ROUTER_MULTIPORT_TEMPLATE_IR),
        revision: 1,
        createdAt: 1000,
        updatedAt: 1000,
      }),
      runtime.db.insert(templates).values({
        id: 'builtin-openclash-app-proxy',
        name: 'OpenClash 应用分流版',
        description: 'legacy app proxy with override',
        isBuiltin: 1,
        presetKey: 'openclash-app-proxy',
        schemaVersion: 1,
        irJson: JSON.stringify(OPENCLASH_APP_PROXY_TEMPLATE_IR),
        overrideIrJson: JSON.stringify({
          ...OPENCLASH_APP_PROXY_TEMPLATE_IR,
          meta: { ...OPENCLASH_APP_PROXY_TEMPLATE_IR.meta, name: '我的应用分流定制' },
        }),
        revision: 2,
        createdAt: 1000,
        updatedAt: 1000,
      }),
      runtime.db.insert(profiles).values({
        id: 'prof_main_3port',
        name: 'main-3port',
        templateId: 'builtin-openclash-multiport',
        queryOverridesJson: JSON.stringify({ target: 'mihomo' }),
        tokenHash: 'th_m3p',
        tokenEnc: 'te_m3p',
        tokenPrefix: 'm3p',
        createdAt: 1000,
        updatedAt: 1000,
      }),
      runtime.db.insert(profiles).values({
        id: 'prof_router_3port',
        name: 'router-3port',
        templateId: 'builtin-openclash-router-multiport',
        queryOverridesJson: '{}',
        tokenHash: 'th_r3p',
        tokenEnc: 'te_r3p',
        tokenPrefix: 'r3p',
        createdAt: 1000,
        updatedAt: 1000,
      }),
      runtime.db.insert(profiles).values({
        id: 'prof_app_custom',
        name: 'app-custom',
        templateId: 'builtin-openclash-app-proxy',
        queryOverridesJson: '{}',
        tokenHash: 'th_app',
        tokenEnc: 'te_app',
        tokenPrefix: 'app',
        createdAt: 1000,
        updatedAt: 1000,
      }),
    ]);

    await seedBuiltinTemplates(runtime, 2000);
    // Run a second time to verify idempotency
    await seedBuiltinTemplates(runtime, 3000);

    const allTemplates = await runtime.db.select().from(templates);
    const builtins = allTemplates.filter((t) => t.isBuiltin === 1);
    const customs = allTemplates.filter((t) => t.isBuiltin === 0);
    expect(builtins).toHaveLength(BUILTIN_TEMPLATES.length);
    expect(customs).toHaveLength(1);
    expect(customs[0]?.id).toBe('custom-builtin-openclash-app-proxy');
    expect(customs[0]?.name).toContain('已迁移副本');

    const pMain = await runtime.db
      .select()
      .from(profiles)
      .where(eq(profiles.id, 'prof_main_3port'))
      .get();
    expect(pMain?.templateId).toBe('builtin-openclash-general');
    expect(JSON.parse(pMain?.queryOverridesJson ?? '{}')).toEqual({
      target: 'mihomo',
      multiPortPack: 'ai-scraper-dual',
    });

    const pRouter = await runtime.db
      .select()
      .from(profiles)
      .where(eq(profiles.id, 'prof_router_3port'))
      .get();
    expect(pRouter?.templateId).toBe('builtin-openclash-router');
    expect(JSON.parse(pRouter?.queryOverridesJson ?? '{}')).toEqual({
      multiPortPack: 'ai-scraper-dual',
    });

    const pApp = await runtime.db
      .select()
      .from(profiles)
      .where(eq(profiles.id, 'prof_app_custom'))
      .get();
    expect(pApp?.templateId).toBe('custom-builtin-openclash-app-proxy');

    // Re-introducing a retired built-in with overrideIrJson when custom-<id> already exists must pick a unique -2 ID instead of losing edits
    await runtime.runBatch([
      runtime.db.insert(templates).values({
        id: 'builtin-openclash-app-proxy',
        name: 'OpenClash 应用分流版',
        description: 're-imported with override',
        isBuiltin: 1,
        presetKey: 'openclash-app-proxy',
        schemaVersion: 1,
        irJson: JSON.stringify(OPENCLASH_APP_PROXY_TEMPLATE_IR),
        overrideIrJson: JSON.stringify({
          ...OPENCLASH_APP_PROXY_TEMPLATE_IR,
          meta: { ...OPENCLASH_APP_PROXY_TEMPLATE_IR.meta, name: '第二次恢复定制' },
        }),
        revision: 3,
        createdAt: 4000,
        updatedAt: 4000,
      }),
    ]);
    await seedBuiltinTemplates(runtime, 5000);
    const secondCustom = await runtime.db
      .select()
      .from(templates)
      .where(eq(templates.id, 'custom-builtin-openclash-app-proxy-2'))
      .get();
    expect(secondCustom).toBeDefined();
    expect(secondCustom?.irJson).toContain('第二次恢复定制');
  });
});
