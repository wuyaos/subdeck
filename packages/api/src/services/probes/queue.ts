export type ProbePriority = 'high' | 'normal';

export interface ProbeQueueOptions {
  /** Max concurrent running probe tasks (default 1). */
  maxConcurrency?: number;
  /**
   * Anti-starvation cadence: after this many consecutive high-priority dequeues while
   * normal-priority tasks are waiting, dequeue 1 normal-priority task (default 9 => 10% share).
   */
  highStreakLimit?: number;
  /** Max total pending items across high + normal queues (default 2000). */
  maxQueueSize?: number;
}

interface QueuedTask<T> {
  key: string;
  priority: ProbePriority;
  run: () => Promise<T>;
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

/**
 * Bounded dual-priority probe queue (Node runtime) with:
 * - High / normal queues + deterministic anti-starvation cadence (90% high / 10% normal);
 * - Key-based deduplication with priority promotion (`normal` -> `high`);
 * - Caller-scoped AbortSignal detachment so one SSE disconnect does not kill a shared task.
 */
export class ProbeQueue {
  private readonly maxConcurrency: number;
  private readonly highStreakLimit: number;
  private readonly maxQueueSize: number;
  private readonly highQueue: QueuedTask<unknown>[] = [];
  private readonly normalQueue: QueuedTask<unknown>[] = [];
  private readonly byKey = new Map<string, QueuedTask<unknown>>();
  private activeCount = 0;
  private highStreak = 0;

  constructor(options: ProbeQueueOptions = {}) {
    this.maxConcurrency = Math.max(1, Math.floor(options.maxConcurrency ?? 1));
    this.highStreakLimit = Math.max(1, Math.floor(options.highStreakLimit ?? 9));
    this.maxQueueSize = Math.max(1, Math.floor(options.maxQueueSize ?? 2000));
  }

  get size(): number {
    return this.highQueue.length + this.normalQueue.length;
  }

  get active(): number {
    return this.activeCount;
  }

  enqueue<T>(
    key: string,
    priority: ProbePriority,
    run: () => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    if (signal?.aborted) {
      return Promise.reject(signal.reason ?? new Error('Aborted'));
    }

    let task = this.byKey.get(key) as QueuedTask<T> | undefined;
    if (task) {
      // Promote queued normal task to high priority if requested by a high-priority caller.
      if (priority === 'high' && task.priority === 'normal') {
        const idx = this.normalQueue.indexOf(task as QueuedTask<unknown>);
        if (idx >= 0) {
          this.normalQueue.splice(idx, 1);
          task.priority = 'high';
          this.highQueue.push(task as QueuedTask<unknown>);
        }
      }
    } else {
      if (this.size >= this.maxQueueSize) {
        return Promise.reject(new Error(`Probe queue full (max ${this.maxQueueSize})`));
      }
      let resolveFn!: (value: T) => void;
      let rejectFn!: (err: unknown) => void;
      const promise = new Promise<T>((resolve, reject) => {
        resolveFn = resolve;
        rejectFn = reject;
      });
      task = {
        key,
        priority,
        run,
        promise,
        resolve: resolveFn,
        reject: rejectFn,
      };
      this.byKey.set(key, task as QueuedTask<unknown>);
      if (priority === 'high') {
        this.highQueue.push(task as QueuedTask<unknown>);
      } else {
        this.normalQueue.push(task as QueuedTask<unknown>);
      }
      this.drain();
    }

    if (!signal) return task.promise;

    return new Promise<T>((resolve, reject) => {
      const onAbort = () => reject(signal.reason ?? new Error('Aborted'));
      signal.addEventListener('abort', onAbort, { once: true });
      task.promise.then(
        (val) => {
          signal.removeEventListener('abort', onAbort);
          resolve(val);
        },
        (err) => {
          signal.removeEventListener('abort', onAbort);
          reject(err);
        },
      );
    });
  }

  clearPending(priority?: ProbePriority): number {
    let removed = 0;
    const cancelList = (list: QueuedTask<unknown>[]) => {
      while (list.length > 0) {
        const item = list.shift();
        if (!item) continue;
        this.byKey.delete(item.key);
        item.reject(new Error('Probe queue cleared'));
        removed += 1;
      }
    };
    if (!priority || priority === 'high') cancelList(this.highQueue);
    if (!priority || priority === 'normal') cancelList(this.normalQueue);
    return removed;
  }

  private dequeueNext(): QueuedTask<unknown> | undefined {
    const hasHigh = this.highQueue.length > 0;
    const hasNormal = this.normalQueue.length > 0;
    if (!hasHigh && !hasNormal) return undefined;

    if (hasHigh && (!hasNormal || this.highStreak < this.highStreakLimit)) {
      this.highStreak = hasNormal ? this.highStreak + 1 : 0;
      return this.highQueue.shift();
    }

    this.highStreak = 0;
    return this.normalQueue.shift();
  }

  private drain(): void {
    while (this.activeCount < this.maxConcurrency) {
      const next = this.dequeueNext();
      if (!next) break;
      this.activeCount += 1;
      Promise.resolve()
        .then(() => next.run())
        .then(
          (val) => {
            this.byKey.delete(next.key);
            this.activeCount -= 1;
            next.resolve(val);
            this.drain();
          },
          (err) => {
            this.byKey.delete(next.key);
            this.activeCount -= 1;
            next.reject(err);
            this.drain();
          },
        );
    }
  }
}
