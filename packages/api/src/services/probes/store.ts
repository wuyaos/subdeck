import {
  type DbRuntime,
  loadNodeHealthMap as loadNodeHealthMapRepo,
  rowToNodeHealthDto as rowToNodeHealthDtoRepo,
  shouldSkipDirtyHealthWrite as shouldSkipDirtyHealthWriteRepo,
  upsertNodeHealthBatch as upsertNodeHealthBatchRepo,
} from '@subdeck/db';
import { DEFAULT_PROBE_PLUGIN_IDS } from '@subdeck/shared';
import type { NodeHealthDto, SourceHealthScorecard } from '@subdeck/shared/models';
import type { ProbeAdapter } from '../../types';

const activeProbeAdapters = new WeakSet<ProbeAdapter>();

/**
 * 编排器侧的“当前活动运行”注册表，供 `POST /api/probes/abort` 显式中止。
 * - 显式中止（端点触发）：`explicit = true`，runProbe 会以部分结果 resolve，
 *   编排器照常落库并发 `done` 帧（`aborted: true`）。
 * - 客户端断开（SSE onAbort）：不经注册表，`explicit` 保持 false，维持现状（不落库不发帧）。
 * 以 adapter 为键（与 probe 锁同粒度：全局同时至多一个活动运行）。
 */
interface ActiveProbeRun {
  abort: AbortController;
  explicit: boolean;
}
const activeRuns = new Map<ProbeAdapter, ActiveProbeRun>();

export function registerActiveRun(adapter: ProbeAdapter, abort: AbortController): void {
  activeRuns.set(adapter, { abort, explicit: false });
}

export function unregisterActiveRun(adapter: ProbeAdapter): void {
  activeRuns.delete(adapter);
}

/** 显式中止当前活动运行；无活动任务时返回 false（响应 `aborted: false`）。 */
export function abortActiveRun(adapter: ProbeAdapter | undefined): boolean {
  if (!adapter) return false;
  const run = activeRuns.get(adapter);
  if (!run) return false;
  run.explicit = true;
  run.abort.abort();
  return true;
}

/**
 * 读取并清除“显式中止”标记（仅在 `abortCtrl.signal.aborted` 为真时调用才有意义）。
 * 返回 true 表示本次 abort 来自 `POST /api/probes/abort`，结果应照常落库并标注 aborted。
 */
export function consumeExplicitAbort(adapter: ProbeAdapter): boolean {
  return activeRuns.get(adapter)?.explicit ?? false;
}

export function isProbeRunning(adapter: ProbeAdapter | undefined): boolean {
  return Boolean(adapter && activeProbeAdapters.has(adapter));
}

export function tryAcquireProbeLock(adapter: ProbeAdapter | undefined): boolean {
  if (!adapter) return false;
  if (activeProbeAdapters.has(adapter)) return false;
  activeProbeAdapters.add(adapter);
  return true;
}

export function releaseProbeLock(adapter: ProbeAdapter | undefined): void {
  if (adapter) {
    activeProbeAdapters.delete(adapter);
  }
}

export const shouldSkipDirtyHealthWrite = shouldSkipDirtyHealthWriteRepo;
export const rowToNodeHealthDto = rowToNodeHealthDtoRepo;
export const loadNodeHealthMap = loadNodeHealthMapRepo;

/**
 * Single-transaction batch UPSERT via `dbRuntime.runBatch()` (WAL on local SQLite, `d1.batch()` on D1).
 */
export const upsertNodeHealthBatch = upsertNodeHealthBatchRepo;

/**
 * Unified persistence for manual / scheduled / MCP probe runs.
 * - When only a strict subset of plugins executed (`isPartial`), merges new `checks` onto previous
 *   results and preserves `cnRedirect` if `cn_redirect` wasn't run, EXCEPT when the node's exit IP
 *   changed (so stale unlock results from an old IP never contaminate a new exit IP).
 */
