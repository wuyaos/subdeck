import type {
  ProbeConfig,
  ProbeSchedulerPort,
  ScheduledProbeRunResult,
  ScheduledSourceSyncResult,
} from '@subdeck/api';
import { Cron } from 'croner';

const noopLogger = { log: () => {}, warn: () => {}, error: () => {} };

export interface CreateProbeSchedulerOptions {
  /** 执行一次定时体检（通常即 `runScheduledHealthProbe` 的薄包装）。 */
  runNow(): Promise<ScheduledProbeRunResult>;
  /** Mihomo 核心是否可用；不可用时不建定时任务（与旧 PROBE_CRON 行为一致）。 */
  isCoreAvailable(): boolean;
  logger?: {
    log(message: string): void;
    warn(message: string): void;
    error(message: string): void;
  };
}

export interface ProbeScheduler extends ProbeSchedulerPort {
  /** 用持久化配置启动定时任务（进程启动时调用一次）。 */
  start(config: ProbeConfig): void;
  /** 停掉当前 Cron 实例（进程退出时调用）。 */
  stop(): void;
}

/**
 * server-node 的体检定时任务桥（`AppDeps.probeScheduler` 端口实现）。
 * - 内部持有唯一 croner `Cron`（protect: true，防止上次未结束时重入）；
 * - `apply(config)` 热更新：enabled=false 或核心不可用 → 停掉；表达式变化 →
 *   stop 旧实例再新建，无需重启进程；
 * - `nextRunAt` / `isActive` 供 `GET /api/settings/probe` 展示。
 */
export function createProbeScheduler(options: CreateProbeSchedulerOptions): ProbeScheduler {
  const { runNow, isCoreAvailable } = options;
  const log = options.logger ?? noopLogger;

  let job: Cron | null = null;
  let currentExpr: string | null = null;
  let triggering = false;

  function stop(): void {
    if (job) {
      job.stop();
      job = null;
      currentExpr = null;
    }
  }

  function trigger(source: 'cron' | 'apply'): Promise<void> {
    if (triggering) return Promise.resolve();
    triggering = true;
    return runNow()
      .then((summary) => {
        if (summary.skippedBusy) {
          log.log(
            `[subdeck] scheduled probe (${source}) skipped: another probe run is in progress`,
          );
          return;
        }
        if (summary.skippedDisabled) {
          log.log(`[subdeck] scheduled probe (${source}) skipped: probe disabled in config`);
          return;
        }
        log.log(
          `[subdeck] scheduled probe (${source}) finished: ${summary.alive}/${summary.total} alive` +
            (summary.skippedDirtyWrite ? ' (skipped dirty write)' : ''),
        );
      })
      .catch((err: unknown) => {
        log.error(
          `[subdeck] scheduled probe (${source}) error: ${err instanceof Error ? err.message : String(err)}`,
        );
      })
      .finally(() => {
        triggering = false;
      });
  }

  function schedule(cronExpr: string): boolean {
    try {
      job = new Cron(cronExpr, { protect: true }, () => {
        void trigger('cron');
      });
      currentExpr = cronExpr;
      return true;
    } catch (err) {
      log.error(
        `[subdeck] invalid probe cron expression "${cronExpr}": ${err instanceof Error ? err.message : String(err)}`,
      );
      job = null;
      currentExpr = null;
      return false;
    }
  }

  function nextRunAt(): number | null {
    return job?.nextRun()?.getTime() ?? null;
  }

  function isActive(): boolean {
    return job !== null;
  }

  function apply(config: ProbeConfig): { nextRunAt: number | null } {
    const exprChanged = currentExpr !== config.cron;
    if (!config.enabled || !isCoreAvailable()) {
      stop();
      return { nextRunAt: null };
    }
    if (job && !exprChanged) {
      // 表达式未变：保留现有实例（避免重置 protect 窗口与下次执行时间）。
      return { nextRunAt: nextRunAt() };
    }
    stop();
    schedule(config.cron);
    return { nextRunAt: nextRunAt() };
  }

  function start(config: ProbeConfig): void {
    apply(config);
  }

  return { start, stop, apply, nextRunAt, isActive };
}

export const DEFAULT_SOURCE_SYNC_CRON = '*/15 * * * *';

export interface CreateSourceSyncSchedulerOptions {
  runNow(): Promise<ScheduledSourceSyncResult>;
  logger?: {
    log(message: string): void;
    warn(message: string): void;
    error(message: string): void;
  };
}

export interface SourceSyncScheduler {
  start(cronExpr?: string): void;
  stop(): void;
  nextRunAt(): number | null;
  isActive(): boolean;
}

/**
 * server-node 的机场订阅到期巡检定时调度器（默认每 15 分钟检查一次已到 syncIntervalMin 周期的订阅源）。
 * 支持通过环境变量 `SOURCE_SYNC_CRON=off` / `false` 关闭，或自定义 Cron 表达式。
 */
export function createSourceSyncScheduler(
  options: CreateSourceSyncSchedulerOptions,
): SourceSyncScheduler {
  const { runNow } = options;
  const log = options.logger ?? noopLogger;

  let job: Cron | null = null;
  let triggering = false;

  function stop(): void {
    if (job) {
      job.stop();
      job = null;
    }
  }

  function trigger(): Promise<void> {
    if (triggering) return Promise.resolve();
    triggering = true;
    return runNow()
      .then((summary) => {
        if (summary.skippedBusy || summary.due === 0) return;
        log.log(
          `[subdeck] scheduled source sync finished: ${summary.synced}/${summary.due} synced` +
            (summary.failed > 0 ? ` (${summary.failed} fallback/error)` : ''),
        );
      })
      .catch((err: unknown) => {
        log.error(
          `[subdeck] scheduled source sync error: ${err instanceof Error ? err.message : String(err)}`,
        );
      })
      .finally(() => {
        triggering = false;
      });
  }

  function start(rawExpr = DEFAULT_SOURCE_SYNC_CRON): void {
    stop();
    const expr = rawExpr.trim();
    if (!expr || expr === 'off' || expr === 'false') return;
    try {
      job = new Cron(expr, { protect: true }, () => {
        void trigger();
      });
    } catch (err) {
      log.error(
        `[subdeck] invalid source sync cron expression "${expr}": ${err instanceof Error ? err.message : String(err)}`,
      );
      job = null;
    }
  }

  return {
    start,
    stop,
    nextRunAt: () => job?.nextRun()?.getTime() ?? null,
    isActive: () => job !== null,
  };
}
