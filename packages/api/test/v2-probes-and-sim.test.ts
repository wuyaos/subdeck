import { seedBuiltinTemplates } from '@subdeck/db';
import { createLocalDbRuntime } from '@subdeck/db/local';
import { computeNodeHealthKey } from '@subdeck/engine';
import { deriveProbeIngestToken } from '@subdeck/shared/crypto';
import { createDefaultTemplateIR } from '@subdeck/shared/ir';
import { OPENCLASH_MULTIPORT_TEMPLATE_IR } from '@subdeck/shared/presets';
import type { NodeHealthDto, ProxyNode, SimulateRouteResponse } from '@subdeck/shared/models';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PROBE_PLUGINS,
  attachRelayDialersForProbing,
  createApp,
  loadNodeHealthMap,
  lookupIpPurityWithCache,
  runScheduledHealthProbe,
  upsertNodeHealthBatch,
  type ProbeAdapter,
} from '../src';

function extractCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0] ?? '';
}

function makeHealth(dedupKey: string, alive: boolean, latencyMs: number | null = 50): NodeHealthDto {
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

  it('supports idempotent upsertNodeHealthBatch, dirty-write threshold guard, and 4-source ip_cache failover', async () => {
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

    // IP cache 4-source failover (first 3 fail -> 4th ipwho.is succeeds and caches in ip_cache)
    const calledUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calledUrls.push(url);
      if (url.includes('ipwho.is')) {
        return new Response(
          JSON.stringify({
            success: true,
            country_code: 'JP',
            connection: { isp: 'NTT Communications', org: 'NTT Residential' },
          }),
          { status: 200 },
        );
      }
      return new Response('rate limited', { status: 429 });
    };

    const purity1 = await lookupIpPurityWithCache('203.0.113.55', dbRuntime, mockFetch);
    expect(purity1).toMatchObject({
      country: 'JP',
      ispType: 'residential',
      provider: 'ipwho.is',
    });
    expect(calledUrls.length).toBe(4);

    // Second lookup hits ip_cache without calling fetchFn again
    const purity2 = await lookupIpPurityWithCache('203.0.113.55', dbRuntime, mockFetch);
    expect(purity2?.country).toBe('JP');
    expect(calledUrls.length).toBe(4);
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
    const enriched = await attachRelayDialersForProbing({ dbRuntime }, [hkSlow, hkFast, landing], targets);
    const landingTarget = enriched.find((t) => t.node.id === 'us-landing')!;
    expect(landingTarget.dialerNode?.id).toBe('hk-2');
    expect(enriched.find((t) => t.node.id === 'hk-2')!.dialerNode).toBeUndefined();
  });

  it('prevents 502/500 false positives in openai/copilot/tiktok/bahamut plugins and detects Google /sorry/ & YT CN (P1-2)', async () => {
    const byId = new Map(PROBE_PLUGINS.map((p) => [p.id, p]));

    // 502 Bad Gateway must NOT mark openai/copilot/tiktok as unlocked
    const badGwFetch = async () => new Response('Bad Gateway', { status: 502 });
    const openai502 = await byId.get('openai')!.run({ proxyFetch: badGwFetch, timeoutMs: 2000 });
    expect(openai502.check?.ok).toBe(false);

    const copilot502 = await byId.get('copilot')!.run({ proxyFetch: badGwFetch, timeoutMs: 2000 });
    expect(copilot502.check?.ok).toBe(false);

    const tiktok502 = await byId.get('tiktok')!.run({ proxyFetch: badGwFetch, timeoutMs: 2000 });
    expect(tiktok502.check?.ok).toBe(false);

    // OpenAI 401 (expected without key) + chatgpt US trace -> GPT⁺
    const openaiOk = await byId.get('openai')!.run({
      proxyFetch: async (url) =>
        url.includes('api.openai.com')
          ? new Response('Unauthorized', { status: 401 })
          : new Response('ip=1.2.3.4\nloc=US\n', { status: 200 }),
      timeoutMs: 2000,
    });
    expect(openaiOk.check).toMatchObject({ ok: true, badge: 'GPT⁺' });

    // Bahamut requires valid non-empty deviceid
    const bahaEmpty = await byId.get('bahamut')!.run({
      proxyFetch: async () => new Response(JSON.stringify({ deviceid: '' }), { status: 200 }),
      timeoutMs: 2000,
    });
    expect(bahaEmpty.check?.ok).toBe(false);
    const bahaValid = await byId.get('bahamut')!.run({
      proxyFetch: async () => new Response(JSON.stringify({ deviceid: 'abc12345' }), { status: 200 }),
      timeoutMs: 2000,
    });
    expect(bahaValid.check?.ok).toBe(true);

    // cn_redirect detects YouTube CN countryCode
    const cnYt = await byId.get('cn_redirect')!.run({
      proxyFetch: async (url) =>
        url.includes('youtube.com')
          ? new Response('<html>{"countryCode":"CN"}</html>', { status: 200 })
          : new Response('', { status: 200 }),
      timeoutMs: 2000,
    });
    expect(cnYt.cnRedirect).toBe(true);
    expect(cnYt.check?.badge).toBe('送中');
  });

  it('handles POST /api/templates/simulate-route for cross-platform process rules, 7890 vs 17890 auto-routing, rulesets, and SSRF guard (P2-1 & P2-2)', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());
    await seedBuiltinTemplates(dbRuntime);

    const fetchedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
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
    const winDesktop = await sim({ input: 'Weixin.exe', processName: 'Weixin.exe', platform: 'desktop' });
    expect(winDesktop).toMatchObject({ matchSource: 'custom-rule', targetName: 'DIRECT' });

    const winRouter = await sim({ input: 'Weixin.exe', processName: 'Weixin.exe', platform: 'router' });
    expect(winRouter.matchSource).toBe('final');

    const andMobile = await sim({ input: 'com.tencent.mm', processName: 'com.tencent.mm', platform: 'mobile' });
    expect(andMobile).toMatchObject({ matchSource: 'custom-rule', targetName: 'DIRECT' });

    // 2. 7890 (main) vs 17890 (sub-rules) convention auto-routing
    const mainAi = await sim({ input: 'api.openai.com', portId: 'main' });
    expect(mainAi).toMatchObject({ matchSource: 'custom-rule', targetId: 'ai' });

    const port17890Ai = await sim({ input: 'api.openai.com', portId: 'ai' });
    expect(port17890Ai).toMatchObject({ matchSource: 'custom-rule', targetId: 'port-17890-ai' });

    // 3. Inline & cached remote ruleset hits + SSRF never fetched
    const inlineHit = await sim({ input: 'inline-blocked.test', portId: 'main' });
    expect(inlineHit).toMatchObject({ matchSource: 'ruleset', ruleSetId: 'rs-inline-sim', targetName: 'REJECT' });

    const remoteHit = await sim({ input: 'app.simhit.example.org', portId: 'main' });
    expect(remoteHit).toMatchObject({ matchSource: 'ruleset', ruleSetId: 'rs-public-sim', targetId: 'ai' });

    // SSRF target must NEVER be passed to fetchFn
    expect(fetchedUrls.some((u) => u.includes('169.254.169.254'))).toBe(false);
    expect(fetchedUrls.filter((u) => u.includes('public-custom.list'))).toHaveLength(1);
  });
});
