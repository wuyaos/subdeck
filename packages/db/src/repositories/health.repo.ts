import type { CfStatus, IspType, NodeHealthDto, ProbeCheckResult } from '@subdeck/shared/models';
import { eq, inArray, lt, lte, sql } from 'drizzle-orm';
import { ipCache, nodeHealth } from '../schema';
import type { DbRuntime, DbStatement } from '../types';

export type NodeHealthRow = typeof nodeHealth.$inferSelect;
export type IpCacheRow = typeof ipCache.$inferSelect;

// ---------------------------------------------------------------------------
// node health
// ---------------------------------------------------------------------------

export function listNodeHealth(runtime: DbRuntime): Promise<NodeHealthRow[]> {
  return runtime.db.select().from(nodeHealth);
}

export function rowToNodeHealthDto(row: NodeHealthRow): NodeHealthDto {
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

export async function loadNodeHealthMap(runtime: DbRuntime): Promise<Map<string, NodeHealthDto>> {
  const rows = await listNodeHealth(runtime);
  const map = new Map<string, NodeHealthDto>();
  for (const row of rows) {
    map.set(row.dedupKey, rowToNodeHealthDto(row));
  }
  return map;
}

/**
 * Guard against a dead run (e.g. lost network) wiping known-good health data:
 * a batch of 10+ nodes with fewer than 10% alive is treated as dirty.
 */
export function shouldSkipDirtyHealthWrite(items: readonly NodeHealthDto[]): boolean {
  if (items.length < 10) return false;
  const aliveCount = items.filter((item) => item.alive).length;
  return aliveCount / items.length < 0.1;
}

/**
 * Exponential moving average applied in-place by SQLite on conflict (SQLite & D1 compatible).
 * - Insert (first sighting): the adapter's DTO value wins — alive starts at 100, dead at 0.
 * - Conflict: `new = round(old * 0.8 + alive ? 20 : 0)`, clamped to [0, 100] by construction
 *   (old ≤ 100 → old*0.8 ≤ 80, plus at most 20). Rounded half-away-from-zero via ROUND();
 *   CAST to INTEGER because ROUND() returns a REAL in SQLite.
 */
const UPTIME_SCORE_EMA_SQL = sql`CAST(ROUND(${nodeHealth.uptimeScore} * 0.8 + CASE WHEN excluded.alive = 1 THEN 20 ELSE 0 END) AS INTEGER)`;

/**
 * Upsert one node. `alive`/`cnRedirect`/`checksJson`/`checkedAt` always follow the new
 * probe; the richer `NULL`-able facts use `COALESCE` so a failed lookup never erases a previous value.
 * `uptimeScore` follows the in-place EMA above instead of the incoming DTO value.
 */
export function upsertNodeHealth(runtime: DbRuntime, item: NodeHealthDto): DbStatement {
  return runtime.db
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
        uptimeScore: UPTIME_SCORE_EMA_SQL,
        exitIp: sql`COALESCE(excluded.exit_ip, ${nodeHealth.exitIp})`,
        exitRegion: sql`CASE WHEN excluded.exit_ip IS NOT NULL AND ${nodeHealth.exitIp} IS NOT NULL AND excluded.exit_ip != ${nodeHealth.exitIp} THEN excluded.exit_region ELSE COALESCE(excluded.exit_region, ${nodeHealth.exitRegion}) END`,
        cfStatus: sql`CASE WHEN excluded.exit_ip IS NOT NULL AND ${nodeHealth.exitIp} IS NOT NULL AND excluded.exit_ip != ${nodeHealth.exitIp} THEN excluded.cf_status ELSE COALESCE(excluded.cf_status, ${nodeHealth.cfStatus}) END`,
        cfRegion: sql`CASE WHEN excluded.exit_ip IS NOT NULL AND ${nodeHealth.exitIp} IS NOT NULL AND excluded.exit_ip != ${nodeHealth.exitIp} THEN excluded.cf_region ELSE COALESCE(excluded.cf_region, ${nodeHealth.cfRegion}) END`,
        cnRedirect: sql`excluded.cn_redirect`,
        ispType: sql`CASE WHEN excluded.exit_ip IS NOT NULL AND ${nodeHealth.exitIp} IS NOT NULL AND excluded.exit_ip != ${nodeHealth.exitIp} THEN excluded.isp_type ELSE COALESCE(excluded.isp_type, ${nodeHealth.ispType}) END`,
        isNativeIp: sql`CASE WHEN excluded.exit_ip IS NOT NULL AND ${nodeHealth.exitIp} IS NOT NULL AND excluded.exit_ip != ${nodeHealth.exitIp} THEN excluded.is_native_ip ELSE COALESCE(excluded.is_native_ip, ${nodeHealth.isNativeIp}) END`,
        fraudScore: sql`CASE WHEN excluded.exit_ip IS NOT NULL AND ${nodeHealth.exitIp} IS NOT NULL AND excluded.exit_ip != ${nodeHealth.exitIp} THEN excluded.fraud_score ELSE COALESCE(excluded.fraud_score, ${nodeHealth.fraudScore}) END`,
        speedKbps: sql`COALESCE(excluded.speed_kbps, ${nodeHealth.speedKbps})`,
        checksJson: sql`excluded.checks_json`,
        checkedAt: sql`excluded.checked_at`,
      },
    });
}

