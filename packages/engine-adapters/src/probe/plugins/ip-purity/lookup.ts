import type { IspType } from '@subdeck/shared/models';
import type { IpCachePort } from './port';

export interface IpPurityResult {
  country: string | null;
  ispType: IspType | null;
  isNative: boolean | null;
  fraudScore: number | null;
  provider: string;
}

export const IP_CACHE_TTL_MS = 7 * 24 * 60 * 60_000;
export const IP_CACHE_DEGRADED_TTL_MS = 12 * 60 * 60_000;

/** Per-IpCachePort in-flight deduplication (singleflight) so concurrent workers sharing an exit IP query upstream once. */
const inFlightByCache = new WeakMap<IpCachePort, Map<string, Promise<IpPurityResult | null>>>();

function getInFlightMap(ipCache: IpCachePort): Map<string, Promise<IpPurityResult | null>> {
  let map = inFlightByCache.get(ipCache);
  if (!map) {
    map = new Map();
    inFlightByCache.set(ipCache, map);
  }
  return map;
}

function readEnv(key: string): string {
  if (typeof globalThis === 'undefined') return '';
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env;
  return (env?.[key] ?? '').trim();
}

async function lookupRipeStatCountry(
  cleanIp: string,
  fetchFn: typeof fetch,
): Promise<string | null> {
  try {
    const res = await fetchFn(
      `https://stat.ripe.net/data/rir-stats-country/data.json?resource=${encodeURIComponent(cleanIp)}`,
      { signal: AbortSignal.timeout(3000) },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: { located_resources?: Array<{ location?: string }> };
    };
    const loc = json.data?.located_resources?.[0]?.location?.trim().toUpperCase();
    if (loc && /^[A-Z]{2}$/.test(loc)) {
      return loc;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Lookup IP purity (country / residential ISP / native / fraudScore) with two-tier `ip_cache`
 * (7d complete / 12h degraded) and 5-level free API failover
 * (`iplocate.io` -> `ipapi.is` -> `proxycheck.io` -> `ipquery.io` -> `ipdata.co`/`ipwho.is`),
 * plus RIPEstat `rir-stats-country` supplement when `isNative` is unknown.
 * ip_cache 通过 `IpCachePort` 注入（实现由宿主提供，本包不依赖 db 包）。
 */
export async function lookupIpPurityWithCache(
  ip: string,
  ipCache: IpCachePort,
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<IpPurityResult | null> {
  const cleanIp = ip.trim();
  if (!cleanIp || signal?.aborted) return null;
  const now = Date.now();

  const cached = await ipCache.get(cleanIp);

  if (cached && cached.expiresAt > now) {
    return {
      country: cached.country,
      ispType: cached.ispType ?? null,
      isNative: cached.isNative,
      fraudScore: cached.fraudScore,
      provider: cached.provider ?? 'cache',
    };
  }

  const inFlight = getInFlightMap(ipCache);
  const existing = inFlight.get(cleanIp);
  if (existing) {
    return existing;
  }

  const work = (async (): Promise<IpPurityResult | null> => {
    const lookupTimeoutSignal = () =>
      signal ? AbortSignal.any([signal, AbortSignal.timeout(4500)]) : AbortSignal.timeout(4500);

    const providers: Array<{ name: string; run: () => Promise<IpPurityResult | null> }> = [
      {
        name: 'iplocate.io',
        async run() {
          const apiKey = readEnv('IPLOCATE_API_KEY');
          const url = apiKey
            ? `https://www.iplocate.io/api/lookup/${encodeURIComponent(cleanIp)}?apikey=${encodeURIComponent(apiKey)}`
            : `https://www.iplocate.io/api/lookup/${encodeURIComponent(cleanIp)}`;
          const res = await fetchFn(url, {
            signal: lookupTimeoutSignal(),
          });
          if (!res.ok) return null;
          const data = (await res.json()) as {
            country_code?: string;
            asn?: { country_code?: string; type?: string };
            company?: { country_code?: string; type?: string };
            privacy?: {
              is_hosting?: boolean;
              is_proxy?: boolean;
              is_vpn?: boolean;
              is_abuser?: boolean;
            };
            error?: string;
          };
          if (data.error) return null;
          const country = data.country_code?.trim().toUpperCase() || null;
          const regCountry =
            (data.asn?.country_code?.trim() || data.company?.country_code?.trim())?.toUpperCase() ||
            null;
          const isNative = country && regCountry ? country === regCountry : null;
          const companyType = (data.company?.type ?? '').toLowerCase();
          const asnType = (data.asn?.type ?? '').toLowerCase();
          const isHosting = Boolean(data.privacy?.is_hosting) || companyType === 'hosting';
          const ispType: IspType = isHosting
            ? 'hosting'
            : companyType === 'business' || asnType === 'business'
              ? 'business'
              : companyType === 'isp' || asnType === 'isp' || data.privacy?.is_hosting === false
                ? 'residential'
                : 'hosting';
          const fraudScore = Math.min(
            100,
            (isHosting ? 35 : 5) +
              (data.privacy?.is_proxy || data.privacy?.is_vpn ? 25 : 0) +
              (data.privacy?.is_abuser ? 30 : 0),
          );
          return {
            country,
            ispType,
            isNative,
            fraudScore,
            provider: 'iplocate.io',
          };
        },
      },
      {
        name: 'ipapi.is',
        async run() {
          const apiKey = readEnv('IPAPI_IS_KEY');
          const url = apiKey
            ? `https://api.ipapi.is/?q=${encodeURIComponent(cleanIp)}&key=${encodeURIComponent(apiKey)}`
            : `https://api.ipapi.is/?q=${encodeURIComponent(cleanIp)}`;
          const res = await fetchFn(url, {
            signal: lookupTimeoutSignal(),
          });
          if (!res.ok) return null;
          const data = (await res.json()) as {
            error?: string;
            location?: { country_code?: string };
            company?: { type?: string };
            asn?: { type?: string; country?: string };
            is_datacenter?: boolean;
            is_proxy?: boolean;
            is_vpn?: boolean;
            is_abuser?: boolean;
          };
          if (data.error || (!data.location?.country_code && !data.asn && !data.company)) {
            return null;
          }
          const country = data.location?.country_code?.toUpperCase() ?? null;
          const rawType = (data.company?.type ?? data.asn?.type ?? '').toLowerCase();
          const ispType: IspType =
            rawType === 'isp' || (!data.is_datacenter && rawType === 'residential')
              ? 'residential'
              : rawType === 'business'
                ? 'business'
                : 'hosting';
          const isNative =
            country && data.asn?.country ? country === data.asn.country.toUpperCase() : null;
          let fraudScore = data.is_datacenter ? 35 : 5;
          if (data.is_proxy || data.is_vpn) fraudScore += 25;
          if (data.is_abuser) fraudScore += 30;
          return {
            country,
            ispType,
            isNative,
            fraudScore: Math.min(100, fraudScore),
            provider: 'ipapi.is',
          };
        },
      },
      {
        name: 'proxycheck.io',
        async run() {
          const res = await fetchFn(
            `https://proxycheck.io/v2/${encodeURIComponent(cleanIp)}?vpn=1&asn=1&risk=1`,
            {
              signal: lookupTimeoutSignal(),
            },
          );
          if (!res.ok) return null;
          const json = (await res.json()) as Record<
            string,
            { isocode?: string; type?: string; risk?: number }
          >;
          const rec = json[cleanIp];
          if (!rec) return null;
          const ispType: IspType = /residential/i.test(rec.type ?? '') ? 'residential' : 'hosting';
          return {
            country: rec.isocode?.toUpperCase() ?? null,
            ispType,
            isNative: null,
            fraudScore: typeof rec.risk === 'number' ? Math.min(100, rec.risk) : null,
            provider: 'proxycheck.io',
          };
        },
      },
      {
        name: 'ipquery.io',
        async run() {
          const res = await fetchFn(`https://api.ipquery.io/${encodeURIComponent(cleanIp)}`, {
            signal: lookupTimeoutSignal(),
          });
          if (!res.ok) return null;
          const data = (await res.json()) as {
            error?: string;
            location?: { country_code?: string };
            risk?: {
              is_datacenter?: boolean;
              is_vpn?: boolean;
              is_proxy?: boolean;
              is_mobile?: boolean;
              risk_score?: number;
            };
          };
          if (data.error || (!data.location?.country_code && !data.risk)) return null;
          const country = data.location?.country_code?.trim().toUpperCase() || null;
          const ispType: IspType | null = !data.risk
            ? null
            : data.risk.is_datacenter
              ? 'hosting'
              : data.risk.is_mobile
                ? 'mobile'
                : 'residential';
          const fraudScore = !data.risk
            ? null
            : typeof data.risk.risk_score === 'number' && data.risk.risk_score > 0
              ? Math.min(100, data.risk.risk_score)
              : Math.min(
                  100,
                  (data.risk.is_datacenter ? 35 : 5) +
                    (data.risk.is_vpn || data.risk.is_proxy ? 25 : 0),
                );
          return {
            country,
            ispType,
            isNative: null,
            fraudScore,
            provider: 'ipquery.io',
          };
        },
      },
      {
        name: 'ipdata.co',
        async run() {
          const apiKey = readEnv('IPDATA_API_KEY');
          if (apiKey) {
            const res = await fetchFn(
              `https://api.ipdata.co/${encodeURIComponent(cleanIp)}?api-key=${encodeURIComponent(apiKey)}`,
              { signal: lookupTimeoutSignal() },
            );
            if (res.ok) {
              const data = (await res.json()) as {
                country_code?: string;
                asn?: { type?: string };
                threat?: { is_datacenter?: boolean; is_proxy?: boolean; is_known_abuser?: boolean };
              };
              const rawType = (data.asn?.type ?? '').toLowerCase();
              const ispType: IspType =
                rawType === 'isp'
                  ? 'residential'
                  : rawType === 'business'
                    ? 'business'
                    : 'hosting';
              let fraudScore = data.threat?.is_datacenter ? 35 : 5;
              if (data.threat?.is_proxy) fraudScore += 25;
              if (data.threat?.is_known_abuser) fraudScore += 30;
              return {
                country: data.country_code?.toUpperCase() ?? null,
                ispType,
                isNative: null,
                fraudScore: Math.min(100, fraudScore),
                provider: 'ipdata.co',
              };
            }
          }
          // Keyless 5th failover source (ipwho.is)
          const res = await fetchFn(`https://ipwho.is/${encodeURIComponent(cleanIp)}`, {
            signal: lookupTimeoutSignal(),
          });
          if (!res.ok) return null;
          const data = (await res.json()) as {
            success?: boolean;
            country_code?: string;
            connection?: { isp?: string; org?: string };
          };
          if (data.success === false) return null;
          const orgText = `${data.connection?.isp ?? ''} ${data.connection?.org ?? ''}`;
          const isHosting =
            /cloud|hosting|datacenter|amazon|google|microsoft|digitalocean|vultr|linode|ovh|hetzner|choopa|oracle|alibaba|tencent/i.test(
              orgText,
            );
          return {
            country: data.country_code?.toUpperCase() ?? null,
            ispType: isHosting ? 'hosting' : 'residential',
            isNative: null,
            fraudScore: isHosting ? 30 : 10,
            provider: 'ipwho.is',
          };
        },
      },
    ];

    let resolved: IpPurityResult | null = null;
    for (const p of providers) {
      if (signal?.aborted) return null;
      try {
        const result = await p.run();
        if (result) {
          resolved = result;
          break;
        }
      } catch {
        // Failover to next provider
      }
    }

    if (!resolved || signal?.aborted) {
      return null;
    }

    if (resolved.country && resolved.isNative === null) {
      const ripeCountry = await lookupRipeStatCountry(cleanIp, fetchFn);
      if (ripeCountry) {
        resolved.isNative = resolved.country.toUpperCase() === ripeCountry;
      }
    }

    const ttlMs =
      resolved.isNative !== null && resolved.fraudScore !== null
        ? IP_CACHE_TTL_MS
        : IP_CACHE_DEGRADED_TTL_MS;
    try {
      await ipCache.put(cleanIp, {
        country: resolved.country,
        ispType: resolved.ispType,
        isNative: resolved.isNative,
        fraudScore: resolved.fraudScore,
        provider: resolved.provider,
        expiresAt: now + ttlMs,
      });
    } catch {
      // Cache persistence failure must not discard a valid lookup or trigger redundant failover
    }
    return resolved;
  })();

  inFlight.set(cleanIp, work);
  try {
    return await work;
  } finally {
    if (inFlight.get(cleanIp) === work) {
      inFlight.delete(cleanIp);
    }
  }
}
