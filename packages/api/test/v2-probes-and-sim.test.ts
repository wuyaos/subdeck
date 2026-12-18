import { seedBuiltinTemplates } from '@subdeck/db';
import { createLocalDbRuntime } from '@subdeck/db/local';
import { computeNodeHealthKey } from '@subdeck/engine';
import { deriveProbeIngestToken } from '@subdeck/shared/crypto';
import { createDefaultTemplateIR } from '@subdeck/shared/ir';
import type { NodeHealthDto, ProxyNode, SimulateRouteResponse } from '@subdeck/shared/models';
import { OPENCLASH_MULTIPORT_TEMPLATE_IR } from '@subdeck/shared/presets';
import { afterEach, describe, expect, it } from 'vitest';
import {
  attachRelayDialersForProbing,
  createApp,
  createDbIpCachePort,
  loadNodeHealthMap,
  type ProbeAdapter,
  runScheduledHealthProbe,
  upsertNodeHealthBatch,
} from '../src';
import { dedupeProbeTargets, isProbeInfoNode } from '../src/services/probes/targets';

function extractCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0] ?? '';
}

function makeHealth(
  dedupKey: string,
  alive: boolean,
  latencyMs: number | null = 50,
): NodeHealthDto {
  return {
    dedupKey,
    alive,
    latencyMs,
    uptimeScore: alive ? 100 : 0,
    exitIp: alive ? '203.0.113.10' : null,
    exitRegion: alive ? 'JP' : null,
    cfStatus: alive ? 'ok_same' : null,
    cfRegion: alive ? 'JP' : null,
    cnRedirect: false,
    ispType: alive ? 'residential' : null,
    isNativeIp: alive ? true : null,
    fraudScore: alive ? 5 : null,
    speedKbps: null,
    checks: alive ? { openai: { ok: true, badge: 'GPT⁺' } } : {},
    checkedAt: Date.now(),
  };
}