/**
 * Single-transaction batch UPSERT via `runtime.runBatch()` (WAL on local SQLite, `d1.batch()` on D1).
 * Applies the dirty-write guard unless `allowDirtyWrite` is set.
 */
export async function upsertNodeHealthBatch(
  runtime: DbRuntime,
  items: readonly NodeHealthDto[],
  options: { allowDirtyWrite?: boolean } = {},
): Promise<{ written: number; skippedDirtyWrite: boolean }> {
  if (items.length === 0) return { written: 0, skippedDirtyWrite: false };
  if (!options.allowDirtyWrite && shouldSkipDirtyHealthWrite(items)) {
    return { written: 0, skippedDirtyWrite: true };
  }
  await runtime.runBatch(items.map((item) => upsertNodeHealth(runtime, item)));
  return { written: items.length, skippedDirtyWrite: false };
}

/**
 * Remove orphan `node_health` rows that are no longer present in any active source
 * and haven't been checked since `staleBeforeMs`.
 *
 * Queries stale candidates first and deletes in <=80-item chunks so Cloudflare D1's
 * 100-bind-parameter limit and SQLite's 999-parameter limit are never exceeded.
 */
export async function pruneStaleNodeHealth(
  runtime: DbRuntime,
  activeDedupKeys: readonly string[],
  staleBeforeMs: number,
): Promise<number> {
  if (activeDedupKeys.length === 0) return 0;
  const activeSet = new Set(activeDedupKeys);
  const candidates = await runtime.db
    .select({ dedupKey: nodeHealth.dedupKey })
    .from(nodeHealth)
    .where(lt(nodeHealth.checkedAt, staleBeforeMs));
  const orphanKeys = candidates.map((r) => r.dedupKey).filter((key) => !activeSet.has(key));
  if (orphanKeys.length === 0) return 0;

  const CHUNK_SIZE = 80;
  let deleted = 0;
  for (let i = 0; i < orphanKeys.length; i += CHUNK_SIZE) {
    const chunk = orphanKeys.slice(i, i + CHUNK_SIZE);
    const rows = await runtime.db
      .delete(nodeHealth)
      .where(inArray(nodeHealth.dedupKey, chunk))
      .returning({ dedupKey: nodeHealth.dedupKey });
    deleted += rows.length;
  }
  return deleted;
}

// ---------------------------------------------------------------------------
// ip cache
// ---------------------------------------------------------------------------

export interface IpCacheUpsertInput {
  ip: string;
  country: string | null;
  ispType: IspType | null;
  isNative: boolean | null;
  fraudScore: number | null;
  provider: string | null;
  expiresAt: number;
}

export function getIpCacheEntry(runtime: DbRuntime, ip: string): Promise<IpCacheRow | undefined> {
  return runtime.db.select().from(ipCache).where(eq(ipCache.ip, ip)).get();
}

/**
 * Upsert one purity lookup. `asn`/`org` are written as `NULL` on insert and deliberately left
 * untouched on conflict so a richer record from another provider is never degraded.
 */
export function upsertIpCache(runtime: DbRuntime, input: IpCacheUpsertInput): DbStatement {
  const isNative = input.isNative === null ? null : input.isNative ? 1 : 0;
  return runtime.db
    .insert(ipCache)
    .values({
      ip: input.ip,
      country: input.country,
      asn: null,
      org: null,
      ispType: input.ispType,
      isNative,
      fraudScore: input.fraudScore,
      provider: input.provider,
      expiresAt: input.expiresAt,
    })
    .onConflictDoUpdate({
      target: ipCache.ip,
      set: {
        country: input.country,
        ispType: input.ispType,
        isNative,
        fraudScore: input.fraudScore,
        provider: input.provider,
        expiresAt: input.expiresAt,
      },
    });
}

/**
 * Remove expired `ip_cache` rows (`expires_at <= now`). Returns the number of deleted rows.
 */
export async function pruneExpiredIpCache(runtime: DbRuntime, now = Date.now()): Promise<number> {
  const rows = await runtime.db
    .delete(ipCache)
    .where(lte(ipCache.expiresAt, now))
    .returning({ ip: ipCache.ip });
  return rows.length;
}