export async function persistProbeResults(
  dbRuntime: DbRuntime,
  results: readonly NodeHealthDto[],
  options: {
    executedPluginIds: readonly string[];
    isPartial?: boolean;
    circuitBreakerThreshold?: number;
    latencyDecayWindowMs?: number;
  },
): Promise<{ written: number; skippedDirtyWrite: boolean }> {
  if (results.length === 0) return { written: 0, skippedDirtyWrite: false };
  const executedSet = new Set(options.executedPluginIds);
  const ranAllDefaults = DEFAULT_PROBE_PLUGIN_IDS.every((id) => executedSet.has(id));
  const shouldMerge = Boolean(options.isPartial) && !ranAllDefaults;

  const upsertOpts = {
    circuitBreakerThreshold: options.circuitBreakerThreshold,
    latencyDecayWindowMs: options.latencyDecayWindowMs,
  };
  if (!shouldMerge) {
    return upsertNodeHealthBatchRepo(dbRuntime, results, upsertOpts);
  }

  const prevMap = await loadNodeHealthMapRepo(dbRuntime);
  const ranCnRedirect = executedSet.has('cn_redirect');
  const merged = results.map((item) => {
    if (!item.alive) return item;
    const prev = prevMap.get(item.dedupKey);
    if (!prev) return item;
    const exitIpChanged =
      Boolean(item.exitIp) && Boolean(prev.exitIp) && item.exitIp !== prev.exitIp;
    if (exitIpChanged) return item;
    return {
      ...item,
      cnRedirect: ranCnRedirect ? item.cnRedirect : prev.cnRedirect,
      checks: { ...prev.checks, ...item.checks },
    };
  });
  return upsertNodeHealthBatchRepo(dbRuntime, merged, upsertOpts);
}

export function buildSourceScorecards(
  entries: ReadonlyArray<{
    sourceId: string;
    sourceName: string;
    health: NodeHealthDto | null;
  }>,
): SourceHealthScorecard[] {
  const bySource = new Map<
    string,
    {
      sourceName: string;
      total: number;
      checked: number;
      alive: number;
      ai: number;
      streaming: number;
      residential: number;
      latencySum: number;
      latencyCount: number;
      lastCheckedAt: number | null;
    }
  >();

  for (const e of entries) {
    let agg = bySource.get(e.sourceId);
    if (!agg) {
      agg = {
        sourceName: e.sourceName,
        total: 0,
        checked: 0,
        alive: 0,
        ai: 0,
        streaming: 0,
        residential: 0,
        latencySum: 0,
        latencyCount: 0,
        lastCheckedAt: null,
      };
      bySource.set(e.sourceId, agg);
    }
    agg.total += 1;
    const h = e.health;
    if (!h) continue;
    agg.checked += 1;
    if (h.alive) agg.alive += 1;
    if (h.checks.openai?.ok || h.checks.claude?.ok || h.checks.gemini?.ok) agg.ai += 1;
    if (h.checks.netflix?.ok || h.checks.disney?.ok || h.checks.youtube?.ok) agg.streaming += 1;
    if (h.ispType === 'residential') agg.residential += 1;
    if (h.latencyMs !== null && h.latencyMs > 0) {
      agg.latencySum += h.latencyMs;
      agg.latencyCount += 1;
    }
    if (agg.lastCheckedAt === null || h.checkedAt > agg.lastCheckedAt) {
      agg.lastCheckedAt = h.checkedAt;
    }
  }

  return [...bySource.entries()].map(([sourceId, agg]) => ({
    sourceId,
    sourceName: agg.sourceName,
    totalNodes: agg.total,
    checkedNodes: agg.checked,
    aliveNodes: agg.alive,
    aiUnlockedNodes: agg.ai,
    streamingUnlockedNodes: agg.streaming,
    residentialNodes: agg.residential,
    avgLatencyMs: agg.latencyCount > 0 ? Math.round(agg.latencySum / agg.latencyCount) : null,
    lastCheckedAt: agg.lastCheckedAt,
  }));
}
