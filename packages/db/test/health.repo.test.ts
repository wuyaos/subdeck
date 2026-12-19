import type { NodeHealthDto } from '@subdeck/shared/models';
import { afterEach, describe, expect, it } from 'vitest';
import type { DbRuntime } from '../src';
import { loadNodeHealthMap, SubDeckStore, upsertNodeHealth, upsertNodeHealthBatch } from '../src';
import { createLocalDbRuntime } from '../src/adapter-local';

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

async function scoreOf(rt: DbRuntime, dedupKey: string): Promise<number> {
  const dto = (await loadNodeHealthMap(rt)).get(dedupKey);
  expect(dto).toBeDefined();
  return dto?.uptimeScore ?? -1;
}

describe('health.repo — uptime score EMA', () => {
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

  it('keeps the DTO value on first insert, then blends in place on conflict (single upsert)', async () => {
    const rt = open();

    // 首次插入：保持 DTO 值 —— 活节点 100。
    await upsertNodeHealth(rt, health('k', { alive: true, uptimeScore: 100, checkedAt: 1 }));
    expect(await scoreOf(rt, 'k')).toBe(100);

    // 冲突：DTO 传入的 uptimeScore 被忽略，采用原地 EMA round(old*0.8 + alive?20:0)。
    await upsertNodeHealth(rt, health('k', { alive: true, uptimeScore: 55, checkedAt: 2 }));
    expect(await scoreOf(rt, 'k')).toBe(100); // round(100*0.8 + 20)

    await upsertNodeHealth(rt, health('k', { alive: false, checkedAt: 3 }));
    expect(await scoreOf(rt, 'k')).toBe(80); // round(100*0.8 + 0)

    await upsertNodeHealth(rt, health('k', { alive: false, checkedAt: 4 }));
    expect(await scoreOf(rt, 'k')).toBe(64); // round(80*0.8)

    await upsertNodeHealth(rt, health('k', { alive: true, checkedAt: 5 }));
    expect(await scoreOf(rt, 'k')).toBe(71); // round(64*0.8 + 20) = round(71.2)
  });

  it('a dead node starts at 0 and recovers 20 → 36 → 49 → 59 on consecutive alives', async () => {
    const rt = open();
    await upsertNodeHealth(rt, health('d', { alive: false, uptimeScore: 0, checkedAt: 1 }));
    expect(await scoreOf(rt, 'd')).toBe(0);

    await upsertNodeHealth(rt, health('d', { alive: true, checkedAt: 2 }));
    expect(await scoreOf(rt, 'd')).toBe(20);

    await upsertNodeHealth(rt, health('d', { alive: true, checkedAt: 3 }));
    expect(await scoreOf(rt, 'd')).toBe(36); // round(20*0.8 + 20)

    await upsertNodeHealth(rt, health('d', { alive: true, checkedAt: 4 }));
    expect(await scoreOf(rt, 'd')).toBe(49); // round(36*0.8 + 20) = round(48.8)

    await upsertNodeHealth(rt, health('d', { alive: true, checkedAt: 5 }));
    expect(await scoreOf(rt, 'd')).toBe(59); // round(49*0.8 + 20) = round(59.2)
  });

  it('upsertNodeHealthBatch blends with the same EMA as the single upsert', async () => {
    const rt = open();
    await upsertNodeHealthBatch(rt, [health('b', { alive: true, checkedAt: 1 })]);
    expect(await scoreOf(rt, 'b')).toBe(100);

    // 全死批次会被脏写守卫拦截，此处用 allowDirtyWrite 专注验证 EMA 本身。
    await upsertNodeHealthBatch(rt, [health('b', { alive: false, checkedAt: 2 })], {
      allowDirtyWrite: true,
    });
    expect(await scoreOf(rt, 'b')).toBe(80);

    await upsertNodeHealthBatch(
      rt,
      [
        health('b', { alive: false, checkedAt: 3 }),
        health('c', { alive: false, uptimeScore: 0, checkedAt: 3 }),
      ],
      { allowDirtyWrite: true },
    );
    expect(await scoreOf(rt, 'b')).toBe(64);
    expect(await scoreOf(rt, 'c')).toBe(0);
  });

  it('SubDeckStore exposes the same batch behavior through the facade', async () => {
    const rt = open();
    const store = new SubDeckStore(rt);
    await store.health.upsertNodeHealthBatch([health('f', { alive: true, checkedAt: 1 })]);
    await store.health.upsertNodeHealthBatch([health('f', { alive: false, checkedAt: 2 })], {
      allowDirtyWrite: true,
    });
    expect(await scoreOf(rt, 'f')).toBe(80);
  });
});

describe('health.repo — circuit breaker & TD-EWMA latency', () => {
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

  it('keeps alive=true on single failure and opens circuit breaker on consecutive threshold', async () => {
    const rt = open();
    await upsertNodeHealth(rt, health('cb', { alive: true, latencyMs: 100, checkedAt: 1_000 }));

    // 1st failure (< threshold 2): alive stays true, consecutiveFailures=1, circuitOpenSince=null
    await upsertNodeHealth(rt, health('cb', { alive: false, latencyMs: null, checkedAt: 2_000 }));
    const afterOne = (await loadNodeHealthMap(rt)).get('cb');
    expect(afterOne?.alive).toBe(true);
    expect(afterOne?.consecutiveFailures).toBe(1);
    expect(afterOne?.circuitOpenSince).toBeNull();
    expect(afterOne?.ewmaLatencyMs).toBe(100);

    // 2nd consecutive failure (>= threshold 2): circuit opens, alive becomes false
    await upsertNodeHealth(rt, health('cb', { alive: false, latencyMs: null, checkedAt: 3_000 }));
    const afterTwo = (await loadNodeHealthMap(rt)).get('cb');
    expect(afterTwo?.alive).toBe(false);
    expect(afterTwo?.consecutiveFailures).toBe(2);
    expect(afterTwo?.circuitOpenSince).toBe(3_000);

    // Single success resets circuit breaker and updates TD-EWMA latency
    // dt = 3_600_000 (equals decayWindowMs) => alpha = 0.5 => round(100 + (200 - 100) * 0.5) = 150
    await upsertNodeHealth(
      rt,
      health('cb', { alive: true, latencyMs: 200, checkedAt: 1_000 + 3_600_000 }),
    );
    const recovered = (await loadNodeHealthMap(rt)).get('cb');
    expect(recovered?.alive).toBe(true);
    expect(recovered?.consecutiveFailures).toBe(0);
    expect(recovered?.circuitOpenSince).toBeNull();
    expect(recovered?.ewmaLatencyMs).toBe(150);
    expect(recovered?.lastLatencyAt).toBe(1_000 + 3_600_000);
  });
});

describe('health.repo — monotonic lastLatencyAt on out-of-order write', () => {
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

  it('never regresses lastLatencyAt when an older checkedAt arrives late', async () => {
    const rt = open();
    await upsertNodeHealth(rt, health('mono', { alive: true, latencyMs: 120, checkedAt: 5_000 }));
    await upsertNodeHealth(rt, health('mono', { alive: true, latencyMs: 300, checkedAt: 2_000 }));
    const row = (await loadNodeHealthMap(rt)).get('mono');
    expect(row?.lastLatencyAt).toBe(5_000);
    expect(row?.ewmaLatencyMs).toBe(120);
  });
});
