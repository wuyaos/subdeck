import type { NodeHealthDto } from '@subdeck/shared/models';
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearCurrentSourceSnapshot,
  countAuditLogs,
  createAuditLogStatement,
  createSubDeckStore,
  type DbRuntime,
  deleteAllManualNodes,
  deleteAllProfiles,
  deleteAllSourceSnapshots,
  deleteAllSources,
  deleteAllSystemSettings,
  deleteManualNode,
  deleteNonBuiltinTemplates,
  deleteProfile,
  deleteSource,
  deleteTemplate,
  getCurrentSourceSnapshot,
  getCurrentSourceSnapshots,
  getEnabledManualNodesByIds,
  getEnabledSourcesByIds,
  getIpCacheEntry,
  getLatestSourceSnapshot,
  getManualNodeById,
  getProfileById,
  getProfileByTokenHash,
  getSessionUserById,
  getSourceById,
  getSourcesByIds,
  getSystemSetting,
  getTemplateById,
  getTemplateIdNameById,
  getUserById,
  getUserByUsername,
  hasAnyUser,
  type IpCacheUpsertInput,
  insertManualNode,
  insertProfile,
  insertSource,
  insertSourceSnapshot,
  insertSystemSetting,
  insertTemplate,
  insertTemplateIfAbsent,
  insertUser,
  listAllManualNodes,
  listAllProfiles,
  listAllSourceSnapshots,
  listAllSources,
  listAllSystemSettings,
  listAllTemplates,
  listAuditLogs,
  listBuiltinTemplates,
  listEnabledManualNodes,
  listEnabledSourceIds,
  listEnabledSubscriptionSourceIds,
  listManualNodes,
  listNodeHealth,
  listProfileIdsByTemplate,
  listProfilesByCreatedAtDesc,
  listProfilesReferencingTemplate,
  listProfileTemplateIds,
  listRecentSourceSnapshots,
  listSources,
  listTemplateIdNames,
  listTemplatesBuiltinFirst,
  loadNodeHealthMap,
  type ManualNodeInsert,
  type ProfileInsert,
  pruneExpiredAuditLogs,
  pruneExpiredIpCache,
  pruneStaleNodeHealth,
  rowToNodeHealthDto,
  type SourceInsert,
  type SourceSnapshotInsert,
  SubDeckStore,
  shouldSkipDirtyHealthWrite,
  type TemplateInsert,
  updateManualNode,
  updateProfile,
  updateSource,
  updateSystemSetting,
  updateTemplate,
  updateUser,
  upsertIpCache,
  upsertNodeHealth,
  upsertNodeHealthBatch,
  writeAuditLog,
} from '../src';
import { createLocalDbRuntime } from '../src/adapter-local';
import { ipCache, nodeHealth } from '../src/schema';

const source = (id: string, over: Partial<SourceInsert> = {}): SourceInsert => ({
  id,
  name: id,
  kind: 'subscription',
  createdAt: 1,
  updatedAt: 1,
  ...over,
});

const snap = (
  id: string,
  sourceId: string,
  over: Partial<SourceSnapshotInsert> = {},
): SourceSnapshotInsert => ({
  id,
  sourceId,
  rawFormat: 'uri-list',
  payloadEnc: 'v1:a:b',
  contentHash: `h-${id}`,
  nodeCount: 1,
  fetchedAt: 1,
  ...over,
});

const node = (id: string, over: Partial<ManualNodeInsert> = {}): ManualNodeInsert => ({
  id,
  name: id,
  protocol: 'ss',
  server: 'example.com',
  port: 443,
  nodeConfigEnc: 'enc',
  createdAt: 1,
  updatedAt: 1,
  ...over,
});

const tpl = (id: string, over: Partial<TemplateInsert> = {}): TemplateInsert => ({
  id,
  name: id,
  irJson: '{"meta":{}}',
  createdAt: 1,
  updatedAt: 1,
  ...over,
});

