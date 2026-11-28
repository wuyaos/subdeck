import { BUILTIN_TEMPLATES } from '@subdeck/shared/presets';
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
});
