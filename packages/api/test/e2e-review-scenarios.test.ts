import { type DbRuntime, profiles, seedBuiltinTemplates } from '@subdeck/db';
import { createLocalDbRuntime } from '@subdeck/db/local';
import { computeNodeHealthKey } from '@subdeck/engine';
import { createDefaultTemplateIR } from '@subdeck/shared/ir';
import type { NodeHealthDto, ProfileDetailDto, ProxyNode } from '@subdeck/shared/models';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

type TestEnv = {
  app: ReturnType<typeof createApp>;
  headers: { Cookie: string; 'Content-Type': string };
  dbRuntime: DbRuntime;
  close: () => void;
};

function yamlResponse(body: string, status = 200, etag?: string): Response {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/yaml',
      ...(etag ? { ETag: etag } : {}),
    },
  });
}

async function setupEnv(
  fetchFn?: typeof fetch,
  opts: { testNoAuth?: boolean } = {},
): Promise<TestEnv> {
  const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:', autoMigrate: true });
  await seedBuiltinTemplates(dbRuntime);
  const app = createApp({
    dbRuntime,
    appSecret: 'e2e-review-scenarios-secret-0123456789',
    runtime: 'node',
    ...(fetchFn ? { fetchFn } : {}),
    ...(opts.testNoAuth !== undefined ? { testNoAuth: opts.testNoAuth } : {}),
  });

  let cookie = '';
  if (!opts.testNoAuth) {
    const setupRes = await app.request('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'StrongPassword#2026' }),
    });
    expect(setupRes.status).toBe(201);
    cookie = (setupRes.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  }
  const headers = { Cookie: cookie, 'Content-Type': 'application/json' };
  return { app, headers, dbRuntime, close: () => dbRuntime.close?.() };
}

async function createSource(
  env: TestEnv,
  body: { name: string; url: string },
): Promise<{ id: string; nodeCount: number; lastStatus: string }> {
  const res = await env.app.request('/api/sources', {
    method: 'POST',
    headers: env.headers,
    body: JSON.stringify({
      kind: 'subscription',
      enabled: true,
      syncIntervalMin: 360,
      useUpstreamProxy: false,
      sortOrder: 0,
      ...body,
    }),
  });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; nodeCount: number; lastStatus: string };
}

