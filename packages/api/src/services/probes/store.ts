import { nodeHealth, type DbRuntime } from '@subdeck/db';
import type {
  CfStatus,
  IspType,
  NodeHealthDto,
  ProbeCheckResult,
  SourceHealthScorecard,
} from '@subdeck/shared/models';
import { sql } from 'drizzle-orm';
import type { ProbeAdapter } from '../../types';

const activeProbeAdapters = new WeakSet<ProbeAdapter>();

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
  const rows = await dbRuntime.db.select().from(nodeHealth);
  const map = new Map<string, NodeHealthDto>();
  for (const row of rows) {
    map.set(row.dedupKey, rowToNodeHealthDto(row));
  }
  return map;
}

/**
 * Single-transaction batch UPSERT via `dbRuntime.runBatch()` (WAL on local SQLite, `d1.batch()` on D1).
 */
export async function upsertNodeHealthBatch(
  dbRuntime: DbRuntime,
  items: readonly NodeHealthDto[],
  options: { allowDirtyWrite?: boolean } = {},
): Promise<{ written: number; skippedDirtyWrite: boolean }> {
  if (items.length === 0) return { written: 0, skippedDirtyWrite: false };
  if (!options.allowDirtyWrite && shouldSkipDirtyHealthWrite(items)) {
    return { written: 0, skippedDirtyWrite: true };
  }

  const queries = items.map((item) =>
    dbRuntime.db
      .insert(nodeHealth)
      .values({
        dedupKey: item.dedupKey,
        alive: item.alive ? 1 : 0,
        latencyMs: item.latencyMs,
        uptimeScore: item.uptimeScore,
        exitIp: item.exitIp,
        exitRegion: item.exitRegion,
        cfStatus: item.cfStatus,
        cfRegion: item.cfRegion,
        cnRedirect: item.cnRedirect ? 1 : 0,
        ispType: item.ispType,
        isNativeIp: item.isNativeIp === null ? null : item.isNativeIp ? 1 : 0,
        fraudScore: item.fraudScore,
        speedKbps: item.speedKbps,
        checksJson: JSON.stringify(item.checks ?? {}),
        checkedAt: item.checkedAt,
      })
      .onConflictDoUpdate({
        target: nodeHealth.dedupKey,
        set: {
          alive: sql`excluded.alive`,
          latencyMs: sql`excluded.latency_ms`,
          uptimeScore: sql`excluded.uptime_score`,
          exitIp: sql`COALESCE(excluded.exit_ip, ${nodeHealth.exitIp})`,
          exitRegion: sql`COALESCE(excluded.exit_region, ${nodeHealth.exitRegion})`,
          cfStatus: sql`COALESCE(excluded.cf_status, ${nodeHealth.cfStatus})`,
          cfRegion: sql`COALESCE(excluded.cf_region, ${nodeHealth.cfRegion})`,
          cnRedirect: sql`excluded.cn_redirect`,
          ispType: sql`COALESCE(excluded.isp_type, ${nodeHealth.ispType})`,
          isNativeIp: sql`COALESCE(excluded.is_native_ip, ${nodeHealth.isNativeIp})`,
          fraudScore: sql`COALESCE(excluded.fraud_score, ${nodeHealth.fraudScore})`,
          speedKbps: sql`COALESCE(excluded.speed_kbps, ${nodeHealth.speedKbps})`,
          checksJson: sql`excluded.checks_json`,
          checkedAt: sql`excluded.checked_at`,
        },
      }),
  );

  await dbRuntime.runBatch(queries);
  return { written: items.length, skippedDirtyWrite: false };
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
