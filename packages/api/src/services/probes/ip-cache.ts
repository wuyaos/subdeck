import { type DbRuntime, getIpCacheEntry, upsertIpCache } from '@subdeck/db';
import type { IspType } from '@subdeck/shared/models';
import type { IpCachePort, IpCacheRecord } from '../../types';

/**
 * Drizzle-backed `IpCachePort` over the `ip_cache` table.
 *
 * Pure storage: expiry evaluation and provider failover live in the probe
 * adapter package (`lookupIpPurityWithCache`); this port only maps
 * rows to/from the adapter's `IpCachePort` contract (`asn` / `org` are written as NULL
 * on insert and left untouched on conflict so richer rows are never degraded).
 */
export function createDbIpCachePort(dbRuntime: DbRuntime): IpCachePort {
  return {
    async get(ip: string): Promise<IpCacheRecord | null> {
      const row = await getIpCacheEntry(dbRuntime, ip);
      if (!row) return null;
      return {
        country: row.country,
        ispType: (row.ispType as IspType | null) ?? null,
        isNative: row.isNative === null ? null : row.isNative === 1,
        fraudScore: row.fraudScore,
        provider: row.provider ?? 'cache',
        expiresAt: row.expiresAt,
      };
    },

    async put(ip: string, record: IpCacheRecord): Promise<void> {
      await upsertIpCache(dbRuntime, {
        ip,
        country: record.country,
        ispType: record.ispType,
        isNative: record.isNative,
        fraudScore: record.fraudScore,
        provider: record.provider,
        expiresAt: record.expiresAt,
      });
    },
  };
}
