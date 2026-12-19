import { pruneExpiredAuditLogs, pruneExpiredIpCache, pruneStaleNodeHealth } from '@subdeck/db';
import { getProbePluginCatalogEntry } from '@subdeck/shared';
import type { AppDeps } from '../../types';
import { scheduleAlertEvaluation } from '../alerts/dispatch';
import { writeAuditLog } from '../audit';
import { gatherNodesForCompile } from '../compile';
import { resolveStore } from '../store';
import { createDbIpCachePort } from './ip-cache';
import {
  persistProbeResults,
  registerActiveRun,
  releaseProbeLock,
  tryAcquireProbeLock,
  unregisterActiveRun,
} from './store';
import { attachRelayDialersForProbing, dedupeProbeTargets } from './targets';

/**
 * 定时任务所需的最小依赖集（server-cf 不接 scheduler，但 index.ts 导出的函数签名需保持
 * 对部分依赖宿主友好，与改动前的 Pick 风格一致）。
 */
export type ScheduledProbeDeps = Pick<
  AppDeps,
  | 'dbRuntime'
  | 'appSecret'
  | 'createProxyFetch'
  | 'probeAdapter'
  | 'fetchFn'
  | 'allowPrivateUpstream'
  | 'waitUntil'
  | 'store'
>;

export interface ScheduledProbeRunResult {
  total: number;
  alive: number;
  skippedDirtyWrite: boolean;
  skippedBusy?: boolean;
  /** 持久化 ProbeConfig.enabled = false 时的跳过原因。 */
  skippedDisabled?: boolean;
}

/**
 * 定时体检入口（由宿主 scheduler 的 Cron 触发）。
 * - 行为由持久化 ProbeConfig 驱动：enabled / enabledPlugins（dimensions 子集过滤）/
 *   concurrency / timeoutMs。
 * - 红线：定时任务严禁带宽测速 —— `speedTest` 硬编码 false，不受任何配置或请求影响。
 * - 结束后触发告警评估（后台，失败只记日志）。
 */
export async function runScheduledHealthProbe(
  deps: ScheduledProbeDeps,
): Promise<ScheduledProbeRunResult> {
  if (!deps.probeAdapter?.getStatus().available) {
    return { total: 0, alive: 0, skippedDirtyWrite: false };
  }

  if (!tryAcquireProbeLock(deps.probeAdapter)) {
    return { total: 0, alive: 0, skippedDirtyWrite: false, skippedBusy: true };
  }

  try {
    const store = resolveStore(deps);
    const config = await store.settings.getProbeConfig();
    if (!config.enabled) {
      return { total: 0, alive: 0, skippedDirtyWrite: false, skippedDisabled: true };
    }

    const targetSourceIds = (await store.sources.listEnabledSourceIds()).map((s) => s.id);

    const gathered = await gatherNodesForCompile(deps as AppDeps, {
      sourceIds: targetSourceIds,
      includeAllManualNodes: true,
      manualNodeIds: [],
    });

    const targetList = await attachRelayDialersForProbing(
      deps,
      gathered.nodes,
      dedupeProbeTargets(gathered.nodes),
    );
    if (targetList.length === 0) {
      return { total: 0, alive: 0, skippedDirtyWrite: false };
    }

    // dimensions 非空时只保留这些维度的插件（空数组语义 = 全部维度，即不过滤）。目录条目的
    // category 即维度 id（ProbeCategorySchema ≡ ProbeDimensionIdSchema）。
    const pluginIds = [...config.enabledPlugins];
    const dimensionFilter =
      config.dimensions && config.dimensions.length > 0 ? new Set(config.dimensions) : null;
    const effectivePluginIds = dimensionFilter
      ? pluginIds.filter((id) => {
          const entry = getProbePluginCatalogEntry(id);
          return entry ? dimensionFilter.has(entry.category) : false;
        })
      : pluginIds;

    const abortCtrl = new AbortController();
    registerActiveRun(deps.probeAdapter, abortCtrl);
    let results: Awaited<ReturnType<typeof deps.probeAdapter.runProbe>> = [];
    try {
      results = await deps.probeAdapter.runProbe({
        nodes: targetList,
        pluginIds: effectivePluginIds,
        concurrency: config.concurrency,
        timeoutMs: config.timeoutMs,
        speedTest: false,
        speedTestDownloadMb: 5,
        ipCache: createDbIpCachePort(deps.dbRuntime),
        signal: abortCtrl.signal,
      });
    } finally {
      unregisterActiveRun(deps.probeAdapter);
    }

    const aliveCount = results.filter((r) => r.alive).length;
    const { skippedDirtyWrite } = await persistProbeResults(deps.dbRuntime, results, {
      executedPluginIds: effectivePluginIds,
      isPartial: Boolean(dimensionFilter),
      circuitBreakerThreshold: config.circuitBreakerThreshold,
      latencyDecayWindowMs: config.latencyDecayWindowMs,
    });

    let prunedOrphans = 0;
    if (!skippedDirtyWrite && !dimensionFilter && !abortCtrl.signal.aborted) {
      const activeKeys = targetList.map((t) => t.dedupKey);
      prunedOrphans = await pruneStaleNodeHealth(
        deps.dbRuntime,
        activeKeys,
        Date.now() - 7 * 24 * 60 * 60_000,
      );
    }

    // 探测结果入库后顺带清理过期 ip_cache；清理异常不影响主流程。
    let prunedIpCache = 0;
    try {
      prunedIpCache = await pruneExpiredIpCache(deps.dbRuntime, Date.now());
    } catch {
      // ignore: ip_cache 清理失败不应导致本次探测审计失败
    }

    let prunedAuditLogs = 0;
    try {
      prunedAuditLogs = await pruneExpiredAuditLogs(
        deps.dbRuntime,
        Date.now() - 30 * 24 * 60 * 60_000,
      );
    } catch {
      // ignore: 审计日志清理失败不应影响主流程
    }

    await writeAuditLog(deps.dbRuntime, {
      category: 'probe',
      action: abortCtrl.signal.aborted ? 'probe.scheduled.aborted' : 'probe.scheduled.done',
      level: skippedDirtyWrite ? 'warn' : 'info',
      detail: {
        total: results.length,
        alive: aliveCount,
        skippedDirtyWrite,
        prunedOrphans,
        prunedIpCache,
        prunedAuditLogs,
      },
    });

    scheduleAlertEvaluation(deps as AppDeps, 'scheduled_probe');

    return { total: results.length, alive: aliveCount, skippedDirtyWrite };
  } finally {
    releaseProbeLock(deps.probeAdapter);
  }
}