const profile = (
  id: string,
  templateId: string,
  over: Partial<ProfileInsert> = {},
): ProfileInsert => ({
  id,
  name: `profile-${id}`,
  templateId,
  tokenHash: `hash-${id}`,
  tokenEnc: `enc-${id}`,
  tokenPrefix: id.slice(0, 8),
  createdAt: 1,
  updatedAt: 1,
  ...over,
});

const health = (dedupKey: string, over: Partial<NodeHealthDto> = {}): NodeHealthDto => ({
  dedupKey,
  alive: true,
  latencyMs: 10,
  uptimeScore: 100,
  exitIp: '1.1.1.1',
  exitRegion: 'JP',
  cfStatus: 'ok_same',
  cfRegion: 'NRT',
  cnRedirect: false,
  ispType: 'residential',
  isNativeIp: true,
  fraudScore: 0,
  speedKbps: 5000,
  checks: { openai: { ok: true, badge: 'ok' } },
  checkedAt: 100,
  ...over,
});

describe('@subdeck/db repositories', () => {
  const runtimes: DbRuntime[] = [];
  const open = (): DbRuntime => {
    const runtime = createLocalDbRuntime({ dbPath: ':memory:' });
    runtimes.push(runtime);
    return runtime;
  };

  afterEach(() => {
    while (runtimes.length > 0) {
      runtimes.pop()?.close?.();
    }
  });

  describe('DbStatement', () => {
    it('executes when awaited standalone', async () => {
      const rt = open();
      await insertSource(rt, source('s1'));
      expect((await getSourceById(rt, 's1'))?.name).toBe('s1');
    });

    it('joins runBatch atomically: a failed statement rolls back the audited write and its audit row', async () => {
      const rt = open();
      await insertTemplate(rt, tpl('t1'));

      await expect(
        rt.runBatch([
          insertSource(rt, source('s2')),
          insertProfile(rt, profile('p1', 'missing-template')),
          createAuditLogStatement(rt, { category: 'source', action: 'create', createdAt: 1 }),
        ]),
      ).rejects.toThrow();

      expect(await getSourceById(rt, 's2')).toBeUndefined();
      expect(await countAuditLogs(rt)).toBe(0);

      await writeAuditLog(rt, { category: 'system', action: 'old', createdAt: 100 });
      await writeAuditLog(rt, { category: 'system', action: 'new', createdAt: 500 });
      expect(await pruneExpiredAuditLogs(rt, 200)).toBe(1);
      expect(await countAuditLogs(rt)).toBe(1);
    });
  });

  describe('sources.repo — sources', () => {
    it('lists by sortOrder then createdAt and splits enabled ids by kind', async () => {
      const rt = open();
      await Promise.all([
        insertSource(rt, source('b', { sortOrder: 1, createdAt: 1 })),
        insertSource(rt, source('a', { sortOrder: 0, createdAt: 5 })),
        insertSource(rt, source('c', { sortOrder: 1, createdAt: 0 })),
        insertSource(rt, source('d', { enabled: 0, kind: 'manual_collection', createdAt: 2 })),
        insertSource(rt, source('e', { kind: 'manual_collection', createdAt: 3 })),
      ]);

      expect((await listSources(rt)).map((r) => r.id)).toEqual(['d', 'e', 'a', 'c', 'b']);
      expect((await listEnabledSourceIds(rt)).map((r) => r.id).sort()).toEqual([
        'a',
        'b',
        'c',
        'e',
      ]);
      expect((await listEnabledSubscriptionSourceIds(rt)).map((r) => r.id).sort()).toEqual([
        'a',
        'b',
        'c',
      ]);
    });

    it('getSourcesByIds / getEnabledSourcesByIds short-circuit on empty and drop disabled rows', async () => {
      const rt = open();
      await insertSource(rt, source('on'));
      await insertSource(rt, source('off', { enabled: 0 }));

      expect(await getSourcesByIds(rt, [])).toEqual([]);
      expect((await getSourcesByIds(rt, ['on', 'off', 'zz'])).map((r) => r.id).sort()).toEqual([
        'off',
        'on',
      ]);
      expect(await getEnabledSourcesByIds(rt, [])).toEqual([]);
      expect((await getEnabledSourcesByIds(rt, ['on', 'off'])).map((r) => r.id)).toEqual(['on']);
    });

    it('updateSource writes only the supplied keys', async () => {
      const rt = open();
      await insertSource(rt, source('s1', { name: 'orig' }));
      await updateSource(rt, 's1', { name: 'renamed', updatedAt: 99 });

      const row = await getSourceById(rt, 's1');
      expect(row).toMatchObject({ name: 'renamed', updatedAt: 99, kind: 'subscription' });
      expect(row?.lastStatus).toBe('never');
    });

    it('deleteSource cascades snapshots through the foreign key', async () => {
      const rt = open();
      await insertSource(rt, source('s1'));
      await insertSourceSnapshot(rt, snap('n1', 's1'));
      await deleteSource(rt, 's1');

      expect(await getSourceById(rt, 's1')).toBeUndefined();
      expect(await listAllSourceSnapshots(rt)).toEqual([]);
    });

    it('listAllSources dumps unordered; deleteAllSources clears the table', async () => {
      const rt = open();
      await insertSource(rt, source('s1'));
      await insertSource(rt, source('s2'));

      expect((await listAllSources(rt)).map((r) => r.id).sort()).toEqual(['s1', 's2']);
      await deleteAllSources(rt);
      expect(await listAllSources(rt)).toEqual([]);
    });
  });

  describe('sources.repo — snapshots', () => {
    it('swaps the current snapshot atomically and resolves latest / current / recent', async () => {
      const rt = open();
      await insertSource(rt, source('s1'));
      await insertSourceSnapshot(rt, snap('n1', 's1', { fetchedAt: 10 }));
      expect((await getCurrentSourceSnapshot(rt, 's1'))?.id).toBe('n1');

      await rt.runBatch([
        clearCurrentSourceSnapshot(rt, 's1'),
        insertSourceSnapshot(rt, snap('n2', 's1', { fetchedAt: 20 })),
      ]);
      expect((await getCurrentSourceSnapshot(rt, 's1'))?.id).toBe('n2');

      await insertSourceSnapshot(rt, snap('n3', 's1', { fetchedAt: 5, isCurrent: 0 }));
      expect((await getLatestSourceSnapshot(rt, 's1'))?.id).toBe('n2');
      expect((await listRecentSourceSnapshots(rt, 's1', 2)).map((r) => r.id)).toEqual(['n2', 'n1']);
      expect((await getCurrentSourceSnapshots(rt, ['s1', 'other'])).map((r) => r.id)).toEqual([
        'n2',
      ]);
      expect(await getCurrentSourceSnapshots(rt, [])).toEqual([]);
      expect(await listAllSourceSnapshots(rt)).toHaveLength(3);

      await clearCurrentSourceSnapshot(rt, 's1');
      expect(await getCurrentSourceSnapshot(rt, 's1')).toBeUndefined();
      expect((await getLatestSourceSnapshot(rt, 's1'))?.id).toBe('n2');

      await deleteAllSourceSnapshots(rt);
      expect(await listAllSourceSnapshots(rt)).toEqual([]);
    });
  });

  describe('sources.repo — manual nodes', () => {
    it('lists in order, filters enabled, and supports partial update / delete', async () => {
      const rt = open();
      await Promise.all([
        insertManualNode(rt, node('m_b', { sortOrder: 1 })),
        insertManualNode(rt, node('m_a', { sortOrder: 0, createdAt: 2, protocol: 'trojan' })),
        insertManualNode(rt, node('m_c', { sortOrder: 0, enabled: 0 })),
      ]);

      expect((await listManualNodes(rt)).map((r) => r.id)).toEqual(['m_c', 'm_a', 'm_b']);
      expect((await listEnabledManualNodes(rt)).map((r) => r.id)).toEqual(['m_a', 'm_b']);
      expect((await getEnabledManualNodesByIds(rt, ['m_a', 'm_c', 'zz'])).map((r) => r.id)).toEqual(
        ['m_a'],
      );
      expect(await getEnabledManualNodesByIds(rt, [])).toEqual([]);

      await updateManualNode(rt, 'm_a', { name: 'renamed', updatedAt: 9 });
      expect(await getManualNodeById(rt, 'm_a')).toMatchObject({
        name: 'renamed',
        updatedAt: 9,
        protocol: 'trojan',
      });

      await deleteManualNode(rt, 'm_a');
      expect(await getManualNodeById(rt, 'm_a')).toBeUndefined();

      await deleteAllManualNodes(rt);
      expect(await listManualNodes(rt)).toEqual([]);
    });

    it('listAllManualNodes dumps unordered regardless of sortOrder', async () => {
      const rt = open();
      await insertManualNode(rt, node('m_b', { sortOrder: 1 }));
      await insertManualNode(rt, node('m_a', { sortOrder: 0 }));

      expect((await listAllManualNodes(rt)).map((r) => r.id).sort()).toEqual(['m_a', 'm_b']);
    });
  });

  describe('templates.repo', () => {
    it('orders built-ins first and preserves them across deleteNonBuiltinTemplates', async () => {
      const rt = open();
      await Promise.all([
        insertTemplate(rt, tpl('user1', { createdAt: 1 })),
        insertTemplate(rt, tpl('user2', { createdAt: 0 })),
        insertTemplate(rt, tpl('builtin', { isBuiltin: 1, createdAt: 9 })),
      ]);

      expect((await listTemplatesBuiltinFirst(rt)).map((r) => r.id)).toEqual([
        'builtin',
        'user2',
        'user1',
      ]);

      await deleteNonBuiltinTemplates(rt);
      expect((await listAllTemplates(rt)).map((r) => r.id)).toEqual(['builtin']);
    });

    it('insertTemplateIfAbsent keeps the existing row; updateTemplate touches only given keys', async () => {
      const rt = open();
      await insertTemplate(rt, tpl('t1', { name: 'a' }));
      await insertTemplateIfAbsent(rt, tpl('t1', { name: 'b' }));
      expect((await getTemplateById(rt, 't1'))?.name).toBe('a');

      await updateTemplate(rt, 't1', { revision: 2 });
      expect(await getTemplateById(rt, 't1')).toMatchObject({
        name: 'a',
        revision: 2,
        irJson: '{"meta":{}}',
      });

      await deleteTemplate(rt, 't1');
      expect(await getTemplateById(rt, 't1')).toBeUndefined();
    });

    it('exposes id/name lookups and the exact seed projection', async () => {
      const rt = open();
      await insertTemplate(
        rt,
        tpl('t1', { name: 'One', isBuiltin: 1, presetKey: 'k', description: 'd' }),
      );
      await insertTemplate(rt, tpl('t2', { name: 'Two' }));

      expect(await listTemplateIdNames(rt)).toEqual([
        { id: 't1', name: 'One' },
        { id: 't2', name: 'Two' },
      ]);
      expect(await getTemplateIdNameById(rt, 't2')).toEqual({ id: 't2', name: 'Two' });
      expect(await getTemplateIdNameById(rt, 'zz')).toBeUndefined();

      const builtins = await listBuiltinTemplates(rt);
      expect(builtins).toHaveLength(1);
      expect(Object.keys(builtins[0] ?? {}).sort()).toEqual([
        'description',
        'id',
        'irJson',
        'name',
        'overrideIrJson',
        'presetKey',
      ]);
      expect(builtins[0]).toMatchObject({
        id: 't1',
        presetKey: 'k',
        name: 'One',
        description: 'd',
      });
    });
  });

  describe('profiles.repo', () => {
    it('looks up by token hash and enumerates template references', async () => {
      const rt = open();
      await insertTemplate(rt, tpl('t1'));
      await insertTemplate(rt, tpl('t2'));
      await Promise.all([
        insertProfile(rt, profile('p1', 't1', { createdAt: 1 })),
        insertProfile(rt, profile('p2', 't1', { createdAt: 2 })),
        insertProfile(rt, profile('p3', 't2', { createdAt: 3 })),
      ]);

      expect((await getProfileByTokenHash(rt, 'hash-p1'))?.id).toBe('p1');
      expect(await getProfileByTokenHash(rt, 'nope')).toBeUndefined();
      expect((await listProfilesByCreatedAtDesc(rt)).map((r) => r.id)).toEqual(['p3', 'p2', 'p1']);
      expect((await listProfileTemplateIds(rt)).map((r) => r.templateId).sort()).toEqual([
        't1',
        't1',
        't2',
      ]);
      expect((await listProfilesReferencingTemplate(rt, 't1')).map((r) => r.id).sort()).toEqual([
        'p1',
        'p2',
      ]);
      expect((await listProfilesReferencingTemplate(rt, 't1'))[0]).toMatchObject({
        id: 'p1',
        name: 'profile-p1',
      });
      expect(await listProfilesReferencingTemplate(rt, 'zz')).toEqual([]);
      expect((await listProfileIdsByTemplate(rt, 't1')).map((r) => r.id).sort()).toEqual([
        'p1',
        'p2',
      ]);
      expect(await listProfileIdsByTemplate(rt, 'zz')).toEqual([]);
    });

    it('persists defaultPlatform: auto fallback, explicit write, and update that keeps unspecified value', async () => {
      const rt = open();
      await insertTemplate(rt, tpl('t1'));

      // 缺省行为：未传时落到列默认 'auto'
      await insertProfile(rt, profile('pd1', 't1'));
      expect((await getProfileById(rt, 'pd1'))?.defaultPlatform).toBe('auto');

      // 显式写入持久化
      await insertProfile(rt, profile('pd2', 't1', { defaultPlatform: 'router' }));
      expect((await getProfileById(rt, 'pd2'))?.defaultPlatform).toBe('router');

      // update 未传该字段时保持原值
      await updateProfile(rt, 'pd2', { name: 'renamed' });
      const renamed = await getProfileById(rt, 'pd2');
      expect(renamed?.name).toBe('renamed');
      expect(renamed?.defaultPlatform).toBe('router');

      // update 显式改值生效
      await updateProfile(rt, 'pd2', { defaultPlatform: 'all' });
      expect((await getProfileById(rt, 'pd2'))?.defaultPlatform).toBe('all');

      // 行↔DTO 映射一致性
      const all = await listAllProfiles(rt);
      expect(all.map((r) => r.defaultPlatform)).toEqual(['auto', 'all']);
    });

    it('updateProfile rewrites reference json without touching other columns (delete-cleanup pattern)', async () => {
      const rt = open();
      await insertTemplate(rt, tpl('t1'));
      await insertProfile(
        rt,
        profile('p1', 't1', { sourceIdsJson: '["s1","s2"]', manualNodeIdsJson: '["m1"]' }),
      );

      await updateProfile(rt, 'p1', { sourceIdsJson: '["s2"]', updatedAt: 7 });
      expect(await getProfileById(rt, 'p1')).toMatchObject({
        sourceIdsJson: '["s2"]',
        manualNodeIdsJson: '["m1"]',
        tokenHash: 'hash-p1',
        updatedAt: 7,
      });

      await deleteProfile(rt, 'p1');
      expect(await getProfileById(rt, 'p1')).toBeUndefined();

      await insertProfile(rt, profile('p2', 't1'));
      await deleteAllProfiles(rt);
      expect(await listAllProfiles(rt)).toEqual([]);
    });
  });

  describe('health.repo — node health', () => {
    it('upserts and preserves known facts through null lookups (COALESCE), while probe-state columns always follow', async () => {
      const rt = open();
      await upsertNodeHealth(rt, health('k1'));
      await upsertNodeHealth(
        rt,
        health('k1', {
          alive: false,
          latencyMs: null,
          uptimeScore: 60,
          exitIp: null,
          exitRegion: null,
          cfStatus: null,
          cfRegion: null,
          ispType: null,
          isNativeIp: null,
          fraudScore: null,
          speedKbps: null,
          cnRedirect: true,
          checks: {},
          checkedAt: 200,
        }),
        { circuitBreakerThreshold: 1 },
      );

      expect((await loadNodeHealthMap(rt)).get('k1')).toMatchObject({
        alive: false,
        latencyMs: null,
        // Phase 2 起冲突时为原地 EMA：首插 100（活），第二次（死）→ round(100*0.8+0) = 80；DTO 的 60 不生效。
        uptimeScore: 80,
        exitIp: '1.1.1.1',
        exitRegion: 'JP',
        cfStatus: 'ok_same',
        cfRegion: 'NRT',
        ispType: 'residential',
        isNativeIp: true,
        fraudScore: 0,
        speedKbps: 5000,
        cnRedirect: true,
        checkedAt: 200,
      });
      expect((await loadNodeHealthMap(rt)).get('k1')?.checks).toEqual({});

      await upsertNodeHealth(rt, health('k1', { exitIp: '2.2.2.2', isNativeIp: false }));
      expect((await loadNodeHealthMap(rt)).get('k1')).toMatchObject({
        exitIp: '2.2.2.2',
        isNativeIp: false,
      });

      // When exit IP rotates to a new IP and purity lookup returns null, old IP's residential/native facts MUST NOT stick
      await upsertNodeHealth(
        rt,
        health('k1', {
          exitIp: '3.3.3.3',
          ispType: null,
          isNativeIp: null,
          fraudScore: null,
          checkedAt: 300,
        }),
      );
      expect((await loadNodeHealthMap(rt)).get('k1')).toMatchObject({
        exitIp: '3.3.3.3',
        ispType: null,
        isNativeIp: null,
        fraudScore: null,
      });
      expect(await listNodeHealth(rt)).toHaveLength(1);

      // Chunked orphan pruning handles >100 active keys safely without hitting D1 bind-var limits
      await upsertNodeHealth(rt, health('orphan-old', { checkedAt: 50 }));
      await upsertNodeHealth(rt, health('orphan-recent', { checkedAt: 500 }));
      const activeKeys = ['k1', ...Array.from({ length: 130 }, (_, i) => `active-${i}`)];
      const pruned = await pruneStaleNodeHealth(rt, activeKeys, 200);
      expect(pruned).toBe(1);
      const remaining = await loadNodeHealthMap(rt);
      expect(remaining.has('orphan-old')).toBe(false);
      expect(remaining.has('orphan-recent')).toBe(true);
      expect(remaining.has('k1')).toBe(true);
    });

    it('rowToNodeHealthDto falls back to {} on malformed checksJson and coerces flags', async () => {
      const rt = open();
      await rt.db
        .insert(nodeHealth)
        .values({ dedupKey: 'bad', alive: 0, cnRedirect: 1, checksJson: '{oops', checkedAt: 1 });
      const row = (await listNodeHealth(rt))[0];
      expect(row).toBeDefined();
      expect(rowToNodeHealthDto(row ?? ({} as never))).toMatchObject({
        dedupKey: 'bad',
        alive: false,
        cnRedirect: true,
        checks: {},
        cfStatus: null,
        ispType: null,
        isNativeIp: null,
      });
    });

    it('upsertNodeHealthBatch applies the dirty-write guard', async () => {
      const rt = open();
      expect(await upsertNodeHealthBatch(rt, [])).toEqual({ written: 0, skippedDirtyWrite: false });

      const dead = Array.from({ length: 12 }, (_, i) => health(`d${i}`, { alive: i === 0 }));
      expect(shouldSkipDirtyHealthWrite(dead)).toBe(true);
      expect(await upsertNodeHealthBatch(rt, dead)).toEqual({
        written: 0,
        skippedDirtyWrite: true,
      });
      expect(await listNodeHealth(rt)).toHaveLength(0);

      expect(await upsertNodeHealthBatch(rt, dead, { allowDirtyWrite: true })).toEqual({
        written: 12,
        skippedDirtyWrite: false,
      });
      expect(await listNodeHealth(rt)).toHaveLength(12);

      const small = [health('s0', { alive: false }), health('s1', { alive: false })];
      expect(await upsertNodeHealthBatch(rt, small)).toEqual({
        written: 2,
        skippedDirtyWrite: false,
      });
      expect(await listNodeHealth(rt)).toHaveLength(14);
    });
  });

  describe('health.repo — ip cache', () => {
    it('reads, inserts with asn/org null, and never degrades a richer record on conflict', async () => {
      const rt = open();
      expect(await getIpCacheEntry(rt, '9.9.9.9')).toBeUndefined();

      await upsertIpCache(rt, {
        ip: '8.8.8.8',
        country: 'US',
        ispType: 'hosting',
        isNative: false,
        fraudScore: 10,
        provider: 'a',
        expiresAt: 100,
      });
      expect(await getIpCacheEntry(rt, '8.8.8.8')).toMatchObject({
        asn: null,
        org: null,
        country: 'US',
        isNative: 0,
        provider: 'a',
        expiresAt: 100,
      });

      await upsertIpCache(rt, {
        ip: '8.8.8.8',
        country: 'CA',
        ispType: null,
        isNative: null,
        fraudScore: null,
        provider: 'b',
        expiresAt: 200,
      });
      expect(await getIpCacheEntry(rt, '8.8.8.8')).toMatchObject({
        country: 'CA',
        ispType: null,
        isNative: null,
        fraudScore: null,
        provider: 'b',
        expiresAt: 200,
      });

      await rt.db.insert(ipCache).values({ ip: '1.0.0.1', asn: 'AS1', org: 'Acme', expiresAt: 1 });
      await upsertIpCache(rt, {
        ip: '1.0.0.1',
        country: 'AU',
        ispType: 'mobile',
        isNative: true,
        fraudScore: 1,
        provider: 'c',
        expiresAt: 2,
      });
      expect(await getIpCacheEntry(rt, '1.0.0.1')).toMatchObject({
        asn: 'AS1',
        org: 'Acme',
        country: 'AU',
        isNative: 1,
        provider: 'c',
      });
    });

    it('pruneExpiredIpCache deletes only rows with expires_at <= now and returns the deleted count', async () => {
      const rt = open();
      const entry = (ip: string, expiresAt: number): IpCacheUpsertInput => ({
        ip,
        country: 'US',
        ispType: 'hosting',
        isNative: false,
        fraudScore: 10,
        provider: 'a',
        expiresAt,
      });
      await upsertIpCache(rt, entry('expired-eq', 200));
      await upsertIpCache(rt, entry('expired-lt', 100));
      await upsertIpCache(rt, entry('alive-1', 201));
      await upsertIpCache(rt, entry('alive-2', 999));

      // 边界：expires_at == now 视为过期
      expect(await pruneExpiredIpCache(rt, 200)).toBe(2);
      expect(await getIpCacheEntry(rt, 'expired-eq')).toBeUndefined();
      expect(await getIpCacheEntry(rt, 'expired-lt')).toBeUndefined();
      expect(await getIpCacheEntry(rt, 'alive-1')).toMatchObject({ ip: 'alive-1', expiresAt: 201 });
      expect(await getIpCacheEntry(rt, 'alive-2')).toMatchObject({ ip: 'alive-2', expiresAt: 999 });

      // 无过期记录时返回 0
      expect(await pruneExpiredIpCache(rt, 200)).toBe(0);
      expect(await getIpCacheEntry(rt, 'alive-1')).toBeDefined();
    });
  });

  describe('settings.repo', () => {
    it('inserts, reads, updates and clears by key', async () => {
      const rt = open();
      expect(await getSystemSetting(rt, 'system')).toBeUndefined();

      await insertSystemSetting(rt, { key: 'system', valueJson: '{"a":1}', updatedAt: 1 });
      await insertSystemSetting(rt, {
        key: 'other',
        valueJson: '{}',
        secretEnc: 'enc',
        updatedAt: 2,
      });
      expect(await listAllSystemSettings(rt)).toHaveLength(2);

      await updateSystemSetting(rt, 'system', { valueJson: '{"a":2}', updatedAt: 3 });
      expect(await getSystemSetting(rt, 'system')).toMatchObject({
        valueJson: '{"a":2}',
        updatedAt: 3,
        secretEnc: null,
      });
      expect(await getSystemSetting(rt, 'other')).toMatchObject({ secretEnc: 'enc', updatedAt: 2 });

      await deleteAllSystemSettings(rt);
      expect(await listAllSystemSettings(rt)).toHaveLength(0);
    });
  });

  describe('users.repo', () => {
    it('detects initialization and resolves by username/id without leaking passwordHash in the session projection', async () => {
      const rt = open();
      expect(await hasAnyUser(rt)).toBe(false);

      await insertUser(rt, {
        id: 'u1',
        username: 'admin',
        passwordHash: 'hash',
        createdAt: 1,
        updatedAt: 1,
      });
      expect(await hasAnyUser(rt)).toBe(true);
      expect(await getUserByUsername(rt, 'admin')).toMatchObject({
        id: 'u1',
        passwordHash: 'hash',
      });
      expect(await getUserByUsername(rt, 'nobody')).toBeUndefined();

      const session = await getSessionUserById(rt, 'u1');
      expect(session).toEqual({ id: 'u1', username: 'admin', role: 'admin', sessionVersion: 1 });
      expect(session).not.toHaveProperty('passwordHash');

      await updateUser(rt, 'u1', { passwordHash: 'hash2', sessionVersion: 2, updatedAt: 5 });
      expect(await getSessionUserById(rt, 'u1')).toMatchObject({ sessionVersion: 2 });
      expect(await getUserById(rt, 'u1')).toMatchObject({
        passwordHash: 'hash2',
        updatedAt: 5,
        username: 'admin',
      });
    });
  });

  describe('audit.repo', () => {
    it('writes standalone or as a batch statement, and pages newest-first with a total', async () => {
      const rt = open();
      await writeAuditLog(rt, {
        category: 'c',
        action: 'a',
        targetId: 't',
        level: 'warn',
        detail: { k: 1 },
        createdAt: 1,
      });
      await rt.runBatch([
        createAuditLogStatement(rt, { category: 'c', action: 'b', createdAt: 3 }),
        createAuditLogStatement(rt, { category: 'c', action: 'c', createdAt: 2 }),
      ]);

      const all = await listAuditLogs(rt, { limit: 10, offset: 0 });
      expect(all.map((r) => [r.action, r.createdAt])).toEqual([
        ['b', 3],
        ['c', 2],
        ['a', 1],
      ]);
      expect(await countAuditLogs(rt)).toBe(3);
      expect((await listAuditLogs(rt, { limit: 2, offset: 1 })).map((r) => r.action)).toEqual([
        'c',
        'a',
      ]);
      expect(all[2]).toMatchObject({ targetId: 't', level: 'warn', detailJson: '{"k":1}' });
      expect(all[0]).toMatchObject({ targetId: null, level: 'info', detailJson: '{}' });
    });
  });

  describe('SubDeckStore', () => {
    it('binds every repository to the runtime and keeps writes composable in batches', async () => {
      const rt = open();
      const store = new SubDeckStore(rt);
      expect(store.runtime).toBe(rt);
      expect(createSubDeckStore(rt).runtime).toBe(rt);

      await store.sources.insertSource(source('s1'));
      expect((await store.sources.getSourceById('s1'))?.id).toBe('s1');
      await store.templates.insertTemplate(tpl('t1'));
      expect((await store.templates.listTemplatesBuiltinFirst()).map((r) => r.id)).toEqual(['t1']);
      expect(await store.health.upsertNodeHealthBatch([health('k1')])).toEqual({
        written: 1,
        skippedDirtyWrite: false,
      });
      expect((await store.health.loadNodeHealthMap()).has('k1')).toBe(true);
      expect(await store.users.hasAnyUser()).toBe(false);
      await store.audit.writeAuditLog({ category: 'x', action: 'y' });
      expect(await store.audit.countAuditLogs()).toBe(1);

      await rt.runBatch([
        store.sources.deleteSource('s1'),
        store.audit.createAuditLogStatement({ category: 'x', action: 'z' }),
      ]);
      expect(await store.sources.getSourceById('s1')).toBeUndefined();
      expect(await store.audit.countAuditLogs()).toBe(2);
    });
  });
});
