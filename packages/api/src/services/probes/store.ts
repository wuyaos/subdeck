import {
  type DbRuntime,
  listNodeHealth,
  type nodeHealth,
  upsertNodeHealthBatch as upsertNodeHealthBatchRepo,
} from '@subdeck/db';
import type {
  CfStatus,
  IspType,
  NodeHealthDto,
  ProbeCheckResult,
  SourceHealthScorecard,
} from '@subdeck/shared/models';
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

export function shouldSkipDirtyHealthWrite(items: readonly NodeHealthDto[]): boolean {
  if (items.length < 10) return false;
  const aliveCount = items.filter((item) => item.alive).length;
  return aliveCount / items.length < 0.1;
}

export function rowToNodeHealthDto(row: typeof nodeHealth.$inferSelect): NodeHealthDto {
  let checks: Record<string, ProbeCheckResult> = {};
  try {
    checks = JSON.parse(row.checksJson || '{}') as Record<string, ProbeCheckResult>;
  } catch {
    checks = {};
  }
  return {
    dedupKey: row.dedupKey,
    alive: row.alive === 1,
    latencyMs: row.latencyMs,
    uptimeScore: row.uptimeScore,
    exitIp: row.exitIp,
    exitRegion: row.exitRegion,
    cfStatus: (row.cfStatus as CfStatus | null) ?? null,
    cfRegion: row.cfRegion,
    cnRedirect: row.cnRedirect === 1,
    ispType: (row.ispType as IspType | null) ?? null,
    isNativeIp: row.isNativeIp === null ? null : row.isNativeIp === 1,
    fraudScore: row.fraudScore,
    speedKbps: row.speedKbps,
    checks,
    checkedAt: row.checkedAt,
  };
}

export async function loadNodeHealthMap(dbRuntime: DbRuntime): Promise<Map<string, NodeHealthDto>> {
  const rows = await listNodeHealth(dbRuntime);
  const map = new Map<string, NodeHealthDto>();
  for (const row of rows) {
    map.set(row.dedupKey, rowToNodeHealthDto(row));
  }
  return map;
}

/**
 * Single-transaction batch UPSERT via `dbRuntime.runBatch()` (WAL on local SQLite, `d1.batch()` on D1).
 */
export const upsertNodeHealthBatch = upsertNodeHealthBatchRepo;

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
