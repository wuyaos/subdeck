import {
  getAlertCooldownState,
  getProbeConfig,
  insertProfile,
  insertSource,
  listTemplatesBuiltinFirst,
  nodeHealth,
  type SourceInsert,
  saveProbeConfig,
  seedBuiltinTemplates,
} from '@subdeck/db';
import { createLocalDbRuntime } from '@subdeck/db/local';
import { ProbeConfigSchema } from '@subdeck/shared';
import { encryptAesGcm } from '@subdeck/shared/crypto';
import type { NodeHealthDto } from '@subdeck/shared/models';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type AlertEvent,
  type AppDeps,
  createApp,
  dedupeProbeTargets,
  evaluateAlertCandidates,
  evaluateAndDispatchAlerts,
  gatherNodesForCompile,
  type ProbeSchedulerPort,
  resolveAlertProvider,
  runScheduledSourceSync,
  sendAlertToProvider,
  upsertNodeHealthBatch,
} from '../src';

function extractCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0] ?? '';
}

async function setupAuthedApp(deps: Partial<AppDeps> & Pick<AppDeps, 'dbRuntime' | 'appSecret'>) {
  const app = createApp({ runtime: 'node', ...deps } as AppDeps);
  const setupRes = await app.request('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'StrongPassword123!' }),
  });
  const cookie = extractCookie(setupRes.headers.get('set-cookie'));
  return { app, headers: { Cookie: cookie, 'Content-Type': 'application/json' } };
}

const MANUAL_NODE_URI = 'ss://YWVzLTEyOC1nY206bXlwYXNz@jp.example.com:8443#%E6%97%A5%E6%9C%AC%2001';

function makeHealth(
  dedupKey: string,
  alive: boolean,
  over: Partial<NodeHealthDto> = {},
): NodeHealthDto {
  return {
    dedupKey,
    alive,
    latencyMs: alive ? 50 : null,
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
    checks: {},
    checkedAt: Date.now(),
    ...over,
  };
}

function sourceInsert(id: string, over: Partial<SourceInsert> = {}): SourceInsert {
  return { id, name: id, kind: 'subscription', enabled: 1, createdAt: 1, updatedAt: 1, ...over };
}

