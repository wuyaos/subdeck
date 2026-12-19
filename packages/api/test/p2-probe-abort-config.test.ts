import { saveProbeConfig, seedBuiltinTemplates } from '@subdeck/db';
import { createLocalDbRuntime } from '@subdeck/db/local';
import { ProbeConfigSchema } from '@subdeck/shared';
import type { NodeHealthDto } from '@subdeck/shared/models';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type AppDeps,
  createApp,
  loadNodeHealthMap,
  type ProbeAdapter,
  type ProbeRunExecutionInput,
  runScheduledHealthProbe,
} from '../src';

function extractCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0] ?? '';
}

function makeHealth(dedupKey: string, alive: boolean): NodeHealthDto {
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
  };
}

const MANUAL_NODE_URI = 'ss://YWVzLTEyOC1nY206bXlwYXNz@jp.example.com:8443#%E6%97%A5%E6%9C%AC%2001';

async function setupAppWithManualNode(
  deps: Partial<AppDeps> & Pick<AppDeps, 'dbRuntime' | 'appSecret'>,
) {
  const app = createApp({ runtime: 'node', ...deps } as AppDeps);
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
    body: JSON.stringify({ input: MANUAL_NODE_URI }),
  });
  return { app, headers };
}

describe('P2-B probe abort, persisted config & scheduled red lines', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it('POST /api/probes/abort returns ok:true aborted:false when no run is active', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());
    await seedBuiltinTemplates(dbRuntime);
    const { app, headers } = await setupAppWithManualNode({
      dbRuntime,
      appSecret: 'abort-idle-secret-0001',
    });

    const res = await app.request('/api/probes/abort', { method: 'POST', headers });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, aborted: false });
  });

  it('explicit abort (C1): persists partial results, done frame carries aborted:true, probe lock is released', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());
    await seedBuiltinTemplates(dbRuntime);

    let runProbeStarted!: () => void;
    const startedPromise = new Promise<void>((r) => {
      runProbeStarted = r;
    });

    const mockAdapter: ProbeAdapter = {
      getStatus: () => ({ available: true, corePath: '/usr/local/bin/mihomo' }),
      // 契约 C1：显式中止后以“已收集结果”正常 resolve（不 reject）。
      async runProbe(input) {
        runProbeStarted();
        await new Promise<void>((resolve) => {
          input.signal?.addEventListener('abort', () => resolve());
        });
        return [
          makeHealth(input.nodes[0]?.dedupKey ?? 'n0', true),
          makeHealth('n0-phantom-dead', false),
        ];
      },
    };

    const { app, headers } = await setupAppWithManualNode({
      dbRuntime,
      appSecret: 'abort-run-secret-000002',
      probeAdapter: mockAdapter,
    });

    const runRes = await app.request('/api/probes/run', {
      method: 'POST',
      headers,
      body: JSON.stringify({ includeManualNodes: true }),
    });
    expect(runRes.status).toBe(200);
    const bodyPromise = runRes.text();
    await startedPromise;

    const abortRes = await app.request('/api/probes/abort', { method: 'POST', headers });
    expect(abortRes.status).toBe(200);
    expect(await abortRes.json()).toEqual({ ok: true, aborted: true });

    const sseBody = await bodyPromise;
    const doneLine = sseBody
      .split('\n')
      .find((l) => l.startsWith('data: ') && l.includes('"aborted":true'));
    expect(doneLine).toBeDefined();
    const doneFrame = JSON.parse((doneLine ?? '').slice('data: '.length)) as {
      total: number;
      alive: number;
      skippedDirtyWrite: boolean;
      aborted: boolean;
    };
    expect(doneFrame).toMatchObject({
      total: 2,
      alive: 1,
      skippedDirtyWrite: false,
      aborted: true,
    });

    // 部分结果已落库（活节点 + 死节点两行）。
    const healthMap = await loadNodeHealthMap(dbRuntime);
    expect(healthMap.size).toBe(2);
    expect(healthMap.get('n0-phantom-dead')?.alive).toBe(false);

    // 锁已释放：plugins 端点 running:false，再次 abort 无活动任务。
    const pluginsRes = await app.request('/api/probes/plugins', { headers });
    expect(((await pluginsRes.json()) as { running: boolean }).running).toBe(false);
    const abortAgain = await app.request('/api/probes/abort', { method: 'POST', headers });
    expect(await abortAgain.json()).toEqual({ ok: true, aborted: false });
  });

  it('manual run without pluginIds defaults to ProbeConfig.enabledPlugins', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());
    await seedBuiltinTemplates(dbRuntime);
    await saveProbeConfig(dbRuntime, ProbeConfigSchema.parse({ enabledPlugins: ['openai'] }));

    const captured: ProbeRunExecutionInput[] = [];
    const mockAdapter: ProbeAdapter = {
      getStatus: () => ({ available: true, corePath: '/usr/local/bin/mihomo' }),
      async runProbe(input) {
        captured.push(input);
        return input.nodes.map((n) => makeHealth(n.dedupKey, true));
      },
    };

    const { app, headers } = await setupAppWithManualNode({
      dbRuntime,
      appSecret: 'default-plugins-secret-01',
      probeAdapter: mockAdapter,
    });

    const runRes = await app.request('/api/probes/run', {
      method: 'POST',
      headers,
      body: JSON.stringify({ includeManualNodes: true }),
    });
    expect(runRes.status).toBe(200);
    await runRes.text();
    expect(captured).toHaveLength(1);
    expect(captured[0]?.pluginIds).toEqual(['openai']);
  });

  it('runScheduledHealthProbe is config-driven and speedTest is hard-coded false (red line)', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());
    await seedBuiltinTemplates(dbRuntime);
    await saveProbeConfig(
      dbRuntime,
      ProbeConfigSchema.parse({
        enabled: true,
        concurrency: 5,
        timeoutMs: 4444,
        // 目录维度：openai→ai, netflix→streaming, cf_trace→cf_geo。
        enabledPlugins: ['openai', 'netflix', 'cf_trace'],
        dimensions: ['ai', 'streaming'],
      }),
    );

    const captured: ProbeRunExecutionInput[] = [];
    const mockAdapter: ProbeAdapter = {
      getStatus: () => ({ available: true, corePath: '/usr/local/bin/mihomo' }),
      async runProbe(input) {
        captured.push(input);
        return input.nodes.map((n) => makeHealth(n.dedupKey, true));
      },
    };
    const deps: AppDeps = {
      dbRuntime,
      appSecret: 'sched-config-secret-001',
      runtime: 'node',
      probeAdapter: mockAdapter,
    };
    const { app, headers } = await setupAppWithManualNode(deps);
    void app;
    void headers;

    const summary = await runScheduledHealthProbe(deps);
    expect(summary).toMatchObject({ total: 1, alive: 1, skippedDirtyWrite: false });

    expect(captured).toHaveLength(1);
    // 红线：任何配置都不能在定时任务中开启带宽测速。
    expect(captured[0]?.speedTest).toBe(false);
    expect(captured[0]?.speedTestDownloadMb).toBe(5);
    expect(captured[0]?.concurrency).toBe(5);
    expect(captured[0]?.timeoutMs).toBe(4444);
    // dimensions=['ai','streaming'] 过滤掉 cf_geo 维度的 cf_trace。
    expect(captured[0]?.pluginIds).toEqual(['openai', 'netflix']);
  });

  it('runScheduledHealthProbe skips when persisted config is disabled', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());
    await seedBuiltinTemplates(dbRuntime);
    await saveProbeConfig(dbRuntime, ProbeConfigSchema.parse({ enabled: false }));

    let called = 0;
    const mockAdapter: ProbeAdapter = {
      getStatus: () => ({ available: true, corePath: '/usr/local/bin/mihomo' }),
      async runProbe(input) {
        called += 1;
        return input.nodes.map((n) => makeHealth(n.dedupKey, true));
      },
    };
    const deps: AppDeps = {
      dbRuntime,
      appSecret: 'sched-disabled-secret-1',
      runtime: 'node',
      probeAdapter: mockAdapter,
    };
    await setupAppWithManualNode(deps);

    const summary = await runScheduledHealthProbe(deps);
    expect(summary.skippedDisabled).toBe(true);
    expect(called).toBe(0);
  });

  it('explicit abort with >=10 dead results reports skippedDirtyWrite:true and written:0 in done frame', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => dbRuntime.close?.());
    await seedBuiltinTemplates(dbRuntime);

    let runProbeStarted!: () => void;
    const startedPromise = new Promise<void>((r) => {
      runProbeStarted = r;
    });

    const mockAdapter: ProbeAdapter = {
      getStatus: () => ({ available: true, corePath: '/usr/local/bin/mihomo' }),
      async runProbe(input) {
        runProbeStarted();
        await new Promise<void>((resolve) => {
          input.signal?.addEventListener('abort', () => resolve());
        });
        return Array.from({ length: 12 }, (_, idx) => makeHealth(`dead-${idx}`, false));
      },
    };

    const { app, headers } = await setupAppWithManualNode({
      dbRuntime,
      appSecret: 'abort-dirty-secret-0001',
      probeAdapter: mockAdapter,
    });

    const runRes = await app.request('/api/probes/run', {
      method: 'POST',
      headers,
      body: JSON.stringify({ includeManualNodes: true }),
    });
    expect(runRes.status).toBe(200);
    const bodyPromise = runRes.text();
    await startedPromise;

    const abortRes = await app.request('/api/probes/abort', { method: 'POST', headers });
    expect(abortRes.status).toBe(200);

    const sseBody = await bodyPromise;
    const doneLine = sseBody
      .split('\n')
      .find((l) => l.startsWith('data: ') && l.includes('"aborted":true'));
    expect(doneLine).toBeDefined();
    const doneFrame = JSON.parse((doneLine ?? '').slice('data: '.length)) as {
      total: number;
      alive: number;
      written: number;
      skippedDirtyWrite: boolean;
      aborted: boolean;
    };
    expect(doneFrame).toMatchObject({
      total: 12,
      alive: 0,
      written: 0,
      skippedDirtyWrite: true,
      aborted: true,
    });
  });
});
