import { beforeEach, describe, expect, it, vi } from 'vitest';

// Deterministic node:net fake: every two bind attempts return the same port
// (60000 + floor(n/2)), so the active-set collision guard has to redraw.
vi.mock('node:net', () => {
  let draw = 0;
  const srv = () => ({
    once: () => undefined,
    on: () => undefined,
    listen: (_port: number, _host: string, cb: () => void) => {
      queueMicrotask(cb);
    },
    address: () => ({ port: 60000 + Math.floor(draw++ / 2) }),
    close: (cb: () => void) => {
      queueMicrotask(cb);
    },
  });
  return { createServer: srv };
});

import {
  allocateFreePorts,
  releasePorts,
  snapshotActivePorts,
} from '../src/probe/core-runner/port-allocator';

describe('port-allocator', () => {
  beforeEach(() => {
    releasePorts(snapshotActivePorts());
  });

  it('活跃集合未释放时不重复分配（碰撞重抽）；释放后归还端口', async () => {
    const a = await allocateFreePorts(2);
    // 第一次抽到 60000 后，同端口重抽被活跃守卫拒绝 → 落到 60001
    expect(a).toEqual([60000, 60001]);
    const b = await allocateFreePorts(2);
    expect(b).toEqual([60002, 60003]);
    expect(a.some((p) => b.includes(p))).toBe(false);
    expect(new Set(snapshotActivePorts())).toEqual(new Set([...a, ...b]));
    releasePorts(a);
    expect(snapshotActivePorts()).toEqual(b);
    releasePorts(b);
    expect(snapshotActivePorts()).toHaveLength(0);
  });

  it('并发分配互不相交', async () => {
    const [x, y] = await Promise.all([allocateFreePorts(2), allocateFreePorts(2)]);
    expect(x).toHaveLength(2);
    expect(y).toHaveLength(2);
    for (const p of x) expect(y).not.toContain(p);
    expect(new Set(snapshotActivePorts())).toEqual(new Set([...x, ...y]));
    releasePorts([...x, ...y]);
    expect(snapshotActivePorts()).toHaveLength(0);
  });
});
