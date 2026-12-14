/**
 * IP 纯净度查询：从 packages/api/test/v2-probes-and-sim.test.ts 的 ip_cache 4 源 failover 用例迁入。
 * 查询逻辑依赖 IpCachePort 抽象，这里用内存 port；Drizzle 持久化（createDbIpCachePort）仍在 api 侧测试。
 */
import { describe, expect, it } from 'vitest';
import { lookupIpPurityWithCache } from '../src/probe/plugins/ip-purity/lookup';
import type { IpCachePort, IpCacheRecord } from '../src/probe/plugins/ip-purity/port';

function createMemoryIpCache(): IpCachePort & { map: Map<string, IpCacheRecord> } {
  const map = new Map<string, IpCacheRecord>();
  return {
    map,
    get: async (ip) => map.get(ip) ?? null,
    put: async (ip, record) => {
      map.set(ip, record);
    },
  };
}

describe('lookupIpPurityWithCache', () => {
  it('falls over across 4 providers (first 3 fail -> 4th ipwho.is succeeds), caches via the port, and serves the second lookup without HTTP', async () => {
    const ipCache = createMemoryIpCache();
    const calledUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calledUrls.push(url);
      if (url.includes('ipwho.is')) {
        return new Response(
          JSON.stringify({
            success: true,
            country_code: 'JP',
            connection: { isp: 'NTT Communications', org: 'NTT Residential' },
          }),
          { status: 200 },
        );
      }
      return new Response('rate limited', { status: 429 });
    };

    const purity1 = await lookupIpPurityWithCache('203.0.113.55', ipCache, mockFetch);
    expect(purity1).toMatchObject({
      country: 'JP',
      ispType: 'residential',
      provider: 'ipwho.is',
    });
    expect(calledUrls.length).toBe(4);
    expect(ipCache.map.get('203.0.113.55')?.country).toBe('JP');

    // Second lookup hits ip_cache without calling fetchFn again
    calledUrls.length = 0;
    const purity2 = await lookupIpPurityWithCache('203.0.113.55', ipCache, mockFetch);
    expect(purity2?.country).toBe('JP');
    expect(calledUrls.length).toBe(0);
  });

  it('returns null and writes nothing to the port when every provider fails', async () => {
    const ipCache = createMemoryIpCache();
    const mockFetch: typeof fetch = async () => new Response('rate limited', { status: 429 });
    const purity = await lookupIpPurityWithCache('203.0.113.55', ipCache, mockFetch);
    expect(purity).toBeNull();
    expect(ipCache.map.size).toBe(0);
  });
});
