import type { IspType } from '@subdeck/shared/models';
import type { IpCachePort } from './port';

export interface IpPurityResult {
  country: string | null;
  ispType: IspType | null;
  isNative: boolean | null;
  fraudScore: number | null;
  provider: string;
}

const IP_CACHE_TTL_MS = 7 * 24 * 60 * 60_000;

/**
 * Lookup IP purity (country / residential ISP / native / fraudScore) with 7-day `ip_cache`
 * and 4-source free API failover (`ipapi.is` -> `proxycheck.io` -> `iplocate.io` -> `ipdata.co`).
 * ip_cache 通过 `IpCachePort` 注入（实现由宿主提供，本包不依赖 db 包）。
 */
export async function lookupIpPurityWithCache(
  ip: string,
  ipCache: IpCachePort,
  fetchFn: typeof fetch = fetch,
): Promise<IpPurityResult | null> {
  const cleanIp = ip.trim();
  if (!cleanIp) return null;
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

  const lookupTimeoutSignal = () => AbortSignal.timeout(4500);

  const providers: Array<{ name: string; run: () => Promise<IpPurityResult | null> }> = [
    {
      name: 'ipapi.is',
      async run() {
        const res = await fetchFn(`https://api.ipapi.is/?q=${encodeURIComponent(cleanIp)}`, {
          signal: lookupTimeoutSignal(),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as {
          location?: { country_code?: string };
          company?: { type?: string };
          asn?: { type?: string; country?: string };
          is_datacenter?: boolean;
          is_proxy?: boolean;
          is_vpn?: boolean;
          is_abuser?: boolean;
        };
        const country = data.location?.country_code?.toUpperCase() ?? null;
        const rawType = (data.company?.type ?? data.asn?.type ?? '').toLowerCase();
        const ispType: IspType =
          rawType === 'isp' || (!data.is_datacenter && rawType === 'residential')
            ? 'residential'
            : rawType === 'business'
              ? 'business'
              : data.is_datacenter
                ? 'hosting'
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
      name: 'iplocate.io',
      async run() {
        const res = await fetchFn(
          `https://www.iplocate.io/api/lookup/${encodeURIComponent(cleanIp)}`,
          {
            signal: lookupTimeoutSignal(),
          },
        );
        if (!res.ok) return null;
        const data = (await res.json()) as {
          country_code?: string;
          privacy?: { is_hosting?: boolean; is_proxy?: boolean; is_vpn?: boolean };
        };
        const ispType: IspType = data.privacy?.is_hosting ? 'hosting' : 'residential';
        const fraudScore =
          (data.privacy?.is_hosting ? 30 : 5) +
          (data.privacy?.is_proxy || data.privacy?.is_vpn ? 25 : 0);
        return {
          country: data.country_code?.toUpperCase() ?? null,
          ispType,
          isNative: null,
          fraudScore: Math.min(100, fraudScore),
          provider: 'iplocate.io',
        };
      },
    },
    {
      name: 'ipdata.co',
      async run() {
        const apiKey =
          typeof globalThis !== 'undefined' &&
          typeof (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
            ?.env?.IPDATA_API_KEY === 'string'
            ? (
                globalThis as { process?: { env?: Record<string, string | undefined> } }
              ).process!.env!.IPDATA_API_KEY!.trim()
            : '';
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
                  : data.threat?.is_datacenter
                    ? 'hosting'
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
        // Keyless 4th failover source (ipwho.is)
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

  for (const p of providers) {
    try {
      const result = await p.run();
      if (result) {
        await ipCache.put(cleanIp, {
          country: result.country,
          ispType: result.ispType,
          isNative: result.isNative,
          fraudScore: result.fraudScore,
          provider: result.provider,
          expiresAt: now + IP_CACHE_TTL_MS,
        });
        return result;
      }
    } catch {
      // Failover to next provider
    }
  }

  return null;
}