describe('V2 Probes, Ingest Auth, Relay Dialers, DB Health Guard & Simulate-Route', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it('supports idempotent upsertNodeHealthBatch, dirty-write threshold guard, and DbIpCachePort roundtrip', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());

    // Initial healthy batch
    const initial = Array.from({ length: 10 }, (_, i) => makeHealth(`k-${i}`, true, 40 + i));
    const firstWrite = await upsertNodeHealthBatch(dbRuntime, initial);
    expect(firstWrite).toEqual({ written: 10, skippedDirtyWrite: false });

    // Idempotent update of 1 node
    const secondWrite = await upsertNodeHealthBatch(dbRuntime, [makeHealth('k-0', true, 12)]);
    expect(secondWrite).toEqual({ written: 1, skippedDirtyWrite: false });
    const afterUpdate = await loadNodeHealthMap(dbRuntime);
    expect(afterUpdate.get('k-0')?.latencyMs).toBe(12);

    // Dirty-write guard: >=10 nodes and <10% alive (0/10 alive) must NOT overwrite existing healthy rows
    const outageBatch = Array.from({ length: 10 }, (_, i) => makeHealth(`k-${i}`, false, null));
    const outageRes = await upsertNodeHealthBatch(dbRuntime, outageBatch);
    expect(outageRes).toEqual({ written: 0, skippedDirtyWrite: true });

    const afterOutage = await loadNodeHealthMap(dbRuntime);
    expect(afterOutage.get('k-0')?.alive).toBe(true);
    expect(afterOutage.get('k-0')?.latencyMs).toBe(12);

    // ip_cache port roundtrip through Drizzle (provider failover + TTL logic now lives in engine-adapters)
    const ipCache = createDbIpCachePort(dbRuntime);
    expect(await ipCache.get('203.0.113.55')).toBeNull();
    const expiresAt = Date.now() + 7 * 24 * 3600 * 1000;
    await ipCache.put('203.0.113.55', {
      country: 'JP',
      ispType: 'residential',
      isNative: true,
      fraudScore: 0,
      provider: 'ipwho.is',
      expiresAt,
    });
    expect(await ipCache.get('203.0.113.55')).toEqual({
      country: 'JP',
      ispType: 'residential',
      isNative: true,
      fraudScore: 0,
      provider: 'ipwho.is',
      expiresAt,
    });
    // upsert overwrites in place and maps null / false faithfully
    await ipCache.put('203.0.113.55', {
      country: null,
      ispType: null,
      isNative: false,
      fraudScore: 12,
      provider: 'ipdata.co',
      expiresAt: expiresAt + 1000,
    });
    expect(await ipCache.get('203.0.113.55')).toEqual({
      country: null,
      ispType: null,
      isNative: false,
      fraudScore: 12,
      provider: 'ipdata.co',
      expiresAt: expiresAt + 1000,
    });
  });

  it('enforces derived token & admin cookie auth on POST /api/probes/ingest and exposes ingestToken on /plugins (P0-4)', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());
    await seedBuiltinTemplates(dbRuntime);

    const appSecret = 'super-secret-master-key-do-not-leak-001';
    const app = createApp({
      dbRuntime,
      appSecret,
      runtime: 'node',
    });

    const setupRes = await app.request('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'StrongPassword123!' }),
    });
    expect(setupRes.status).toBe(201);
    const cookie = extractCookie(setupRes.headers.get('set-cookie'));

    const payload = JSON.stringify({ items: [makeHealth('ingest-node-1', true, 33)] });

    // 1. Unauthenticated without token -> 401
    const noAuth = await app.request('/api/probes/ingest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    });
    expect(noAuth.status).toBe(401);

    // 2. Wrong Bearer -> 401
    const wrongBearer = await app.request('/api/probes/ingest', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer invalid-token',
      },
      body: payload,
    });
    expect(wrongBearer.status).toBe(401);

    // 3. Raw APP_SECRET as Bearer must also be rejected (401)!
    const rawSecretBearer = await app.request('/api/probes/ingest', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${appSecret}`,
      },
      body: payload,
    });
    expect(rawSecretBearer.status).toBe(401);

    // 4. GET /api/probes/plugins returns derived ingestToken (never appSecret)
    const pluginsRes = await app.request('/api/probes/plugins', {
      headers: { Cookie: cookie },
    });
    expect(pluginsRes.status).toBe(200);
    const pluginsJson = (await pluginsRes.json()) as { ingestToken: string };
    const derived = await deriveProbeIngestToken(appSecret);
    expect(pluginsJson.ingestToken).toBe(derived);
    expect(pluginsJson.ingestToken).not.toBe(appSecret);

    // 5. Derived Bearer token -> 200
    const derivedOk = await app.request('/api/probes/ingest', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${derived}`,
      },
      body: payload,
    });
    expect(derivedOk.status).toBe(200);

    // 6. Admin Cookie session -> 200
    const cookieOk = await app.request('/api/probes/ingest', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify({ items: [makeHealth('ingest-node-2', true, 44)] }),
    });
    expect(cookieOk.status).toBe(200);

    const map = await loadNodeHealthMap(dbRuntime);
    expect(map.has('ingest-node-1')).toBe(true);
    expect(map.has('ingest-node-2')).toBe(true);
  });

  it('enforces global probe mutex across POST /api/probes/run and runScheduledHealthProbe (P0-2)', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());
    await seedBuiltinTemplates(dbRuntime);

    let releaseFirstRun!: () => void;
    let firstRunStarted!: () => void;
    const startedPromise = new Promise<void>((r) => {
      firstRunStarted = r;
    });
    const gatePromise = new Promise<void>((r) => {
      releaseFirstRun = r;
    });

    const mockAdapter: ProbeAdapter = {
      getStatus: () => ({ available: true, corePath: '/usr/local/bin/mihomo' }),
      async runProbe(input) {
        firstRunStarted();
        await gatePromise;
        return input.nodes.map((n) => makeHealth(n.dedupKey, true, 50));
      },
    };

    const app = createApp({
      dbRuntime,
      appSecret: 'probe-lock-secret-key-0001',
      runtime: 'node',
      probeAdapter: mockAdapter,
    });

    const setupRes = await app.request('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'StrongPassword123!' }),
    });
    const cookie = extractCookie(setupRes.headers.get('set-cookie'));
    const headers = { Cookie: cookie, 'Content-Type': 'application/json' };

    await app.request('/api/manual-nodes/import-uri', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        input: 'ss://YWVzLTEyOC1nY206bXlwYXNz@jp.example.com:8443#%E6%97%A5%E6%9C%AC%2001',
      }),
    });

    // Start first probe run (holds lock while streaming)
    const run1Res = await app.request('/api/probes/run', {
      method: 'POST',
      headers,
      body: JSON.stringify({ includeManualNodes: true }),
    });
    expect(run1Res.status).toBe(200);
    const run1BodyPromise = run1Res.text();
    await startedPromise;

    // Concurrent second POST /api/probes/run must receive 409 Conflict
    const run2Res = await app.request('/api/probes/run', {
      method: 'POST',
      headers,
      body: JSON.stringify({ includeManualNodes: true }),
    });
    expect(run2Res.status).toBe(409);
    const run2Err = (await run2Res.json()) as { code: string };
    expect(run2Err.code).toBe('PROBE_ALREADY_RUNNING');

    // Concurrent scheduled probe must skip busy
    const schedRes = await runScheduledHealthProbe({
      dbRuntime,
      appSecret: 'probe-lock-secret-key-0001',
      probeAdapter: mockAdapter,
    });
    expect(schedRes.skippedBusy).toBe(true);

    // Finish first run and verify lock is released
    releaseFirstRun();
    await run1BodyPromise;
  });

  it('attaches best alive dialerNode for RelayGroup landing nodes without self-loop (P0-3)', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());
    await seedBuiltinTemplates(dbRuntime);

    const app = createApp({
      dbRuntime,
      appSecret: 'relay-dialer-secret-key-001',
      runtime: 'node',
    });
    const setupRes = await app.request('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'StrongPassword123!' }),
    });
    const cookie = extractCookie(setupRes.headers.get('set-cookie'));

    const relayIr = createDefaultTemplateIR({
      relayGroups: [
        {
          id: 'relay-home',
          name: '家宽中转',
          enabled: true,
          type: 'select',
          isolateLandingNodes: true,
          relayMembers: [
            {
              kind: 'dynamic',
              matcher: {
                includeAll: false,
                regions: ['HK'],
                excludeRegions: [],
                keywords: [],
                excludeKeywords: [],
                sourceIds: [],
                protocols: [],
              },
            },
          ],
          landingMembers: [
            {
              kind: 'dynamic',
              matcher: {
                includeAll: false,
                regions: [],
                excludeRegions: [],
                keywords: ['Landing'],
                excludeKeywords: [],
                sourceIds: [],
                protocols: [],
              },
            },
          ],
        },
      ],
    });

    const createTplRes = await app.request('/api/templates', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Relay Probe Template', description: '', ir: relayIr }),
    });
    expect(createTplRes.status).toBe(201);

    const hkSlow: ProxyNode = {
      id: 'hk-1',
      name: '🇭🇰 香港 01',
      protocol: 'vless',
      server: 'hk1.example.com',
      port: 443,
      uuid: '11111111-1111-1111-1111-111111111111',
      meta: { sourceId: 's1', sourceName: 'Test', isManual: false, detectedRegion: 'HK' },
    };
    const hkFast: ProxyNode = {
      id: 'hk-2',
      name: '🇭🇰 香港 02',
      protocol: 'vless',
      server: 'hk2.example.com',
      port: 443,
      uuid: '22222222-2222-2222-2222-222222222222',
      meta: { sourceId: 's1', sourceName: 'Test', isManual: false, detectedRegion: 'HK' },
    };
    const landing: ProxyNode = {
      id: 'us-landing',
      name: '🇺🇸 US Home Landing',
      protocol: 'vless',
      server: 'landing.example.com',
      port: 443,
      uuid: '33333333-3333-3333-3333-333333333333',
      meta: { sourceId: 's1', sourceName: 'Test', isManual: false, detectedRegion: 'US' },
    };

    await upsertNodeHealthBatch(dbRuntime, [
      makeHealth(computeNodeHealthKey(hkSlow), true, 120),
      makeHealth(computeNodeHealthKey(hkFast), true, 25),
    ]);

    const targets = [hkSlow, hkFast, landing].map((node) => ({
      node,
      dedupKey: computeNodeHealthKey(node),
    }));
    const enriched = await attachRelayDialersForProbing(
      { dbRuntime },
      [hkSlow, hkFast, landing],
      targets,
    );
    const landingTarget = enriched.find((t) => t.node.id === 'us-landing');
    expect(landingTarget?.dialerNode?.id).toBe('hk-2');
    expect(enriched.find((t) => t.node.id === 'hk-2')?.dialerNode).toBeUndefined();
  });

  it('handles POST /api/templates/simulate-route for cross-platform process rules, 7890 vs 17890 auto-routing, rulesets, and SSRF guard (P2-1 & P2-2)', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());
    await seedBuiltinTemplates(dbRuntime);

    const fetchedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      fetchedUrls.push(url);
      if (url.includes('public-custom.list')) {
        return new Response('DOMAIN-SUFFIX,simhit.example.org\n', { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    };

    const app = createApp({
      dbRuntime,
      appSecret: 'sim-route-secret-key-0001',
      runtime: 'node',
      fetchFn: mockFetch,
    });

    const setupRes = await app.request('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'StrongPassword123!' }),
    });
    const cookie = extractCookie(setupRes.headers.get('set-cookie'));
    const headers = { Cookie: cookie, 'Content-Type': 'application/json' };

    const ir = structuredClone(OPENCLASH_MULTIPORT_TEMPLATE_IR);
    ir.customRules = [
      {
        id: 'cr-proc',
        enabled: true,
        position: 'top',
        type: 'PROCESS-NAME',
        value: 'Weixin.exe',
        values: ['Weixin.exe', 'com.tencent.mm'],
        ports: ['main', 'ai'],
        target: { kind: 'builtin', target: 'DIRECT' },
      },
      {
        id: 'cr-ai',
        enabled: true,
        position: 'top',
        type: 'DOMAIN-SUFFIX',
        value: 'openai.com',
        ports: ['main', 'ai'],
        target: { kind: 'group', groupId: 'ai' },
      },
    ];
    // Add one public ruleset + one malicious SSRF ruleset pointing to AWS metadata / localhost
    ir.ruleSets = [
      {
        id: 'rs-public-sim',
        name: 'Public Sim Ruleset',
        category: 'custom',
        enabled: true,
        noResolve: false,
        useLiveConverter: false,
        target: { kind: 'group', groupId: 'ai' },
        sources: {
          mihomo: {
            url: 'https://rules.example.com/public-custom.list',
            behavior: 'classical',
            format: 'text',
            intervalSec: 3600,
          },
        },
      },
      {
        id: 'rs-ssrf-blocked',
        name: 'SSRF Attempt',
        category: 'custom',
        enabled: true,
        noResolve: false,
        useLiveConverter: false,
        target: { kind: 'builtin', target: 'DIRECT' },
        sources: {
          mihomo: {
            url: 'http://169.254.169.254/latest/meta-data/iam',
            behavior: 'classical',
            format: 'text',
            intervalSec: 3600,
          },
        },
      },
      {
        id: 'rs-inline-sim',
        name: 'Inline Sim Ruleset',
        category: 'custom',
        enabled: true,
        noResolve: false,
        useLiveConverter: false,
        target: { kind: 'builtin', target: 'REJECT' },
        sources: {
          inlineRules: ['DOMAIN,inline-blocked.test'],
        },
      },
    ];

    const sim = async (body: Record<string, unknown>) => {
      const r = await app.request('/api/templates/simulate-route', {
        method: 'POST',
        headers,
        body: JSON.stringify({ ir, ...body }),
      });
      expect(r.status).toBe(200);
      return (await r.json()) as SimulateRouteResponse;
    };

    // 1. Cross-platform process filtering (desktop vs router vs mobile)
    const winDesktop = await sim({
      input: 'Weixin.exe',
      processName: 'Weixin.exe',
      platform: 'desktop',
    });
    expect(winDesktop).toMatchObject({ matchSource: 'custom-rule', targetName: 'DIRECT' });

    const winRouter = await sim({
      input: 'Weixin.exe',
      processName: 'Weixin.exe',
      platform: 'router',
    });
    expect(winRouter.matchSource).toBe('final');

    const andMobile = await sim({
      input: 'com.tencent.mm',
      processName: 'com.tencent.mm',
      platform: 'mobile',
    });
    expect(andMobile).toMatchObject({ matchSource: 'custom-rule', targetName: 'DIRECT' });

    // 2. 7890 (main) vs 17890 (sub-rules) convention auto-routing
    const mainAi = await sim({ input: 'api.openai.com', portId: 'main' });
    expect(mainAi).toMatchObject({ matchSource: 'custom-rule', targetId: 'ai' });

    const port17890Ai = await sim({ input: 'api.openai.com', portId: 'ai' });
    expect(port17890Ai).toMatchObject({ matchSource: 'custom-rule', targetId: 'port-17890-ai' });

    // 3. Inline & cached remote ruleset hits + SSRF never fetched
    const inlineHit = await sim({ input: 'inline-blocked.test', portId: 'main' });
    expect(inlineHit).toMatchObject({
      matchSource: 'ruleset',
      ruleSetId: 'rs-inline-sim',
      targetName: 'REJECT',
    });

    const remoteHit = await sim({ input: 'app.simhit.example.org', portId: 'main' });
    expect(remoteHit).toMatchObject({
      matchSource: 'ruleset',
      ruleSetId: 'rs-public-sim',
      targetId: 'ai',
    });

    // SSRF target must NEVER be passed to fetchFn
    expect(fetchedUrls.some((u) => u.includes('169.254.169.254'))).toBe(false);
    expect(fetchedUrls.filter((u) => u.includes('public-custom.list'))).toHaveLength(1);
  });

  it('filters subscription info pseudo-nodes from probe targets while keeping real ISP and manual nodes', () => {
    const mk = (id: string, name: string, isManual = false): ProxyNode => ({
      id,
      name,
      protocol: 'vless',
      server: `${id}.example.com`,
      port: 443,
      uuid: '00000000-0000-0000-0000-000000000001',
      meta: {
        sourceId: isManual ? 'manual' : 'src-1',
        sourceName: isManual ? 'Manual' : 'Sub',
        isManual,
      },
    });
    const info1 = mk('info-1', '剩余流量：943.45 GB');
    const info2 = mk('info-2', '距离下次重置剩余：10 天');
    const info3 = mk('info-3', '套餐到期：2027-02-25');
    const real1 = mk('real-1', '🇺🇸 美国 ISP 住宅 01');
    const real2 = mk('real-2', '🇸🇬SG高倍01 3x流量');
    const real3 = mk('real-3', '🇹🇼TW高倍家宽01 3x流量 IEPL');
    const manual1 = mk('manual-1', '自建测试流量观察节点', true);
    const nodes = [info1, info2, info3, real1, real2, real3, manual1];
    expect(isProbeInfoNode(info1)).toBe(true);
    expect(isProbeInfoNode(info2)).toBe(true);
    expect(isProbeInfoNode(info3)).toBe(true);
    expect(isProbeInfoNode(real1)).toBe(false);
    expect(isProbeInfoNode(real2)).toBe(false);
    expect(isProbeInfoNode(real3)).toBe(false);
    expect(isProbeInfoNode(manual1)).toBe(false);

    const targets = dedupeProbeTargets(nodes);
    expect(targets.map((t) => t.node.id)).toEqual(['real-1', 'real-2', 'real-3', 'manual-1']);
  });
});
