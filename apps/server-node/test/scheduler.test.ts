import { Cron } from 'croner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProbeScheduler, createSourceSyncScheduler } from '../src/scheduler';

/** 下一个整分钟边界的毫秒时间戳（本地时区）。 */
function nextMinuteBoundary(from: number): number {
  return (Math.floor(from / 60_000) + 1) * 60_000;
}

describe('server-node probe scheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('start schedules the persisted expression; apply re-schedules when the expression changes', () => {
    const runNow = vi.fn(async () => ({ total: 0, alive: 0, skippedDirtyWrite: false }));
    const scheduler = createProbeScheduler({
      runNow,
      isCoreAvailable: () => true,
    });

    expect(scheduler.isActive()).toBe(false);
    expect(scheduler.nextRunAt()).toBeNull();

    scheduler.start({ enabled: true, cron: '0 0 1 1 *', concurrency: 8, timeoutMs: 8000 } as never);
    expect(scheduler.isActive()).toBe(true);
    const januaryNext = scheduler.nextRunAt();
    expect(januaryNext).not.toBeNull();

    // 表达式未变：保留现有实例，nextRunAt 不被重置。
    const unchanged = scheduler.apply({
      enabled: true,
      cron: '0 0 1 1 *',
      concurrency: 8,
      timeoutMs: 8000,
    } as never);
    expect(unchanged.nextRunAt).toBe(januaryNext);

    // 表达式变化：停掉旧实例再新建（热更新），nextRunAt 随之改变。
    const changed = scheduler.apply({
      enabled: true,
      cron: '0 0 2 1 *',
      concurrency: 8,
      timeoutMs: 8000,
    } as never);
    expect(changed.nextRunAt).not.toBeNull();
    expect(changed.nextRunAt).not.toBe(januaryNext);
    expect(scheduler.isActive()).toBe(true);
  });

  it('apply with enabled=false stops the scheduler (nextRunAt null, isActive false)', () => {
    const scheduler = createProbeScheduler({
      runNow: async () => ({ total: 0, alive: 0, skippedDirtyWrite: false }),
      isCoreAvailable: () => true,
    });
    scheduler.start({ enabled: true, cron: '0 0 1 1 *' } as never);
    expect(scheduler.isActive()).toBe(true);

    const stopped = scheduler.apply({ enabled: false, cron: '0 0 1 1 *' } as never);
    expect(stopped.nextRunAt).toBeNull();
    expect(scheduler.isActive()).toBe(false);
    expect(scheduler.nextRunAt()).toBeNull();
  });

  it('does not schedule when the core is unavailable, and ignores invalid expressions', () => {
    const unavailable = createProbeScheduler({
      runNow: async () => ({ total: 0, alive: 0, skippedDirtyWrite: false }),
      isCoreAvailable: () => false,
    });
    unavailable.start({ enabled: true, cron: '0 0 1 1 *' } as never);
    expect(unavailable.isActive()).toBe(false);

    const available = createProbeScheduler({
      runNow: async () => ({ total: 0, alive: 0, skippedDirtyWrite: false }),
      isCoreAvailable: () => true,
    });
    const invalid = available.apply({ enabled: true, cron: 'definitely not a cron !!!' } as never);
    expect(invalid.nextRunAt).toBeNull();
    expect(available.isActive()).toBe(false);
  });

  it('stop() fully detaches the cron instance', () => {
    const scheduler = createProbeScheduler({
      runNow: async () => ({ total: 0, alive: 0, skippedDirtyWrite: false }),
      isCoreAvailable: () => true,
    });
    scheduler.start({ enabled: true, cron: '0 0 1 1 *' } as never);
    expect(scheduler.isActive()).toBe(true);
    scheduler.stop();
    expect(scheduler.isActive()).toBe(false);
    expect(scheduler.nextRunAt()).toBeNull();
  });

  it('fires runNow when the cron expression matches (fake timers)', async () => {
    const runNow = vi.fn(async () => ({
      total: 1,
      alive: 1,
      skippedDirtyWrite: false,
    }));
    const scheduler = createProbeScheduler({ runNow, isCoreAvailable: () => true });
    scheduler.start({ enabled: true, cron: '* * * * *' } as never);
    expect(scheduler.isActive()).toBe(true);

    const now = Date.now();
    const target = nextMinuteBoundary(now);
    // croner 用 setTimeout 调度下一次触发；推进到整分钟边界 +1s 确保触发。
    await vi.advanceTimersByTimeAsync(target - now + 1000);
    expect(runNow).toHaveBeenCalledTimes(1);

    const again = scheduler.nextRunAt();
    expect(again).not.toBeNull();
    expect(again).toBeGreaterThan(target);
    scheduler.stop();
  });

  it('runNow errors are logged and never escape the scheduler', async () => {
    const errors: string[] = [];
    const runNow = vi.fn(async () => {
      throw new Error('probe exploded');
    });
    const scheduler = createProbeScheduler({
      runNow,
      isCoreAvailable: () => true,
      logger: { log: () => {}, warn: () => {}, error: (m) => errors.push(m) },
    });
    scheduler.start({ enabled: true, cron: '* * * * *' } as never);
    const now = Date.now();
    await vi.advanceTimersByTimeAsync(nextMinuteBoundary(now) - now + 1000);
    expect(runNow).toHaveBeenCalledTimes(1);
    expect(errors.join('\n')).toContain('probe exploded');
    // Cron 实例仍然存活，继续排程下一次。
    expect(scheduler.isActive()).toBe(true);
  });

  it('croner still parses expressions with protect mode (sanity for the red-line wiring)', () => {
    const job = new Cron('0 */6 * * *', { protect: true, paused: true });
    expect(job.nextRun()).toBeInstanceOf(Date);
    job.stop();
  });
});

describe('server-node source sync scheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('fires periodic due-source sync checks and respects off/false/stop()', async () => {
    const logs: string[] = [];
    const runNow = vi.fn(async () => ({ checked: 2, due: 1, synced: 1, failed: 0 }));
    const scheduler = createSourceSyncScheduler({
      runNow,
      logger: { log: (m) => logs.push(m), warn: () => {}, error: () => {} },
    });

    scheduler.start('off');
    expect(scheduler.isActive()).toBe(false);

    scheduler.start('* * * * *');
    expect(scheduler.isActive()).toBe(true);
    const now = Date.now();
    await vi.advanceTimersByTimeAsync(nextMinuteBoundary(now) - now + 1000);
    expect(runNow).toHaveBeenCalledTimes(1);
    expect(logs.join('\n')).toContain('1/1 synced');

    scheduler.stop();
    expect(scheduler.isActive()).toBe(false);
    expect(scheduler.nextRunAt()).toBeNull();
  });
});
