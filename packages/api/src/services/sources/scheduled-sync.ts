import type { AppDeps } from '../../types';
import { resolveStore } from '../store';
import { syncSourcesWithConcurrency } from './sync.service';

export type ScheduledSourceSyncDeps = Pick<
  AppDeps,
  | 'dbRuntime'
  | 'appSecret'
  | 'createProxyFetch'
  | 'fetchFn'
  | 'allowPrivateUpstream'
  | 'waitUntil'
  | 'store'
>;

export interface ScheduledSourceSyncResult {
  checked: number;
  due: number;
  synced: number;
  failed: number;
  skippedBusy?: boolean;
}

let activeSyncRun = false;

/**
 * 后台订阅定时巡检入口（由 server-node Cron 周期调用）：
 * - 找出所有 `enabled = 1 && kind === 'subscription' && syncIntervalMin > 0`
 *   且从未同步过或距离 `lastSyncAt` 已达到 `syncIntervalMin` 分钟的订阅源；
 * - 复用 `syncSourcesWithConcurrency` 拉取更新并在结束后自动触发到期/流量告警评估。
 */
export async function runScheduledSourceSync(
  deps: ScheduledSourceSyncDeps,
  now = Date.now(),
): Promise<ScheduledSourceSyncResult> {
  if (activeSyncRun) {
    return { checked: 0, due: 0, synced: 0, failed: 0, skippedBusy: true };
  }
  activeSyncRun = true;
  try {
    const store = resolveStore(deps);
    const allSources = await store.sources.listSources();
    const enabledSubs = allSources.filter(
      (s) => s.enabled === 1 && s.kind === 'subscription' && s.syncIntervalMin > 0,
    );
    const dueIds = enabledSubs
      .filter((s) => !s.lastSyncAt || now - s.lastSyncAt >= s.syncIntervalMin * 60_000)
      .map((s) => s.id);

    if (dueIds.length === 0) {
      return { checked: enabledSubs.length, due: 0, synced: 0, failed: 0 };
    }

    const results = await syncSourcesWithConcurrency(deps as AppDeps, dueIds, 3);
    const synced = results.filter((r) => r.status === 'ok').length;
    return {
      checked: enabledSubs.length,
      due: dueIds.length,
      synced,
      failed: results.length - synced,
    };
  } finally {
    activeSyncRun = false;
  }
}
