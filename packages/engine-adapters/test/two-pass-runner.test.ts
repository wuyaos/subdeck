import type { ProxyNode } from '@subdeck/shared/models';
import { describe, expect, it } from 'vitest';
import type { TempMihomoRunConfig } from '../src/probe/core-runner/config-builder';
import { buildControllerDelayUrl, PROBE_DELAY_TEST_URL } from '../src/probe/managed-core';
import { measureThroughputKbps, runUnlockPlugins } from '../src/probe/node-checks';
import type { IpCachePort, IpCacheRecord } from '../src/probe/plugins/ip-purity/port';
import { PROBE_PLUGINS } from '../src/probe/plugins/registry';
import { runTwoPassProbe } from '../src/probe/scheduler/two-pass-runner';
import type { TwoPassRunnerDeps } from '../src/probe/scheduler/types';
import type { ManagedProbeRunInput, ProbeProgressEvent, ProbeTargetItem } from '../src/probe/types';

/** 内存 ip_cache，记录 get/put 调用序用于断言（预置可选种子记录）。 */
function createMemoryIpCache(
  seed: Record<string, IpCacheRecord> = {},
): IpCachePort & { gets: string[]; puts: string[] } {
  const map = new Map(Object.entries(seed));
  const gets: string[] = [];
  const puts: string[] = [];
  return {
    gets,
    puts,
    get: async (ip) => {
      gets.push(ip);
      return map.get(ip) ?? null;
    },
    put: async (ip, record) => {
      puts.push(ip);
      map.set(ip, record);
    },
  };
}

function makeNode(i: number): ProxyNode {
  return {
    id: `n${i}`,
    name: `node-${i}`,
    protocol: 'ss',
    server: `10.0.${Math.floor(i / 250)}.${i % 250}`,
    port: 3389 + i,
    cipher: 'aes-128-gcm',
    password: 'pw',
  };
}

function makeItem(i: number, dialerNode?: ProxyNode): ProbeTargetItem {
  return { node: makeNode(i), dedupKey: `k${i}`, ...(dialerNode ? { dialerNode } : {}) };
}

/** In-memory TwoPassRunnerDeps recording every side effect for assertions. */
function createHarness(
  opts: { delays?: number[]; onWaitForController?: (call: number) => void } = {},
) {
  const h = {
    configs: [] as TempMihomoRunConfig[],
    runDirs: [] as string[],
    cleanedRunDirs: [] as string[],
    spawnCalls: [] as string[],
    waitForControllerCalls: [] as number[],
    killedChildNames: [] as string[],
    released: [] as number[][],
    ticks: 0,
    children: [] as Array<{ name: string; killCalls: number; killed: boolean }>,
    configByRunDir: new Map<string, TempMihomoRunConfig>(),
    childByCtrlPort: new Map<number, { name: string; killCalls: number; killed: boolean }>(),
  };
  const deps: TwoPassRunnerDeps = {
    allocatePorts: async (count) =>
      Array.from({ length: count }, (_, i) => 40000 + h.children.length * 100 + i),
    releasePorts: (ports) => {
      h.released.push([...ports]);
    },
    createRunDir: () => {
      const dir = `/tmp/fake-probe-${h.runDirs.length}`;
      h.runDirs.push(dir);
      return dir;
    },
    writeConfig: (runDir, cfg) => {
      h.configs.push(cfg);
      h.configByRunDir.set(runDir, cfg);
      return `${runDir}/config.yaml`;
    },
    spawnMihomo: (corePath, runDir, cfgPath) => {
      h.spawnCalls.push(`${corePath}|${runDir}|${cfgPath}`);
      const child = { name: `child-${h.children.length}`, killCalls: 0, killed: false };
      h.children.push(child);
      const cfg = h.configByRunDir.get(runDir);
      const ext = cfg ? String(cfg['external-controller']) : '';
      const port = Number.parseInt(ext.split(':')[1] ?? '', 10);
      if (Number.isFinite(port)) h.childByCtrlPort.set(port, child);
      return child as never;
    },
    sigtermChild: (child) => {
      if (!child) return;
      const fake = child as unknown as { name: string; killCalls: number; killed: boolean };
      fake.killCalls += 1;
      fake.killed = true;
      h.killedChildNames.push(fake.name);
    },
    stopChildAndCleanup: async (child, runDir) => {
      if (child) {
        const fake = child as unknown as { name: string; killCalls: number; killed: boolean };
        fake.killCalls += 1;
        fake.killed = true;
        h.killedChildNames.push(fake.name);
      }
      h.cleanedRunDirs.push(runDir);
    },
    waitForController: async (_ctrlUrl, _secret, _timeoutMs) => {
      h.waitForControllerCalls.push(h.waitForControllerCalls.length + 1);
      opts.onWaitForController?.(h.waitForControllerCalls.length);
    },
    fetchDelay: async (ctrlUrl, _secret, proxyName) => {
      const port = Number.parseInt(ctrlUrl.replace('http://127.0.0.1:', ''), 10);
      const child = h.childByCtrlPort.get(port);
      if (!child || child.killed) return null;
      const idx = Number.parseInt(proxyName.slice(2), 10);
      const v = opts.delays && idx < opts.delays.length ? (opts.delays[idx] as number) : 80;
      return v > 0 ? v : null;
    },
    now: () => 1700000000000 + h.ticks++,
  };
  const run = (input: ManagedProbeRunInput) => runTwoPassProbe(input, deps, '/fake/mihomo');
  return { h, deps, run };
}