describe('P2-B settings routes & probe config API', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it('GET /api/settings/probe requires auth, then returns schema defaults with paused-cron preview', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());
    await seedBuiltinTemplates(dbRuntime);
    const { app, headers } = await setupAuthedApp({
      dbRuntime,
      appSecret: 'settings-get-secret-001',
    });

    const unauth = await app.request('/api/settings/probe');
    expect(unauth.status).toBe(401);

    const res = await app.request('/api/settings/probe', { headers });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      config: Record<string, unknown>;
      nextRunAt: number | null;
      schedulerSupported: boolean;
      schedulerActive: boolean;
    };
    expect(body.config).toMatchObject({
      enabled: true,
      cron: '0 */6 * * *',
      concurrency: 24,
      timeoutMs: 8000,
      alertOnExpiryDays: 3,
      alertOnTrafficPercent: 90,
      alertOnDegradation: true,
      minSurvivingNodes: 2,
      cooldownMs: 24 * 60 * 60 * 1000,
    });
    // 无 scheduler 端口 → paused Cron 预览默认表达式的下次执行时间。
    expect(body.nextRunAt).not.toBeNull();
    expect(body.schedulerSupported).toBe(false);
    expect(body.schedulerActive).toBe(false);
  });

  it('PUT /api/settings/probe rejects invalid cron with 400 INVALID_CRON and invalid body with 400', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());
    await seedBuiltinTemplates(dbRuntime);
    const { app, headers } = await setupAuthedApp({
      dbRuntime,
      appSecret: 'settings-put-secret-001',
    });

    const badCron = await app.request('/api/settings/probe', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ cron: 'not a cron at all !!!' }),
    });
    expect(badCron.status).toBe(400);
    expect(((await badCron.json()) as { code: string }).code).toBe('INVALID_CRON');

    const badBody = await app.request('/api/settings/probe', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ concurrency: 999 }),
    });
    expect(badBody.status).toBe(400);
    expect(((await badBody.json()) as { code: string }).code).toBe('VALIDATION_ERROR');
  });

  it('PUT /api/settings/probe persists, hot-applies via probeScheduler port and returns the live shape', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());
    await seedBuiltinTemplates(dbRuntime);

    const appliedConfigs: unknown[] = [];
    const schedulerPort: ProbeSchedulerPort = {
      apply: (config) => {
        appliedConfigs.push(config);
        return { nextRunAt: 1700000000000 };
      },
      nextRunAt: () => 1700000000000,
      isActive: () => true,
    };

    const { app, headers } = await setupAuthedApp({
      dbRuntime,
      appSecret: 'settings-apply-secret-01',
      probeScheduler: schedulerPort,
    });

    const res = await app.request('/api/settings/probe', {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        enabled: false,
        cron: '*/30 * * * *',
        concurrency: 8,
        timeoutMs: 5000,
        enabledPlugins: ['openai'],
        minSurvivingNodes: 4,
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      config: { enabled: boolean; cron: string };
      nextRunAt: number | null;
      schedulerSupported: boolean;
      schedulerActive: boolean;
    };
    expect(body.config).toMatchObject({ enabled: false, cron: '*/30 * * * *' });
    // nextRunAt / schedulerActive 来自宿主 scheduler 端口的实时值。
    expect(body.nextRunAt).toBe(1700000000000);
    expect(body.schedulerSupported).toBe(true);
    expect(body.schedulerActive).toBe(true);
    expect(appliedConfigs).toHaveLength(1);
    expect((appliedConfigs[0] as { cron: string }).cron).toBe('*/30 * * * *');

    const persisted = await getProbeConfig(dbRuntime);
    expect(persisted).toMatchObject({ enabled: false, cron: '*/30 * * * *', minSurvivingNodes: 4 });
  });

  it('POST /api/settings/probe/test-webhook covers telegram (missing chat_id / ok), bark, generic and none', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());
    await seedBuiltinTemplates(dbRuntime);

    const calls: Array<{ url: string; body: string | undefined }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({ url, body: typeof init?.body === 'string' ? init.body : undefined });
      return new Response('{}', { status: 200 });
    };

    const { app, headers } = await setupAuthedApp({
      dbRuntime,
      appSecret: 'webhook-test-secret-001',
      fetchFn: mockFetch,
    });

    // 未配置任何 URL → provider none。
    await saveProbeConfig(dbRuntime, ProbeConfigSchema.parse({}));
    const noneRes = await app.request('/api/settings/probe/test-webhook', {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    expect(await noneRes.json()).toMatchObject({ ok: false, provider: 'none' });

    // Telegram 缺 chat_id → ok:false + 错误说明。
    const tgMissing = await app.request('/api/settings/probe/test-webhook', {
      method: 'POST',
      headers,
      body: JSON.stringify({ webhookUrl: 'https://api.telegram.org/bot123:abc/sendMessage' }),
    });
    expect(await tgMissing.json()).toMatchObject({
      ok: false,
      provider: 'telegram',
    });

    // Telegram 带 chat_id → POST body 携带 chat_id + text，kind='test' 不写冷却。
    const tgOk = await app.request('/api/settings/probe/test-webhook', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        webhookUrl: 'https://api.telegram.org/bot123:abc/sendMessage?chat_id=42',
      }),
    });
    expect(await tgOk.json()).toMatchObject({ ok: true, provider: 'telegram', status: 200 });
    const tgCall = calls.find((c) => c.url.includes('api.telegram.org'));
    expect(tgCall).toBeDefined();
    const tgBody = JSON.parse(tgCall?.body ?? '{}') as { chat_id: string; text: string };
    expect(tgBody.chat_id).toBe('42');
    expect(tgBody.text).toContain('测试告警');

    // Bark（host 含 day.app）→ 标题/正文进路径。
    const barkRes = await app.request('/api/settings/probe/test-webhook', {
      method: 'POST',
      headers,
      body: JSON.stringify({ webhookUrl: 'https://api.day.app/secret-key' }),
    });
    expect(await barkRes.json()).toMatchObject({ ok: true, provider: 'bark', status: 200 });
    expect(calls.some((c) => c.url.startsWith('https://api.day.app/secret-key/'))).toBe(true);

    // 通用 Webhook → POST JSON 事件体。
    const genericRes = await app.request('/api/settings/probe/test-webhook', {
      method: 'POST',
      headers,
      body: JSON.stringify({ webhookUrl: 'https://hooks.example.com/subdeck' }),
    });
    expect(await genericRes.json()).toMatchObject({ ok: true, provider: 'generic', status: 200 });
    const genericCall = calls.find((c) => c.url === 'https://hooks.example.com/subdeck');
    const genericEvent = JSON.parse(genericCall?.body ?? '{}') as AlertEvent;
    expect(genericEvent).toMatchObject({ kind: 'test', key: 'test' });

    // 测试告警不写冷却状态。
    expect(await getAlertCooldownState(dbRuntime)).toEqual({});
  });
});

