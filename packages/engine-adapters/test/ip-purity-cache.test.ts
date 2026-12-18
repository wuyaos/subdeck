/**
 * IP 纯净度查询：5 级免费 API failover + RIPEstat rir-stats-country 补齐 + 7d/12h 分级缓存 TTL。
 * 查询逻辑依赖 IpCachePort 抽象，这里用内存 port；Drizzle 持久化（createDbIpCachePort）仍在 api 侧测试。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  IP_CACHE_DEGRADED_TTL_MS,
  IP_CACHE_TTL_MS,
  lookupIpPurityWithCache,
} from '../src/probe/plugins/ip-purity/lookup';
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

function extractUrl(input: Parameters<typeof fetch>[0]): string {
  return typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
}

describe('lookupIpPurityWithCache', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('classifies iplocate.io broadcast hosting IP as hosting & non-native with 7d TTL', async () => {
    const fixedNow = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(fixedNow);
    const ipCache = createMemoryIpCache();
    const calledUrls: string[] = [];

    const mockFetch: typeof fetch = async (input) => {
      const url = extractUrl(input);
      calledUrls.push(url);
      if (url.includes('iplocate.io')) {
        return new Response(
          JSON.stringify({
            country_code: 'SG',
            asn: { country_code: 'HK', type: 'isp' },
            company: { country_code: 'HK', type: 'hosting' },
            privacy: { is_hosting: true, is_proxy: false, is_vpn: false, is_abuser: false },
          }),
          { status: 200 },
        );
      }
      return new Response('unexpected', { status: 500 });
    };

    const result = await lookupIpPurityWithCache('198.51.100.10', ipCache, mockFetch);
    expect(result).toEqual({
      country: 'SG',
      ispType: 'hosting',
      isNative: false,
      fraudScore: 35,
      provider: 'iplocate.io',
    });
    expect(calledUrls).toHaveLength(1);
    expect(calledUrls[0]).toContain('iplocate.io');
    expect(ipCache.map.get('198.51.100.10')?.expiresAt).toBe(fixedNow + IP_CACHE_TTL_MS);
  });

  it('classifies iplocate.io native residential IP as residential & native with 7d TTL', async () => {
    const fixedNow = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(fixedNow);
    const ipCache = createMemoryIpCache();
    const calledUrls: string[] = [];

    const mockFetch: typeof fetch = async (input) => {
      const url = extractUrl(input);
      calledUrls.push(url);
      if (url.includes('iplocate.io')) {
        return new Response(
          JSON.stringify({
            country_code: 'US',
            asn: { country_code: 'US', type: 'isp' },
            company: { country_code: 'US', type: 'isp' },
            privacy: { is_hosting: false, is_proxy: false, is_vpn: false, is_abuser: false },
          }),
          { status: 200 },
        );
      }
      return new Response('unexpected', { status: 500 });
    };

    const result = await lookupIpPurityWithCache('198.51.100.20', ipCache, mockFetch);
    expect(result).toEqual({
      country: 'US',
      ispType: 'residential',
      isNative: true,
      fraudScore: 5,
      provider: 'iplocate.io',
    });
    expect(calledUrls).toHaveLength(1);
    expect(ipCache.map.get('198.51.100.20')?.expiresAt).toBe(fixedNow + IP_CACHE_TTL_MS);
  });

  it('fails over to proxycheck.io and supplements isNative via RIPEstat with 7d TTL', async () => {
    const fixedNow = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(fixedNow);
    const ipCache = createMemoryIpCache();
    const calledUrls: string[] = [];
    const targetIp = '198.51.100.30';

    const mockFetch: typeof fetch = async (input) => {
      const url = extractUrl(input);
      calledUrls.push(url);
      if (url.includes('proxycheck.io')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            [targetIp]: { isocode: 'JP', type: 'Residential', risk: 12 },
          }),
          { status: 200 },
        );
      }
      if (url.includes('stat.ripe.net/data/rir-stats-country/data.json')) {
        return new Response(
          JSON.stringify({
            data: { located_resources: [{ resource: targetIp, location: 'JP' }] },
          }),
          { status: 200 },
        );
      }
      return new Response('rate limited', { status: 429 });
    };

    const result = await lookupIpPurityWithCache(targetIp, ipCache, mockFetch);
    expect(result).toEqual({
      country: 'JP',
      ispType: 'residential',
      isNative: true,
      fraudScore: 12,
      provider: 'proxycheck.io',
    });
    expect(calledUrls.map((u) => new URL(u).hostname)).toEqual([
      'www.iplocate.io',
      'api.ipapi.is',
      'proxycheck.io',
      'stat.ripe.net',
    ]);
    expect(ipCache.map.get(targetIp)?.expiresAt).toBe(fixedNow + IP_CACHE_TTL_MS);
  });

  it('fails over to ipquery.io and caches with 12h degraded TTL when RIPEstat fails', async () => {
    const fixedNow = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(fixedNow);
    const ipCache = createMemoryIpCache();
    const calledUrls: string[] = [];
    const targetIp = '2001:db8::40';

    const mockFetch: typeof fetch = async (input) => {
      const url = extractUrl(input);
      calledUrls.push(url);
      if (url.includes('api.ipquery.io')) {
        return new Response(
          JSON.stringify({
            location: { country_code: 'DE' },
            risk: { is_datacenter: false, is_mobile: true, is_vpn: false, risk_score: 18 },
          }),
          { status: 200 },
        );
      }
      if (url.includes('stat.ripe.net')) {
        throw new Error('RIPEstat timeout');
      }
      return new Response('rate limited', { status: 429 });
    };

    const result = await lookupIpPurityWithCache(targetIp, ipCache, mockFetch);
    expect(result).toEqual({
      country: 'DE',
      ispType: 'mobile',
      isNative: null,
      fraudScore: 18,
      provider: 'ipquery.io',
    });
    expect(calledUrls.map((u) => new URL(u).hostname)).toEqual([
      'www.iplocate.io',
      'api.ipapi.is',
      'proxycheck.io',
      'api.ipquery.io',
      'stat.ripe.net',
    ]);
    expect(ipCache.map.get(targetIp)?.expiresAt).toBe(fixedNow + IP_CACHE_DEGRADED_TTL_MS);
  });

  it('falls over across all 5 providers (first 4 fail -> 5th ipwho.is succeeds), caches via the port, and serves the second lookup without HTTP', async () => {
    const fixedNow = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(fixedNow);
    const ipCache = createMemoryIpCache();
    const calledUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = extractUrl(input);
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
      isNative: null,
      provider: 'ipwho.is',
    });
    expect(calledUrls.map((u) => new URL(u).hostname)).toEqual([
      'www.iplocate.io',
      'api.ipapi.is',
      'proxycheck.io',
      'api.ipquery.io',
      'ipwho.is',
      'stat.ripe.net',
    ]);
    expect(ipCache.map.get('203.0.113.55')?.country).toBe('JP');
    expect(ipCache.map.get('203.0.113.55')?.expiresAt).toBe(fixedNow + IP_CACHE_DEGRADED_TTL_MS);

    // Second lookup hits ip_cache without calling fetchFn again
    calledUrls.length = 0;
    const purity2 = await lookupIpPurityWithCache('203.0.113.55', ipCache, mockFetch);
    expect(purity2?.country).toBe('JP');
    expect(calledUrls.length).toBe(0);
  });

  it('returns null and writes nothing to the port when every provider fails', async () => {
    const ipCache = createMemoryIpCache();
    const calledUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      calledUrls.push(extractUrl(input));
      return new Response('rate limited', { status: 429 });
    };
    const purity = await lookupIpPurityWithCache('203.0.113.55', ipCache, mockFetch);
    expect(purity).toBeNull();
    expect(calledUrls.length).toBe(5);
    expect(ipCache.map.size).toBe(0);
  });

  it('deduplicates concurrent lookups for the same exit IP (singleflight)', async () => {
    const ipCache = createMemoryIpCache();
    let fetchCount = 0;
    const mockFetch: typeof fetch = async () => {
      fetchCount += 1;
      await new Promise((r) => setTimeout(r, 25));
      return new Response(
        JSON.stringify({
          country_code: 'US',
          asn: { country_code: 'US', type: 'isp' },
          privacy: { is_hosting: false },
        }),
        { status: 200 },
      );
    };

    const results = await Promise.all([
      lookupIpPurityWithCache('198.51.100.77', ipCache, mockFetch),
      lookupIpPurityWithCache('198.51.100.77', ipCache, mockFetch),
      lookupIpPurityWithCache('198.51.100.77', ipCache, mockFetch),
      lookupIpPurityWithCache('198.51.100.77', ipCache, mockFetch),
    ]);

    expect(fetchCount).toBe(1);
    for (const r of results) {
      expect(r).toMatchObject({ country: 'US', ispType: 'residential', isNative: true });
    }
  });

  it('rejects HTTP 200 error payloads from ipapi.is and does not failover when ipCache.put throws', async () => {
    const calledUrls: string[] = [];
    const failingPutCache: IpCachePort = {
      async get() {
        return null;
      },
      async put() {
        throw new Error('SQLITE_BUSY');
      },
    };
    const mockFetch: typeof fetch = async (input) => {
      const url = extractUrl(input);
      calledUrls.push(url);
      if (url.includes('iplocate.io')) return new Response('rate limit', { status: 429 });
      if (url.includes('ipapi.is')) {
        return new Response(JSON.stringify({ error: 'rate limit exceeded' }), { status: 200 });
      }
      if (url.includes('proxycheck.io')) {
        return new Response(
          JSON.stringify({
            '198.51.100.88': { isocode: 'JP', type: 'Hosting', risk: 30 },
          }),
          { status: 200 },
        );
      }
      if (url.includes('stat.ripe.net')) {
        return new Response(
          JSON.stringify({ data: { located_resources: [{ location: 'JP' }] } }),
          { status: 200 },
        );
      }
      return new Response('unexpected', { status: 500 });
    };

    const purity = await lookupIpPurityWithCache('198.51.100.88', failingPutCache, mockFetch);
    expect(purity).toMatchObject({
      country: 'JP',
      ispType: 'hosting',
      isNative: true,
      provider: 'proxycheck.io',
    });
    // Must NOT fall through to ipquery.io/ipwho.is just because ipCache.put threw
    expect(calledUrls.some((u) => u.includes('ipquery.io') || u.includes('ipwho.is'))).toBe(false);
  });
});