async function createPool(env: TestEnv, body: Record<string, unknown>): Promise<{ id: string }> {
  const res = await env.app.request('/api/pools', {
    method: 'POST',
    headers: env.headers,
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string };
}

async function createProfile(
  env: TestEnv,
  body: Record<string, unknown>,
): Promise<ProfileDetailDto> {
  const res = await env.app.request('/api/profiles', {
    method: 'POST',
    headers: env.headers,
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(201);
  return (await res.json()) as ProfileDetailDto;
}

async function pullSub(
  env: TestEnv,
  token: string,
  ifNoneMatch?: string,
): Promise<{ status: number; etag: string; res: Response }> {
  const res = await env.app.request(`/sub/${token}?target=mihomo`, {
    headers: ifNoneMatch ? { 'If-None-Match': ifNoneMatch } : {},
  });
  return { status: res.status, etag: res.headers.get('etag') ?? '', res };
}

function makeHealth(dedupKey: string, alive: boolean): NodeHealthDto {
  return {
    dedupKey,
    alive,
    latencyMs: alive ? 42 : null,
    uptimeScore: alive ? 96 : 3,
    exitIp: alive ? '203.0.113.10' : null,
    exitRegion: alive ? 'HK' : null,
    cfStatus: alive ? 'ok_same' : null,
    cfRegion: alive ? 'HK' : null,
    cnRedirect: false,
    ispType: alive ? 'hosting' : null,
    isNativeIp: alive ? false : null,
    fraudScore: alive ? 9 : null,
    speedKbps: null,
    checks: {},
    checkedAt: Date.now(),
  };
}

// ---------------------------------------------------------------------------
// Scenario 1: concurrent sync de-duplication (in-flight reuse) + fallback protection
// ---------------------------------------------------------------------------

const CONCURRENT_SYNC_YAML_V1 = `
proxies:
  - name: "HK 01"
    type: vless
    server: hk1.example.com
    port: 443
    uuid: 11111111-1111-1111-1111-111111111111
  - name: "JP 01"
    type: trojan
    server: jp1.example.com
    port: 443
    password: jp-secret-1
  - name: "US 01"
    type: trojan
    server: us1.example.com
    port: 443
    password: us-secret-2
`;

// Different snapshot for the gated concurrent sync so changed:true proves a real re-sync
const CONCURRENT_SYNC_YAML_V2 = `${CONCURRENT_SYNC_YAML_V1}  - name: "SG 01"
    type: trojan
    server: sg1.example.com
    port: 443
    password: sg-secret-3
`;

describe('S1: 并发同步去重与回退保护', () => {
  it('同一订阅源并发触发两次 syncSource 时上游 fetchFn 仅调用一次，且上游 500 后回退保留旧快照与 ETag 条件请求生效', async () => {
    let mode: 'instant' | 'gated' | 'http500' | 'conditional' = 'instant';
    let fetchCalls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let capturedIfNoneMatch: string | null = null;

    const fetchFn: typeof fetch = async (_input, init) => {
      fetchCalls += 1;
      if (mode === 'instant') return yamlResponse(CONCURRENT_SYNC_YAML_V1, 200, '"sync-v1"');
      if (mode === 'http500') return new Response('Internal Server Error', { status: 500 });
      if (mode === 'conditional') {
        const headerBag = new Headers(init?.headers);
        capturedIfNoneMatch = headerBag.get('If-None-Match');
        if (capturedIfNoneMatch) return new Response(null, { status: 304 });
        return yamlResponse(CONCURRENT_SYNC_YAML_V1, 200, '"sync-v1"');
      }
      await gate;
      return yamlResponse(CONCURRENT_SYNC_YAML_V2, 200, '"sync-v2"');
    };

    const env = await setupEnv(fetchFn);
    try {
      // Phase 1: create source -> immediate initial sync (fetch #1)
      const created = await createSource(env, {
        name: '并发同步机场',
        url: 'https://sub.example.com/concurrent',
      });
      expect(created.nodeCount).toBe(3);
      expect(created.lastStatus).toBe('ok');
      expect(fetchCalls).toBe(1);

      // Phase 2: two concurrent syncs share one in-flight promise -> fetch #2 only

      // Phase 2: two concurrent syncs share one in-flight promise -> fetch #2 only
      mode = 'gated';
      const syncUrl = `/api/sources/${created.id}/sync`;
      const syncInit = { method: 'POST' as const, headers: env.headers };
      const p1 = env.app.request(syncUrl, syncInit);
      const p2 = env.app.request(syncUrl, syncInit);
      for (let i = 0; i < 400 && fetchCalls < 2; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      release();
      const [r1, r2] = await Promise.all([p1, p2]);
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      const j1 = (await r1.json()) as { status: string; nodeCount: number; changed: boolean };
      const j2 = (await r2.json()) as { status: string; nodeCount: number; changed: boolean };
      // In-flight reuse: only ONE upstream fetch for BOTH sync calls (create + 1 sync = 2)
      expect(fetchCalls).toBe(2);
      expect(j1.status).toBe('ok');
      expect(j2.status).toBe('ok');
      expect(j1.nodeCount).toBe(4);
      expect(j2.nodeCount).toBe(4);
      expect(j1.changed).toBe(true);
      expect(j2.changed).toBe(true);

      // Phase 3: upstream 500 -> fallback keeps the previous snapshot
      mode = 'http500';
      const r500 = await env.app.request(syncUrl, syncInit);
      expect(r500.status).toBe(200);
      const j500 = (await r500.json()) as {
        status: string;
        nodeCount: number;
        changed: boolean;
        httpStatus: number | null;
      };
      expect(j500.status).toBe('fallback');
      expect(j500.nodeCount).toBe(4);
      expect(j500.changed).toBe(false);
      expect(j500.httpStatus).toBe(500);

      // Phase 4: conditional request with stored ETag (sync-all runs non-forced) -> upstream 304
      mode = 'conditional';
      const rAll = await env.app.request('/api/sources/sync-all', {
        method: 'POST',
        headers: env.headers,
      });
      expect(rAll.status).toBe(200);
      const { results } = (await rAll.json()) as {
        results: Array<{
          status: string;
          nodeCount: number;
          changed: boolean;
          httpStatus: number | null;
        }>;
      };
      expect(results.length).toBe(1);
      const j304 = results[0];
      if (!j304) throw new Error('sync-all returned no result');
      expect(capturedIfNoneMatch).toBe('"sync-v2"');
      expect(j304.status).toBe('ok');
      expect(j304.changed).toBe(false);
      expect(j304.httpStatus).toBe(304);
      expect(j304.nodeCount).toBe(4);
    } finally {
      env.close();
    }
  });
});

// ---------------------------------------------------------------------------
// Scenario 2: in-place cleaning & /api/pools/inspect counts
// ---------------------------------------------------------------------------

const MIXED_POOL_YAML = `
proxies:
  - name: "🇭🇰 HK 01 标准"
    type: trojan
    server: hk-std.example.com
    port: 443
    password: hk-std-pass
  - name: "🇯🇵 JP 01 未测"
    type: trojan
    server: jp-01.example.com
    port: 443
    password: jp-01-pass
  - name: "剩余流量：10.5GB"
    type: vless
    server: info-1.example.com
    port: 443
    uuid: 11111111-1111-1111-1111-111111111111
  - name: "官网：example.com"
    type: vless
    server: info-2.example.com
    port: 443
    uuid: 22222222-2222-2222-2222-222222222222
  - name: "🇭🇰 HK x5 高倍 IPLC"
    type: trojan
    server: hk-x5.example.com
    port: 443
    password: hk-x5-pass
  - name: "🇭🇰 HK 中转A"
    type: trojan
    server: relay-dup.example.com
    port: 443
    password: relay-dup-pass
  - name: "🇭🇰 HK 中转B"
    type: trojan
    server: relay-dup.example.com
    port: 443
    password: relay-dup-pass
  - name: "🇭🇰 HK 离线"
    type: trojan
    server: hk-dead.example.com
    port: 443
    password: hk-dead-pass
`;

describe('S2: 原地清洗与节点巡检口径', () => {
  it('混合节点池 inspect counts/alive/untested/blockReasons 与清洗原因逐项吻合，缺失 poolId 返回 404', async () => {
    const env = await setupEnv(async () => yamlResponse(MIXED_POOL_YAML));
    try {
      const src = await createSource(env, {
        name: '混合节点机场',
        url: 'https://sub.example.com/mixed',
      });
      expect(src.nodeCount).toBe(8);

      // Probe ingest: HK 01 alive, HK 离线 dead; JP 01 & 中转A/B stay untested
      const hkStdStub: ProxyNode = {
        id: 'stub-hk-std',
        name: 'stub',
        protocol: 'trojan',
        server: 'hk-std.example.com',
        port: 443,
        password: 'hk-std-pass',
      };
      const hkDeadStub: ProxyNode = {
        id: 'stub-hk-dead',
        name: 'stub',
        protocol: 'trojan',
        server: 'hk-dead.example.com',
        port: 443,
        password: 'hk-dead-pass',
      };
      const ingestRes = await env.app.request('/api/probes/ingest', {
        method: 'POST',
        headers: env.headers,
        body: JSON.stringify({
          items: [
            makeHealth(computeNodeHealthKey(hkStdStub), true),
            makeHealth(computeNodeHealthKey(hkDeadStub), false),
          ],
        }),
      });
      expect(ingestRes.status).toBe(200);

      // Enable high-rate blocking (default maxRate = 0 disables it)
      const patchCleaning = await env.app.request('/api/settings/cleaning', {
        method: 'PATCH',
        headers: env.headers,
        body: JSON.stringify({ maxRate: 3 }),
      });
      expect(patchCleaning.status).toBe(200);

      const pool = await createPool(env, {
        name: '混合清洗巡检池',
        sourceIds: [src.id],
      });

      const all = await env.app.request(`/api/pools/inspect?poolId=${pool.id}&status=all`, {
        headers: env.headers,
      });
      expect(all.status).toBe(200);
      const allJson = (await all.json()) as {
        items: Array<{
          name: string;
          originalName: string;
          status: string;
          blockReason?: string;
          health?: NodeHealthDto;
        }>;
        counts: {
          input: number;
          available: number;
          blocked: number;
          filteredOut: number;
          deduped: number;
          matched: number;
          alive?: number;
          untested?: number;
          blockReasons?: Record<string, number>;
        };
      };
      // input=8; filteredOut = info(2) + high_rate(1) + dead(1) = 4; dedup = 1; available = 3
      expect(allJson.counts.input).toBe(8);
      expect(allJson.counts.filteredOut).toBe(4);
      expect(allJson.counts.deduped).toBe(1);
      expect(allJson.counts.available).toBe(3);
      expect(allJson.counts.blocked).toBe(5);
      expect(allJson.counts.matched).toBe(8);
      expect(allJson.counts.alive).toBe(1);
      expect(allJson.counts.untested).toBe(2);
      expect(allJson.counts.blockReasons).toEqual({
        info_node: 2,
        high_rate: 1,
        dead_node: 1,
        dedup_endpoint: 1,
      });

      const byName = new Map(allJson.items.map((i) => [i.originalName, i]));
      expect(byName.get('🇭🇰 HK 中转B')?.status).toBe('blocked');
      expect(byName.get('🇭🇰 HK 中转B')?.blockReason).toBe('dedup_endpoint');
      expect(byName.get('🇭🇰 HK x5 高倍 IPLC')?.blockReason).toBe('high_rate:5x');
      expect(byName.get('剩余流量：10.5GB')?.blockReason).toBe('info_node');
      expect(byName.get('官网：example.com')?.blockReason).toBe('info_node');
      expect(byName.get('🇭🇰 HK 离线')?.blockReason).toBe('dead_node');
      expect(byName.get('🇭🇰 HK 01 标准')?.status).toBe('available');
      expect(byName.get('🇭🇰 HK 01 标准')?.health?.alive).toBe(true);
      expect(byName.get('🇯🇵 JP 01 未测')?.status).toBe('available');
      expect(byName.get('🇯🇵 JP 01 未测')?.health).toBeUndefined();

      // Default status=available view: matched == available == 3, no blocked items
      const avail = await env.app.request(`/api/pools/inspect?poolId=${pool.id}`, {
        headers: env.headers,
      });
      expect(avail.status).toBe(200);
      const availJson = (await avail.json()) as {
        items: Array<{ name: string; originalName: string; status: string }>;
        counts: { matched: number; available: number };
      };
      expect(availJson.counts.matched).toBe(3);
      expect(availJson.counts.available).toBe(3);
      expect(availJson.items.every((i) => i.status === 'available')).toBe(true);
      expect(
        availJson.items.every((i) =>
          ['🇭🇰 HK 01 标准', '🇯🇵 JP 01 未测', '🇭🇰 HK 中转A'].includes(i.originalName),
        ),
      ).toBe(true);

      // Missing poolId -> 404 NOT_FOUND (fail-closed)
      const missing = await env.app.request('/api/pools/inspect?poolId=no-such-pool', {
        headers: env.headers,
      });
      expect(missing.status).toBe(404);
      const missingJson = (await missing.json()) as { code?: string };
      expect(missingJson.code).toBe('NOT_FOUND');
    } finally {
      env.close();
    }
  });
});

// ---------------------------------------------------------------------------
// Scenario 3: node pool & source deletion protection
// ---------------------------------------------------------------------------

const DELETE_PROTECT_YAML_A = `
proxies:
  - name: "🇭🇰 HK 池A"
    type: trojan
    server: del-a.example.com
    port: 443
    password: del-a-pass
`;

const DELETE_PROTECT_YAML_B = `
proxies:
  - name: "🇯🇵 JP 源B"
    type: trojan
    server: del-b.example.com
    port: 443
    password: del-b-pass
`;

describe('S3: 节点池与订阅源删除保护', () => {
  it('被 Profile 引用的节点池删除返回 409 POOL_IN_USE，解绑后可删除', async () => {
    const env = await setupEnv(async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      return yamlResponse(
        url.includes('protect-a') ? DELETE_PROTECT_YAML_A : DELETE_PROTECT_YAML_B,
      );
    });
    try {
      const srcA = await createSource(env, {
        name: '删除保护机场A',
        url: 'https://sub.example.com/protect-a',
      });
      const pool = await createPool(env, { name: '被引用保护池', sourceIds: [srcA.id] });
      const prof = await createProfile(env, {
        name: '绑定保护池终端',
        templateId: 'builtin-youko-standard',
        poolId: pool.id,
      });

      const blockedDel = await env.app.request(`/api/pools/${pool.id}`, {
        method: 'DELETE',
        headers: env.headers,
      });
      expect(blockedDel.status).toBe(409);
      const blockedJson = (await blockedDel.json()) as { code?: string; error?: string };
      expect(blockedJson.code).toBe('POOL_IN_USE');
      expect(blockedJson.error).toContain('绑定保护池终端');

      // Unbind the profile, then deletion succeeds
      const unbind = await env.app.request(`/api/profiles/${prof.id}`, {
        method: 'PATCH',
        headers: env.headers,
        body: JSON.stringify({ poolId: null }),
      });
      expect(unbind.status).toBe(200);

      const del = await env.app.request(`/api/pools/${pool.id}`, {
        method: 'DELETE',
        headers: env.headers,
      });
      expect(del.status).toBe(200);
      const delJson = (await del.json()) as { ok: boolean; detachedProfiles: number };
      expect(delJson.ok).toBe(true);
      expect(delJson.detachedProfiles).toBe(0);
    } finally {
      env.close();
    }
  });

  it('未绑池且唯一绑定单源的 Profile 存在时，删除该源返回 409 SOURCE_IN_USE，解除绑定后可删除', async () => {
    const env = await setupEnv(async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      return yamlResponse(
        url.includes('protect-a') ? DELETE_PROTECT_YAML_A : DELETE_PROTECT_YAML_B,
      );
    });
    try {
      const srcB = await createSource(env, {
        name: '删除保护机场B',
        url: 'https://sub.example.com/protect-b',
      });
      const prof = await createProfile(env, {
        name: '单源直连终端',
        templateId: 'builtin-youko-standard',
        sourceIds: [srcB.id],
      });

      const blockedDel = await env.app.request(`/api/sources/${srcB.id}`, {
        method: 'DELETE',
        headers: env.headers,
      });
      expect(blockedDel.status).toBe(409);
      const blockedJson = (await blockedDel.json()) as { code?: string; error?: string };
      expect(blockedJson.code).toBe('SOURCE_IN_USE');
      expect(blockedJson.error).toContain('单源直连终端');

      const unbind = await env.app.request(`/api/profiles/${prof.id}`, {
        method: 'PATCH',
        headers: env.headers,
        body: JSON.stringify({ sourceIds: [] }),
      });
      expect(unbind.status).toBe(200);

      const del = await env.app.request(`/api/sources/${srcB.id}`, {
        method: 'DELETE',
        headers: env.headers,
      });
      expect(del.status).toBe(200);
    } finally {
      env.close();
    }
  });
});

// ---------------------------------------------------------------------------
// Scenario 4: ETag consistency matrix on GET /sub/:token
// ---------------------------------------------------------------------------

const ETAG_YAML = `
proxies:
  - name: "🇭🇰 HK 01"
    type: trojan
    server: etag-hk1.example.com
    port: 443
    password: etag-hk-pass-1
  - name: "🇭🇰 HK 02"
    type: trojan
    server: etag-hk2.example.com
    port: 443
    password: etag-hk-pass-2
  - name: "🇯🇵 JP 01"
    type: trojan
    server: etag-jp1.example.com
    port: 443
    password: etag-jp-pass-1
`;

const ETAG_FIXED_MS = 1735689600000;

function buildEtagMatrixConfig(sourceId: string): Record<string, unknown> {
  const poolBase = {
    description: '',
    sourceIds: [sourceId],
    includeAllManualNodes: true,
    manualNodeIds: [],
    onlyQuality: false,
    excludeRegions: [],
    sortOrder: 0,
    createdAt: ETAG_FIXED_MS,
    updatedAt: ETAG_FIXED_MS,
  };
  return {
    schema: 'subdeck.config.v3',
    exportedAt: '2026-01-01T00:00:00.000Z',
    masked: false,
    cleaningConfig: {},
    nodePools: [
      { id: 'pool-etag-hk', name: 'ETag HK 池', regions: ['HK'], ...poolBase },
      { id: 'pool-etag-jp', name: 'ETag JP 池', regions: ['JP'], ...poolBase },
    ],
    sources: [
      {
        id: sourceId,
        name: 'ETag 矩阵机场',
        kind: 'subscription',
        url: 'https://sub.example.com/etag-matrix',
        customUserAgent: null,
        useUpstreamProxy: false,
        upstreamProxyOverride: null,
        enabled: true,
        sortOrder: 0,
        prefixTag: null,
        syncIntervalMin: 360,
      },
    ],
    templates: [],
    profiles: [
      {
        id: 'prof-etag-matrix',
        name: 'ETag 矩阵终端',
        description: '',
        templateId: 'builtin-youko-standard',
        poolId: 'pool-etag-hk',
        sourceIds: [],
        includeAllManualNodes: true,
        manualNodeIds: [],
        token: 'etag-matrix-token-001',
        defaultTarget: 'mihomo',
        defaultPlatform: 'auto',
        queryOverrides: {},
        enabled: true,
        autoSyncOnFetch: false,
      },
    ],
  };
}

describe('S4: ETag 一致性矩阵', () => {
  it('同毫秒导入 HK/JP 两个地区过滤池：切换 Profile 绑定与重命名 Profile 都必须使 If-None-Match 返回 200', async () => {
    const env = await setupEnv(async () => yamlResponse(ETAG_YAML));
    try {
      const src = await createSource(env, {
        name: 'ETag 矩阵机场',
        url: 'https://sub.example.com/etag-matrix',
      });
      expect(src.nodeCount).toBe(3);

      const importRes = await env.app.request('/api/backup/config-v3/import', {
        method: 'POST',
        headers: env.headers,
        body: JSON.stringify({ config: buildEtagMatrixConfig(src.id), mode: 'merge' }),
      });
      expect(importRes.status).toBe(200);

      // Baseline: bound to HK pool
      const p1 = await pullSub(env, 'etag-matrix-token-001');
      expect(p1.status).toBe(200);
      expect(p1.etag).toBeTruthy();
      let text = await p1.res.text();
      // Node names are renamed by clean_badges; assert on stable server endpoints instead
      expect(text).toContain('etag-hk1.example.com');
      expect(text).toContain('etag-hk2.example.com');
      expect(text).not.toContain('etag-jp1.example.com');

      // Unchanged pull -> 304
      const p304 = await pullSub(env, 'etag-matrix-token-001', p1.etag);
      expect(p304.status).toBe(304);

      // 4a. Switch profile binding HK pool -> JP pool (both pools imported in the same millisecond):
      // poolId/poolUpdatedAt/poolFilter all change -> must return 200 with updated content & ETag
      const switchRes = await env.app.request('/api/profiles/prof-etag-matrix', {
        method: 'PATCH',
        headers: env.headers,
        body: JSON.stringify({ poolId: 'pool-etag-jp' }),
      });
      expect(switchRes.status).toBe(200);

      const p2 = await pullSub(env, 'etag-matrix-token-001', p1.etag);
      expect(p2.status).toBe(200);
      expect(p2.etag).toBeTruthy();
      expect(p2.etag).not.toBe(p1.etag);
      text = await p2.res.text();
      expect(text).toContain('etag-jp1.example.com');
      expect(text).not.toContain('etag-hk1.example.com');

      // 4b. Rename profile -> profileName participates in ETag -> 200
      const p2Confirm = await pullSub(env, 'etag-matrix-token-001', p2.etag);
      expect(p2Confirm.status).toBe(304);
      const renameRes = await env.app.request('/api/profiles/prof-etag-matrix', {
        method: 'PATCH',
        headers: env.headers,
        body: JSON.stringify({ name: 'ETag 矩阵终端-改名' }),
      });
      expect(renameRes.status).toBe(200);
      const p3 = await pullSub(env, 'etag-matrix-token-001', p2.etag);
      expect(p3.status).toBe(200);
      expect(p3.etag).toBeTruthy();
      expect(p3.etag).not.toBe(p2.etag);
      await p3.res.text();
    } finally {
      env.close();
    }
  });

  it('固定时间戳同毫秒修改手动节点配置：nodeConfigEnc 密文变化必须使 If-None-Match 返回 200', async () => {
    const env = await setupEnv(async () => yamlResponse(ETAG_YAML));
    try {
      await createSource(env, {
        name: '手动节点 ETag 机场',
        url: 'https://sub.example.com/etag-manual',
      });
      const prof = await createProfile(env, {
        name: '手动节点 ETag 终端',
        templateId: 'builtin-youko-standard',
        includeAllManualNodes: true,
      });

      vi.useFakeTimers();
      vi.setSystemTime(ETAG_FIXED_MS);
      try {
        const manualConfig: ProxyNode = {
          id: 'manual-tr-etag',
          name: 'TR 手动中转',
          protocol: 'trojan',
          server: 'manual-tr-etag.example.com',
          port: 443,
          password: 'manual-trojan-pass',
          tls: { enabled: true, serverName: 'manual-tr-etag.example.com' },
        };
        const createManual = await env.app.request('/api/manual-nodes', {
          method: 'POST',
          headers: env.headers,
          body: JSON.stringify({ config: manualConfig }),
        });
        expect(createManual.status).toBe(201);

        const pA = await pullSub(env, prof.token);
        expect(pA.status).toBe(200);
        expect(pA.etag).toBeTruthy();
        const textA = await pA.res.text();
        expect(textA).toContain('TR 手动中转');
        expect(textA).toContain('443');

        const confirmA = await pullSub(env, prof.token, pA.etag);
        expect(confirmA.status).toBe(304);

        // Mutate the manual node config within the SAME millisecond (updatedAt unchanged,
        // but AES-GCM ciphertext differs -> manualVersions tuple changes -> ETag changes)
        vi.setSystemTime(ETAG_FIXED_MS);
        const patchManual = await env.app.request(
          `/api/manual-nodes/${((await createManual.json()) as { id: string }).id}`,
          {
            method: 'PATCH',
            headers: env.headers,
            body: JSON.stringify({
              config: { ...manualConfig, port: 8443 },
            }),
          },
        );
        expect(patchManual.status).toBe(200);

        const pB = await pullSub(env, prof.token, pA.etag);
        expect(pB.status).toBe(200);
        expect(pB.etag).toBeTruthy();
        expect(pB.etag).not.toBe(pA.etag);
        const textB = await pB.res.text();
        expect(textB).toContain('8443');

        const confirmB = await pullSub(env, prof.token, pB.etag);
        expect(confirmB.status).toBe(304);
      } finally {
        vi.useRealTimers();
      }
    } finally {
      env.close();
    }
  });
});

// ---------------------------------------------------------------------------
// Scenario 5: previewNodes multi-target compilation & MCP redaction consistency
// ---------------------------------------------------------------------------

const CHAIN_PREVIEW_YAML = `
proxies:
  - name: "🇭🇰 HK 中转入口"
    type: trojan
    server: relay-hub.example.com
    port: 443
    password: hub-pass
  - name: "🇭🇰 HK WS 入口"
    type: vless
    server: hk-ws.example.com
    port: 443
    uuid: 33333333-3333-3333-3333-333333333333
    network: ws
    tls: true
    servername: hk-ws.example.com
    ws-opts:
      path: /ws
      headers:
        Host: hk-ws.example.com
        Authorization: Bearer ws-token-123
  - name: "🇯🇵 JP SS 落地"
    type: ss
    server: ss-jp.example.com
    port: 8388
    cipher: aes-128-gcm
    password: ss-jp-pass
    plugin: obfs
    plugin-opts:
      mode: http
      host: example.com
      password: plugin-pass-456
`;

const MANUAL_TR_CHAIN: ProxyNode = {
  id: 'manual-tr-chain',
  name: 'TR 手动中转',
  protocol: 'trojan',
  server: 'manual-tr.example.com',
  port: 443,
  password: 'manual-trojan-pass',
  transport: {
    type: 'ws',
    path: '/trws',
    headers: { Host: 'manual-tr.example.com', Authorization: 'Bearer manual-ws-token' },
  },
  tls: { enabled: true, serverName: 'manual-tr.example.com' },
};

function buildChainedTemplateIr(): Record<string, unknown> {
  return createDefaultTemplateIR({
    meta: {
      name: '链式编译测试方案',
      description: '包含中转链式代理组的自定义模板',
      author: 'e2e-review',
      tags: ['e2e', 'chain'],
      presetOrigin: 'blank',
    },
    groups: [
      {
        id: 'relay-entry',
        name: '中转入口',
        plainName: '中转入口',
        type: 'url-test',
        hidden: false,
        dialer: null,
        foldWhenWeak: false,
        isFoldableRegionGroup: false,
        isFallbackOtherGroup: false,
        members: [
          {
            kind: 'dynamic',
            matcher: {
              includeAll: false,
              regions: [],
              excludeRegions: [],
              keywords: ['中转入口'],
              excludeKeywords: [],
              sourceIds: [],
              protocols: [],
            },
          },
          { kind: 'builtin', target: 'DIRECT' },
        ],
      },
      {
        id: 'chain',
        name: '链式中转',
        plainName: '链式中转',
        type: 'select',
        hidden: false,
        dialer: { kind: 'group', groupId: 'relay-entry' },
        foldWhenWeak: false,
        isFoldableRegionGroup: false,
        isFallbackOtherGroup: false,
        members: [
          {
            kind: 'dynamic',
            matcher: {
              includeAll: true,
              regions: [],
              excludeRegions: [],
              keywords: [],
              excludeKeywords: [],
              sourceIds: [],
              protocols: [],
            },
          },
        ],
      },
      {
        id: 'proxy',
        name: '节点选择',
        plainName: '节点选择',
        type: 'select',
        hidden: false,
        dialer: null,
        foldWhenWeak: false,
        isFoldableRegionGroup: false,
        isFallbackOtherGroup: false,
        members: [
          { kind: 'group', groupId: 'chain' },
          { kind: 'builtin', target: 'DIRECT' },
        ],
      },
    ],
    ruleSets: [],
    customRules: [],
    finalTarget: { kind: 'group', groupId: 'proxy' },
  }) as unknown as Record<string, unknown>;
}

type ChainPreviewEnv = TestEnv & { tplId: string; profile: ProfileDetailDto };

async function setupChainPreviewEnv(): Promise<ChainPreviewEnv> {
  const env = await setupEnv(async () => yamlResponse(CHAIN_PREVIEW_YAML));
  const src = await createSource(env, {
    name: '链式预览机场',
    url: 'https://sub.example.com/chain-preview',
  });
  expect(src.nodeCount).toBe(3);

  const manualRes = await env.app.request('/api/manual-nodes', {
    method: 'POST',
    headers: env.headers,
    body: JSON.stringify({ config: MANUAL_TR_CHAIN }),
  });
  expect(manualRes.status).toBe(201);

  const tplRes = await env.app.request('/api/templates', {
    method: 'POST',
    headers: env.headers,
    body: JSON.stringify({ name: '链式编译测试方案', ir: buildChainedTemplateIr() }),
  });
  expect(tplRes.status).toBe(201);
  const tpl = (await tplRes.json()) as { id: string };

  const profile = await createProfile(env, {
    name: '链式预览终端',
    templateId: tpl.id,
    includeAllManualNodes: true,
  });
  return { ...env, tplId: tpl.id, profile };
}

async function previewTemplate(
  env: TestEnv,
  tplId: string,
  body: Record<string, unknown>,
): Promise<{
  status: number;
  json: () => Promise<{
    target?: string;
    contentType?: string;
    content?: string;
    stats?: Record<string, number>;
    previewNodes?: Array<{ key: string; name: string; source: string }>;
    cleaningSource?: string;
    code?: string;
    message?: string;
  }>;
}> {
  const res = await env.app.request(`/api/templates/${tplId}/preview`, {
    method: 'POST',
    headers: env.headers,
    body: JSON.stringify(body),
  });
  return {
    status: res.status,
    json: async () =>
      (await res.json()) as {
        target?: string;
        contentType?: string;
        content?: string;
        stats?: Record<string, number>;
        previewNodes?: Array<{ key: string; name: string; source: string }>;
        cleaningSource?: string;
        code?: string;
        message?: string;
      },
  };
}

const PREVIEW_BODY_BASE = {
  poolId: null,
  sourceIds: [],
  includeAllManualNodes: true,
  manualNodeIds: [],
  queryOverrides: {},
  useGlobalCleaning: true,
};

describe('S5: previewNodes 多端编译与 MCP 脱敏一致性', () => {
  it('mihomo 预览输出链式克隆（dialer-proxy）且 previewNodes 含克隆，敏感凭据仅在 API 预览明文出现', async () => {
    const env = await setupChainPreviewEnv();
    try {
      const { status, json } = await previewTemplate(env, env.tplId, {
        ...PREVIEW_BODY_BASE,
        target: 'mihomo',
      });
      expect(status).toBe(200);
      const body = await json();
      expect(body.target).toBe('mihomo');
      // 4 gathered nodes (3 subscription + 1 manual) + 4 chained clones = 8
      expect(body.stats?.survivingNodeCount).toBe(4);
      expect(body.stats?.chainedVirtualNodeCount).toBe(4);
      expect(body.previewNodes?.length).toBe(8);
      expect(body.previewNodes?.some((n) => n.name.includes('⇢'))).toBe(true);

      const content = body.content ?? '';
      expect(content).toContain('dialer-proxy');
      // API preview is NOT redacted: real credentials must be present
      expect(content).toContain('ws-token-123');
      expect(content).toContain('plugin-pass-456');
      expect(content).toContain('manual-trojan-pass');
      expect(body.cleaningSource).toBe('global');
    } finally {
      env.close();
    }
  });

  it('base64/surge 预览剔除链式克隆且 previewNodes 数量与实际输出一致，mihomo-js 恒为空，空池为 0', async () => {
    const env = await setupChainPreviewEnv();
    try {
      // base64: non-chained nodes that encode to URIs
      const b64 = await previewTemplate(env, env.tplId, {
        ...PREVIEW_BODY_BASE,
        target: 'base64',
      });
      expect(b64.status).toBe(200);
      const b64Body = await b64.json();
      expect(b64Body.previewNodes?.length).toBe(4);
      const decoded = Buffer.from(b64Body.content ?? '', 'base64').toString('utf8');
      const lines = decoded.split('\n').filter((l) => l.trim().length > 0);
      expect(lines.length).toBe(b64Body.previewNodes?.length);
      expect(decoded).toContain('trojan://');
      expect(decoded).toContain('vless://');
      expect(decoded).toContain('ss://');
      expect(decoded).not.toContain('__via__');

      // surge: chained clones omitted; vless is not a supported Surge protocol -> dropped (3 remain)
      const surge = await previewTemplate(env, env.tplId, {
        ...PREVIEW_BODY_BASE,
        target: 'surge',
      });
      expect(surge.status).toBe(200);
      const surgeBody = await surge.json();
      expect(surgeBody.previewNodes?.length).toBe(3);
      const surgeContent = surgeBody.content ?? '';
      const surgeProxySection = surgeContent.split('[Proxy Group]')[0] ?? '';
      expect(surgeContent).toContain('[Proxy]');
      expect(surgeProxySection).toContain('ss,');
      expect(surgeProxySection).toContain('trojan,');
      expect(surgeProxySection).not.toContain('hk-ws.example.com');
      expect(surgeProxySection).not.toContain('⇢');

      // mihomo-js: previewNodes always empty
      const mjs = await previewTemplate(env, env.tplId, {
        ...PREVIEW_BODY_BASE,
        target: 'mihomo-js',
      });
      expect(mjs.status).toBe(200);
      const mjsBody = await mjs.json();
      expect(mjsBody.contentType).toContain('javascript');
      expect(mjsBody.previewNodes?.length ?? 0).toBe(0);

      // empty pool (allow-list US matches nothing incl. region-less manual nodes)
      const emptyPool = await createPool(env, { name: '空池', regions: ['US'], sourceIds: [] });
      const empty = await previewTemplate(env, env.tplId, {
        ...PREVIEW_BODY_BASE,
        poolId: emptyPool.id,
        target: 'mihomo',
      });
      expect(empty.status).toBe(200);
      const emptyBody = await empty.json();
      expect(emptyBody.stats?.survivingNodeCount).toBe(0);
      expect(emptyBody.previewNodes?.length ?? 0).toBe(0);
      expect(emptyBody.content ?? '').not.toContain('hub-pass');
    } finally {
      env.close();
    }
  });

  it('MCP subdeck_compile_preview 不返回 previewNodes 且所有密码/pluginOpts.password/Authorization 头均脱敏为 <REDACTED>', async () => {
    const env = await setupChainPreviewEnv();
    try {
      const enableRes = await env.app.request('/api/mcp/settings', {
        method: 'PATCH',
        headers: env.headers,
        body: JSON.stringify({ enabled: true }),
      });
      expect(enableRes.status).toBe(200);
      const rotRes = await env.app.request('/api/mcp/rotate-token', {
        method: 'POST',
        headers: env.headers,
      });
      expect(rotRes.status).toBe(200);
      const { token: mcpToken } = (await rotRes.json()) as { token: string };

      const callMcp = async (
        params: Record<string, unknown>,
      ): Promise<{
        status: number;
        body: {
          result?: { structuredContent?: Record<string, unknown> };
          error?: { code?: number };
        };
      }> => {
        const res = await env.app.request('/api/mcp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mcpToken}` },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params }),
        });
        return {
          status: res.status,
          body: (await res.json()) as {
            result?: { structuredContent?: Record<string, unknown> };
            error?: { code?: number };
          },
        };
      };

      const { status, body } = await callMcp({
        name: 'subdeck_compile_preview',
        arguments: { profileId: env.profile.id, target: 'mihomo' },
      });
      expect(status).toBe(200);
      expect(body.error).toBeUndefined();
      const payload = body.result?.structuredContent ?? {};
      // No previewNodes leakage through MCP
      expect('previewNodes' in payload).toBe(false);

      const content = String(payload.content ?? '');
      expect(content.length).toBeGreaterThan(0);
      expect(content).toContain('<REDACTED>');
      for (const secret of [
        'ws-token-123',
        'manual-ws-token',
        'plugin-pass-456',
        'ss-jp-pass',
        'manual-trojan-pass',
        'hub-pass',
        '33333333-3333-3333-3333-333333333333',
      ]) {
        expect(content).not.toContain(secret);
      }
      // uuid is pseudonymized to the zero UUID instead of being dropped
      expect(content).toContain('00000000-0000-0000-0000-000000000000');
    } finally {
      env.close();
    }
  });
});

// ---------------------------------------------------------------------------
// Scenario 6: dangling poolId fail-closed & import interception
// ---------------------------------------------------------------------------

const FAIL_CLOSED_YAML = `
proxies:
  - name: "🇭🇰 HK FailClosed"
    type: trojan
    server: failclosed.example.com
    port: 443
    password: failclosed-pass
`;

describe('S6: 悬空 poolId 全链路 Fail-Closed 与导入拦截', () => {
  it('importGlobalConfigV3 含不存在的 poolId 返回 400 POOL_NOT_FOUND 且原库无脏写', async () => {
    const env = await setupEnv(async () => yamlResponse(FAIL_CLOSED_YAML));
    try {
      await createSource(env, {
        name: 'FailClosed 机场',
        url: 'https://sub.example.com/failclosed',
      });

      const before = await env.app.request('/api/profiles', { headers: env.headers });
      expect(before.status).toBe(200);
      const beforeJson = (await before.json()) as { items: Array<{ id: string }> };
      expect(beforeJson.items.length).toBe(0);

      const ghostConfig: Record<string, unknown> = {
        schema: 'subdeck.config.v3',
        exportedAt: '2026-01-01T00:00:00.000Z',
        masked: false,
        cleaningConfig: {},
        nodePools: [],
        sources: [],
        templates: [],
        profiles: [
          {
            id: 'prof-ghost',
            name: '悬空引用终端',
            description: '',
            templateId: 'builtin-youko-standard',
            poolId: 'pool-ghost-import',
            sourceIds: [],
            includeAllManualNodes: true,
            manualNodeIds: [],
            token: 'ghost-token-001',
            defaultTarget: 'auto',
            defaultPlatform: 'auto',
            queryOverrides: {},
            enabled: true,
            autoSyncOnFetch: false,
          },
        ],
      };
      const importRes = await env.app.request('/api/backup/config-v3/import', {
        method: 'POST',
        headers: env.headers,
        body: JSON.stringify({ config: ghostConfig, mode: 'merge' }),
      });
      expect(importRes.status).toBe(400);
      const importJson = (await importRes.json()) as { code?: string; error?: string };
      expect(importJson.code).toBe('POOL_NOT_FOUND');
      expect(importJson.error).toContain('悬空引用终端');
      expect(importJson.error).toContain('pool-ghost-import');

      // Atomic abort: no profile and no pool written
      const after = await env.app.request('/api/profiles', { headers: env.headers });
      const afterJson = (await after.json()) as { items: Array<{ id: string }> };
      expect(afterJson.items.length).toBe(0);

      // Profile referencing an in-import pool while ANOTHER profile references a missing one:
      // the whole batch must abort so the valid pool is not half-written either
      const halfConfig = {
        ...ghostConfig,
        nodePools: [
          {
            id: 'pool-half-valid',
            name: '半写入池',
            description: '',
            sourceIds: [],
            includeAllManualNodes: true,
            manualNodeIds: [],
            onlyQuality: false,
            regions: [],
            excludeRegions: [],
            sortOrder: 0,
            createdAt: ETAG_FIXED_MS,
            updatedAt: ETAG_FIXED_MS,
          },
        ],
        profiles: [
          {
            id: 'prof-half-valid',
            name: '有效绑定终端',
            description: '',
            templateId: 'builtin-youko-standard',
            poolId: 'pool-half-valid',
            sourceIds: [],
            includeAllManualNodes: true,
            manualNodeIds: [],
            token: 'half-token-001',
            defaultTarget: 'auto',
            defaultPlatform: 'auto',
            queryOverrides: {},
            enabled: true,
            autoSyncOnFetch: false,
          },
          {
            id: 'prof-ghost',
            name: '悬空引用终端',
            description: '',
            templateId: 'builtin-youko-standard',
            poolId: 'pool-ghost-import',
            sourceIds: [],
            includeAllManualNodes: true,
            manualNodeIds: [],
            token: 'ghost-token-001',
            defaultTarget: 'auto',
            defaultPlatform: 'auto',
            queryOverrides: {},
            enabled: true,
            autoSyncOnFetch: false,
          },
        ],
      } as Record<string, unknown>;
      const halfRes = await env.app.request('/api/backup/config-v3/import', {
        method: 'POST',
        headers: env.headers,
        body: JSON.stringify({ config: halfConfig, mode: 'merge' }),
      });
      expect(halfRes.status).toBe(400);
      const poolsAfter = await env.app.request('/api/pools', { headers: env.headers });
      expect(poolsAfter.status).toBe(200);
      const poolsJson = (await poolsAfter.json()) as { items: Array<{ id: string }> };
      expect(poolsJson.items.some((p) => p.id === 'pool-half-valid')).toBe(false);
    } finally {
      env.close();
    }
  });

  it('数据库出现悬空 poolId 时 /sub 409 POOL_NOT_FOUND、preview/inspect 404，改绑有效池立即恢复 200', async () => {
    const env = await setupEnv(async () => yamlResponse(FAIL_CLOSED_YAML));
    try {
      const src = await createSource(env, {
        name: 'FailClosed 机场',
        url: 'https://sub.example.com/failclosed',
      });
      const pool = await createPool(env, { name: '正常池', sourceIds: [src.id] });
      const prof = await createProfile(env, {
        name: 'FailClosed 终端',
        templateId: 'builtin-youko-standard',
        poolId: pool.id,
      });

      const ok = await pullSub(env, prof.token);
      expect(ok.status).toBe(200);
      await ok.res.text();

      // Simulate out-of-band DB drift: profile points at a pool that no longer exists
      await env.dbRuntime.db
        .update(profiles)
        .set({ poolId: 'pool-ghost-drift', updatedAt: Date.now() })
        .where(eq(profiles.id, prof.id));

      // 6a. GET /sub/:token -> 409 POOL_NOT_FOUND (fail-closed, no silent degradation)
      const driftSub = await pullSub(env, prof.token);
      expect(driftSub.status).toBe(409);
      const driftText = await driftSub.res.text();
      expect(driftText).toContain('POOL_NOT_FOUND');

      // 6b. POST /api/templates/:id/preview with the dangling poolId -> 404 NOT_FOUND
      const driftPreview = await env.app.request('/api/templates/builtin-youko-standard/preview', {
        method: 'POST',
        headers: env.headers,
        body: JSON.stringify({
          poolId: 'pool-ghost-drift',
          sourceIds: [],
          includeAllManualNodes: true,
          manualNodeIds: [],
          target: 'mihomo',
          queryOverrides: {},
          useGlobalCleaning: true,
        }),
      });
      expect(driftPreview.status).toBe(404);
      const driftPreviewJson = (await driftPreview.json()) as { code?: string };
      expect(driftPreviewJson.code).toBe('NOT_FOUND');

      // 6c. GET /api/pools/inspect -> 404 NOT_FOUND
      const driftInspect = await env.app.request(`/api/pools/inspect?poolId=pool-ghost-drift`, {
        headers: env.headers,
      });
      expect(driftInspect.status).toBe(404);
      const driftInspectJson = (await driftInspect.json()) as { code?: string };
      expect(driftInspectJson.code).toBe('NOT_FOUND');

      // 6d. Rebind to a valid pool -> everything recovers to 200 immediately
      const rebind = await env.app.request(`/api/profiles/${prof.id}`, {
        method: 'PATCH',
        headers: env.headers,
        body: JSON.stringify({ poolId: pool.id }),
      });
      expect(rebind.status).toBe(200);
      const recovered = await pullSub(env, prof.token);
      expect(recovered.status).toBe(200);
      const recoveredText = await recovered.res.text();
      expect(recoveredText).toContain('failclosed.example.com');
      const recoveredInspect = await env.app.request(`/api/pools/inspect?poolId=${pool.id}`, {
        headers: env.headers,
      });
      expect(recoveredInspect.status).toBe(200);
    } finally {
      env.close();
    }
  });
});