describe('P2-B alert providers & evaluation', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it('resolveAlertProvider maps telegram / bark / generic / none', () => {
    expect(resolveAlertProvider(undefined)).toBe('none');
    expect(resolveAlertProvider('not a url')).toBe('none');
    expect(resolveAlertProvider('https://api.telegram.org/botX/sendMessage?chat_id=1')).toBe(
      'telegram',
    );
    expect(resolveAlertProvider('https://api.day.app/key')).toBe('bark');
    expect(resolveAlertProvider('https://hooks.example.com/subdeck')).toBe('generic');
  });

  it('sendAlertToProvider returns ok:false without throwing on transport errors', async () => {
    const failingFetch: typeof fetch = async () => {
      throw new Error('boom');
    };
    const event: AlertEvent = {
      kind: 'test',
      key: 'test',
      title: 'T',
      message: 'M',
      firedAt: Date.now(),
    };
    const res = await sendAlertToProvider(failingFetch, 'https://hooks.example.com/x', event);
    expect(res).toMatchObject({ ok: false, provider: 'generic', error: 'boom' });
  });

  it('evaluates subscription_expiring & traffic_threshold candidates from enabled sources', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());

    const nowSec = Math.floor(Date.now() / 1000);
    await insertSource(
      dbRuntime,
      sourceInsert('s-expired', {
        userinfoExpire: nowSec - 2 * 86400,
        userinfoUpload: 0,
        userinfoDownload: 0,
        userinfoTotal: 1000,
      }),
    );
    await insertSource(
      dbRuntime,
      sourceInsert('s-expiring-soon', {
        userinfoExpire: nowSec + 2 * 86400,
      }),
    );
    await insertSource(
      dbRuntime,
      sourceInsert('s-traffic-high', {
        userinfoUpload: 50,
        userinfoDownload: 45,
        userinfoTotal: 100,
      }),
    );
    await insertSource(
      dbRuntime,
      sourceInsert('s-traffic-low', {
        userinfoUpload: 20,
        userinfoDownload: 20,
        userinfoTotal: 100,
      }),
    );
    // 未启用的订阅不评估。
    await insertSource(
      dbRuntime,
      sourceInsert('s-disabled', { enabled: 0, userinfoExpire: nowSec - 86400 }),
    );

    // 候选评估只看阈值，不要求已配置 webhook；但 evaluateAlertCandidates 顶层有
    // `alertWebhookUrl` 短路，需先保存配置才能产出候选。
    await saveProbeConfig(
      dbRuntime,
      ProbeConfigSchema.parse({ alertWebhookUrl: 'https://api.day.app/eval-test' }),
    );

    const deps: AppDeps = { dbRuntime, appSecret: 'eval-secret-0000000001', runtime: 'node' };
    const events = await evaluateAlertCandidates(deps, await getProbeConfig(dbRuntime), Date.now());

    const keys = events.map((e) => e.key);
    expect(keys).toContain('subscription_expiring:s-expired');
    expect(keys).toContain('subscription_expiring:s-expiring-soon');
    expect(keys).toContain('traffic_threshold:s-traffic-high');
    expect(keys).not.toContain('traffic_threshold:s-traffic-low');
    expect(keys).not.toContain('subscription_expiring:s-disabled');

    const expiredEvent = events.find((e) => e.key === 'subscription_expiring:s-expired');
    expect(expiredEvent?.message).toContain('已过期');
  });

  it('24h cooldown suppresses the second dispatch; failed sends do not update cooldown', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());

    const nowSec = Math.floor(Date.now() / 1000);
    await insertSource(dbRuntime, sourceInsert('s-cool', { userinfoExpire: nowSec - 86400 }));

    const deps: AppDeps = { dbRuntime, appSecret: 'cool-secret-00000000001', runtime: 'node' };
    await saveProbeConfig(
      dbRuntime,
      ProbeConfigSchema.parse({ alertWebhookUrl: 'https://api.day.app/abc' }),
    );

    let sent = 0;
    const okFetch: typeof fetch = async () => {
      sent += 1;
      return new Response('{}', { status: 200 });
    };
    const depsOk: AppDeps = { ...deps, fetchFn: okFetch };

    await evaluateAndDispatchAlerts(depsOk, 'subscription_sync');
    expect(sent).toBe(1);
    expect(await getAlertCooldownState(dbRuntime)).toMatchObject({
      'subscription_expiring:s-cool': expect.any(Number),
    });

    // 冷却窗口内第二次触发：不再发送。
    await evaluateAndDispatchAlerts(depsOk, 'subscription_sync');
    expect(sent).toBe(1);

    // 失败的发送不写冷却：换失败通道后（新 key），第二次触发会再次尝试。
    await saveProbeConfig(
      dbRuntime,
      ProbeConfigSchema.parse({ alertWebhookUrl: 'https://hooks.example.com/fail' }),
    );
    await insertSource(dbRuntime, sourceInsert('s-fail', { userinfoExpire: nowSec - 86400 }));
    let failSent = 0;
    const failFetch: typeof fetch = async () => {
      failSent += 1;
      return new Response('nope', { status: 500 });
    };
    const depsFail: AppDeps = { ...deps, fetchFn: failFetch };
    await evaluateAndDispatchAlerts(depsFail, 'subscription_sync');
    await evaluateAndDispatchAlerts(depsFail, 'subscription_sync');
    expect(failSent).toBe(2);
    const state = await getAlertCooldownState(dbRuntime);
    expect(state['traffic_threshold:s-fail']).toBeUndefined();
    expect(state['subscription_expiring:s-fail']).toBeUndefined();
  });

  it('golden_nodes_degraded: primary profile pool with < minSurvivingNodes native-IP survivors fires; cold pools and healthy pools do not', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());
    await seedBuiltinTemplates(dbRuntime);

    const deps: AppDeps = { dbRuntime, appSecret: 'golden-secret-0000001', runtime: 'node' };
    const { app, headers } = await setupAuthedApp(deps);
    await app.request('/api/manual-nodes/import-uri', {
      method: 'POST',
      headers,
      body: JSON.stringify({ input: MANUAL_NODE_URI }),
    });

    const templates = await listTemplatesBuiltinFirst(dbRuntime);
    const templateId = templates[0]?.id;
    expect(templateId).toBeDefined();

    const baseProfile = {
      templateId: templateId ?? '',
      name: '主力',
      sourceIdsJson: '[]',
      includeAllManualNodes: 1,
      manualNodeIdsJson: '[]',
      tokenHash: 'golden-hash',
      tokenEnc: 'golden-enc',
      tokenPrefix: 'golden',
      enabled: 1,
      lastAccessAt: Date.now(),
      createdAt: 1,
      updatedAt: 1,
    };
    await insertProfile(dbRuntime, { ...baseProfile, id: 'p-degraded' });
    await insertProfile(dbRuntime, {
      ...baseProfile,
      id: 'p-healthy',
      tokenHash: 'healthy-hash',
      tokenEnc: 'healthy-enc',
      tokenPrefix: 'healthy',
    });
    await insertProfile(dbRuntime, {
      ...baseProfile,
      id: 'p-cold',
      tokenHash: 'cold-hash',
      tokenEnc: 'cold-enc',
      tokenPrefix: 'cold',
    });

    // 与生产同路径解析主力池 → 得到 dedupKey，再按场景播种体检数据。
    const gathered = await gatherNodesForCompile(deps, {
      sourceIds: [],
      includeAllManualNodes: true,
      manualNodeIds: [],
    });
    const targets = dedupeProbeTargets(gathered.nodes);
    expect(targets.length).toBeGreaterThan(0);
    const dedupKey = targets[0]?.dedupKey ?? '';

    // 池内仅 1 个黄金节点：minSurvivingNodes=2 → 各主力 Profile 均触发；阈值 1 → 均不触发。
    await upsertNodeHealthBatch(dbRuntime, [makeHealth(dedupKey, true)]);

    await saveProbeConfig(
      dbRuntime,
      ProbeConfigSchema.parse({ alertWebhookUrl: 'https://api.day.app/abc' }),
    );

    const events = await evaluateAlertCandidates(deps, await getProbeConfig(dbRuntime), Date.now());
    const degraded = events.find((e) => e.key === 'golden_nodes_degraded:p-degraded');
    expect(degraded).toBeDefined();
    expect(degraded?.kind).toBe('golden_nodes_degraded');
    expect(degraded?.message).toContain('1');

    await saveProbeConfig(
      dbRuntime,
      ProbeConfigSchema.parse({ alertWebhookUrl: 'https://api.day.app/abc', minSurvivingNodes: 1 }),
    );
    const healthyEvents = await evaluateAlertCandidates(
      deps,
      await getProbeConfig(dbRuntime),
      Date.now(),
    );
    expect(healthyEvents.find((e) => e.kind === 'golden_nodes_degraded')).toBeUndefined();

    // 冷启动保护：清空体检数据后不评估。
    await dbRuntime.db.delete(nodeHealth);
    const coldEvents = await evaluateAlertCandidates(
      deps,
      await getProbeConfig(dbRuntime),
      Date.now(),
    );
    expect(coldEvents.find((e) => e.kind === 'golden_nodes_degraded')).toBeUndefined();
  });

  it('runScheduledSourceSync syncs only due enabled subscription sources and skips fresh/disabled ones', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());
    const appSecret = 'scheduled-sync-secret-0001';
    const now = 1_750_000_000_000;

    const dueUrlEnc = await encryptAesGcm('https://sub.example.com/due', appSecret);
    const freshUrlEnc = await encryptAesGcm('https://sub.example.com/fresh', appSecret);
    const disabledUrlEnc = await encryptAesGcm('https://sub.example.com/disabled', appSecret);

    await dbRuntime.runBatch([
      insertSource(
        dbRuntime,
        sourceInsert('s-due', {
          urlEnc: dueUrlEnc,
          syncIntervalMin: 60,
          lastSyncAt: now - 61 * 60_000,
        }),
      ),
      insertSource(
        dbRuntime,
        sourceInsert('s-never', {
          urlEnc: dueUrlEnc,
          syncIntervalMin: 60,
          lastSyncAt: null,
        }),
      ),
      insertSource(
        dbRuntime,
        sourceInsert('s-fresh', {
          urlEnc: freshUrlEnc,
          syncIntervalMin: 60,
          lastSyncAt: now - 10 * 60_000,
        }),
      ),
      insertSource(
        dbRuntime,
        sourceInsert('s-disabled', {
          urlEnc: disabledUrlEnc,
          enabled: 0,
          syncIntervalMin: 60,
          lastSyncAt: null,
        }),
      ),
      insertSource(
        dbRuntime,
        sourceInsert('s-manual-col', {
          kind: 'manual_collection',
          syncIntervalMin: 60,
          lastSyncAt: null,
        }),
      ),
    ]);

    const requestedUrls: string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);
      return new Response(MANUAL_NODE_URI, { status: 200 });
    };

    const summary = await runScheduledSourceSync({ dbRuntime, appSecret, fetchFn }, now);
    expect(summary).toEqual({ checked: 3, due: 2, synced: 2, failed: 0 });
    expect(requestedUrls).toHaveLength(2);
    expect(requestedUrls.every((u) => u === 'https://sub.example.com/due')).toBe(true);
  });
});