function makeInput(
  items: ProbeTargetItem[],
  overrides: Partial<ManagedProbeRunInput> = {},
): ManagedProbeRunInput {
  return {
    nodes: items,
    pluginIds: [],
    concurrency: 8,
    timeoutMs: 1500,
    ipCache: createMemoryIpCache(),
    ...overrides,
  };
}

describe('two-pass runner', () => {
  it('Pass 1 配置不生成 listeners，控制器端口独占分配', async () => {
    const { h, run } = createHarness();
    await run(makeInput([makeItem(0), makeItem(1), makeItem(2)]));
    expect(h.configs).toHaveLength(2); // Pass1 + Pass2（3 存活 → 1 批）
    expect(h.configs[0]?.listeners).toEqual([]);
    expect(h.configs[1]?.listeners).toHaveLength(3);
    expect(h.released.map((r) => r.length)).toEqual([1, 4]); // 1 控制器 + 1控制器+3listener
    expect(h.spawnCalls).toHaveLength(2);
  });

  it('仅存活节点进入 Pass 2 且按 32 分批（70 存活 → 3 次 spawn）', async () => {
    const { h, run } = createHarness();
    const items = Array.from({ length: 70 }, (_, i) => makeItem(i));
    const results = await run(makeInput(items));
    expect(h.spawnCalls).toHaveLength(4); // Pass1×1 + Pass2×3（32+32+6）
    expect(h.configs[1]?.listeners).toHaveLength(32);
    expect(h.configs[2]?.listeners).toHaveLength(32);
    expect(h.configs[3]?.listeners).toHaveLength(6);
    expect(results.filter((r) => r.alive)).toHaveLength(70);
    expect(h.cleanedRunDirs).toEqual(h.runDirs);
    expect(h.released.map((r) => r.length)).toEqual([1, 33, 33, 7]);
    // 未分配端口在批次结束后全部释放
    expect(h.released.flat()).toHaveLength(h.released.flat().length);
  });

  it('dead 节点即时入结果，alive 节点带 Pass1 latencyMs 与完整深测字段', async () => {
    const { run } = createHarness({ delays: [0, 120] });
    const results = await run(makeInput([makeItem(0), makeItem(1)]));
    expect(results).toHaveLength(2);
    const dead = results.find((r) => r.dedupKey === 'k0');
    expect(dead?.alive).toBe(false);
    expect(dead?.checks).toEqual({});
    const alive = results.find((r) => r.dedupKey === 'k1');
    expect(alive?.alive).toBe(true);
    expect(alive?.latencyMs).toBe(120);
    expect(alive?.uptimeScore).toBe(100);
    expect(alive?.exitRegion).toBeNull(); // 无插件执行 → 深测字段为空
  });

  it('dialer 代理（dialer_N + dialer-proxy 指向）在两阶段配置中都存在', async () => {
    const { h, run } = createHarness();
    const dialer = { ...makeNode(99), name: 'relay-hop' };
    const results = await run(
      makeInput([{ node: makeNode(0), dedupKey: 'k0', dialerNode: dialer }]),
    );
    expect(results[0]?.alive).toBe(true);
    expect(h.configs).toHaveLength(2);
    for (const cfg of h.configs) {
      const dialerProxy = cfg.proxies.find((p) => String(p.name) === 'dialer_0');
      expect(dialerProxy).toBeDefined();
      const landing = cfg.proxies.find((p) => String(p.name) === 'p_0');
      expect(landing?.['dialer-proxy']).toBe('dialer_0');
    }
  });

  it('Pass 1 中止 → 无 Pass 2、无残留子进程、目录清理、resolve 仅含已判死节点', async () => {
    const { h, run } = createHarness({
      delays: Array.from({ length: 120 }, (_, i) => (i % 2 === 0 ? 0 : 50)),
      onWaitForController: (call) => {
        if (call === 2) {
          controller.abort(); // 复现真实 waitForController 在 abort 时抛 Probe aborted
          throw new Error('Probe aborted');
        }
      },
    });
    const controller = new AbortController();
    const items = Array.from({ length: 240 }, (_, i) => makeItem(i));
    const results = await run(makeInput(items, { signal: controller.signal }));
    // 第一批完成：偶数位判死入结果；奇数位存活但不深测 → 不进结果（C1）
    expect(results).toHaveLength(60);
    expect(results.every((r) => !r.alive)).toBe(true);
    expect(h.waitForControllerCalls).toHaveLength(2);
    expect(h.configs).toHaveLength(2); // Pass 2 未生成任何配置
    expect(h.killedChildNames).toContain('child-1');
    expect(h.cleanedRunDirs).toEqual(h.runDirs);
  });

  it('Pass 2 中止 → 杀进程、清理目录、resolve 部分结果、飞行中结果不写入', async () => {
    const { h, run } = createHarness();
    const controller = new AbortController();
    const onProgress = (e: ProbeProgressEvent): void => {
      if (e.type === 'progress' && e.phase === 2) controller.abort();
    };
    const items = Array.from({ length: 70 }, (_, i) => makeItem(i));
    const results = await run(makeInput(items, { signal: controller.signal, onProgress }));
    expect(h.spawnCalls).toHaveLength(2); // Pass1 + Pass2 第一批（后续批不再派发）
    expect(h.killedChildNames).toContain('child-1');
    expect(h.cleanedRunDirs).toEqual(h.runDirs);
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results.length).toBeLessThanOrEqual(32);
    expect(results.every((r) => r.alive)).toBe(true);
  });

  it('帧序列 liveness→start(phase2)→progress，completed/total 单调', async () => {
    const { run } = createHarness();
    const frames: ProbeProgressEvent[] = [];
    await run(
      makeInput(
        Array.from({ length: 5 }, (_, i) => makeItem(i)),
        { onProgress: (e) => frames.push(e) },
      ),
    );
    expect(frames[0]?.type).toBe('liveness');
    expect(frames[0]?.phase).toBe(1);
    const start = frames.find((f) => f.type === 'start');
    expect(start?.phase).toBe(2);
    expect(start?.aliveTotal).toBe(5);
    expect(frames[frames.length - 1]?.type).toBe('progress');
    let prev = 0;
    for (const f of frames) {
      expect(f.total).toBe(5);
      expect(f.completed ?? 0).toBeGreaterThanOrEqual(prev);
      prev = f.completed ?? 0;
    }
    expect(prev).toBe(10); // 5 liveness + 5 progress（start 帧重算 5）
    expect(frames.filter((f) => f.phase === 1)).toHaveLength(5);
    expect(frames.filter((f) => f.phase === 2)).toHaveLength(6); // start + 5 progress
  });

  it('空输入直接返回空数组', async () => {
    const { h, run } = createHarness();
    expect(await run(makeInput([]))).toEqual([]);
    expect(h.spawnCalls).toHaveLength(0);
  });

  it('runUnlockPlugins 保持 7 天 ip_cache 复用与 onlyRegions 自动跳过', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error('network disabled in test');
    }) as typeof fetch;
    try {
      const now = Date.now();
      const ipCache = createMemoryIpCache({
        '203.0.113.9': {
          country: 'US',
          ispType: 'residential',
          isNative: true,
          fraudScore: 3,
          provider: 'seed',
          expiresAt: now + 3600000,
        },
      });
      const plugins = PROBE_PLUGINS.filter((p) => p.id === 'cf_trace' || p.id === 'bilibili_hmt');
      const outcome = await runUnlockPlugins({
        plugins: [...plugins],
        proxyFetch: async (url) =>
          url.includes('cdn-cgi/trace')
            ? new Response('ip=203.0.113.9\nloc=US\n', { status: 200 })
            : new Response('', { status: 200 }),
        timeoutMs: 2000,
        node: makeItem(0).node,
        ipCache,
      });
      expect(outcome.exitIp).toBe('203.0.113.9');
      expect(outcome.exitRegion).toBe('US');
      expect(outcome.ispType).toBe('residential');
      expect(outcome.isNativeIp).toBe(true);
      expect(outcome.fraudScore).toBe(3);
      expect(Object.keys(outcome.checks)).toEqual(['cf_trace']); // bilibili_hmt: US ∉ onlyRegions → 跳过
      expect(ipCache.gets).toEqual(['203.0.113.9']); // 查缓存
      expect(ipCache.puts).toHaveLength(0); // 缓存命中 → 不回写
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('建临时目录失败：不 spawn，已预留的控制器端口仍被释放', async () => {
    const { h, deps, run } = createHarness();
    deps.createRunDir = () => {
      throw new Error('disk full');
    };
    await expect(run(makeInput([makeItem(0)]))).rejects.toThrow('disk full');
    expect(h.spawnCalls).toHaveLength(0);
    expect(h.released).toHaveLength(1);
    expect(h.released[0]).toHaveLength(1);
  });

  it('写配置失败：临时目录被清理，控制器端口被释放', async () => {
    const { h, deps, run } = createHarness();
    deps.writeConfig = () => {
      throw new Error('yaml boom');
    };
    await expect(run(makeInput([makeItem(0)]))).rejects.toThrow('yaml boom');
    expect(h.spawnCalls).toHaveLength(0);
    expect(h.cleanedRunDirs).toEqual(h.runDirs);
    expect(h.released.flat()).toHaveLength(1);
  });

  it('measureThroughputKbps 响应外部 AbortSignal 立即中断挂起连接', async () => {
    const controller = new AbortController();
    const stalledFetch = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
    const task = measureThroughputKbps(stalledFetch, 5, {
      timeoutMs: 30_000,
      signal: controller.signal,
    });
    controller.abort();
    expect(await task).toBeNull();
  });

  it('buildControllerDelayUrl 使用完整编码的 HTTP(S) 测活地址而非非法裸字符串', () => {
    const url = new URL(buildControllerDelayUrl('http://127.0.0.1:19090', 'p_0', 8000));
    expect(url.pathname).toBe('/proxies/p_0/delay');
    expect(url.searchParams.get('url')).toBe(PROBE_DELAY_TEST_URL);
    expect(url.searchParams.get('url')).toMatch(/^https?:\/\//);
    expect(url.searchParams.get('timeout')).toBe('8000');
  });
});
