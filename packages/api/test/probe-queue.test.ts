import { describe, expect, it } from 'vitest';
import { ProbeQueue } from '../src/services/probes/queue';

describe('ProbeQueue — dual-priority, anti-starvation, dedup & isolated abort', () => {
  it('runs high-priority tasks first and prevents normal-queue starvation', async () => {
    const queue = new ProbeQueue({ maxConcurrency: 1, highStreakLimit: 2 });
    const order: string[] = [];

    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const p0 = queue.enqueue('gate', 'high', async () => {
      await gate;
      order.push('gate');
      return 'gate';
    });

    const pNormal1 = queue.enqueue('n1', 'normal', async () => {
      order.push('n1');
      return 'n1';
    });
    const pHigh1 = queue.enqueue('h1', 'high', async () => {
      order.push('h1');
      return 'h1';
    });
    const pHigh2 = queue.enqueue('h2', 'high', async () => {
      order.push('h2');
      return 'h2';
    });
    const pHigh3 = queue.enqueue('h3', 'high', async () => {
      order.push('h3');
      return 'h3';
    });

    releaseFirst();
    await Promise.all([p0, pNormal1, pHigh1, pHigh2, pHigh3]);

    // After 'gate', highStreakLimit=2 runs h1, h2, then yields to n1 before h3.
    expect(order).toEqual(['gate', 'h1', 'h2', 'n1', 'h3']);
  });

  it('deduplicates by key, promotes normal->high, and isolates caller abort', async () => {
    const queue = new ProbeQueue({ maxConcurrency: 1 });
    let runCount = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const ac = new AbortController();
    const sharedA = queue.enqueue(
      'node-1',
      'normal',
      async () => {
        runCount += 1;
        await gate;
        return 'ok';
      },
      ac.signal,
    );
    const sharedB = queue.enqueue('node-1', 'high', async () => {
      runCount += 1;
      return 'should-not-run';
    });

    ac.abort(new Error('client-disconnected'));
    await expect(sharedA).rejects.toThrow('client-disconnected');

    release();
    await expect(sharedB).resolves.toBe('ok');
    expect(runCount).toBe(1);
  });
});

describe('ProbeQueue — maxQueueSize guard', () => {
  it('rejects new tasks when pending queue reaches maxQueueSize', async () => {
    const queue = new ProbeQueue({ maxConcurrency: 1, maxQueueSize: 1 });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const p1 = queue.enqueue('k1', 'high', async () => {
      await gate;
      return 1;
    });
    const p2 = queue.enqueue('k2', 'normal', async () => 2);
    await expect(queue.enqueue('k3', 'normal', async () => 3)).rejects.toThrow(/Probe queue full/);

    release();
    await expect(p1).resolves.toBe(1);
    await expect(p2).resolves.toBe(2);
  });
});
