import { ipCache, type DbRuntime } from '@subdeck/db';
import type {
  CfStatus,
  IspType,
  ProbeCategory,
  ProbeCheckResult,
  ProbePluginInfo,
} from '@subdeck/shared/models';
import { eq } from 'drizzle-orm';

export interface ProbePluginContext {
  proxyFetch: (url: string, init?: RequestInit) => Promise<Response>;
  timeoutMs: number;
  exitIp?: string | null;
  exitRegion?: string | null;
  cfRegion?: string | null;
}

export interface ProbePluginExecutionResult {
  check?: ProbeCheckResult;
  exitIp?: string | null;
  exitRegion?: string | null;
  cfStatus?: CfStatus | null;
  cfRegion?: string | null;
  cnRedirect?: boolean;
}

export interface ProbePlugin extends ProbePluginInfo {
  run(ctx: ProbePluginContext): Promise<ProbePluginExecutionResult>;
}

const UA_DESKTOP =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function fetchWithTimeout(
  proxyFetch: (url: string, init?: RequestInit) => Promise<Response>,
  url: string,
  timeoutMs: number,
  init: RequestInit = {},
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await proxyFetch(url, {
      ...init,
      headers: {
        'User-Agent': UA_DESKTOP,
        ...(init.headers ?? {}),
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export const PROBE_PLUGINS: ProbePlugin[] = [
  // 1. CF Geo & Exit IP
  {
    id: 'cf_trace',
    name: 'Cloudflare 出口与双位置',
    category: 'cf_geo',
    badge: 'CF',
    defaultEnabled: true,
    async run(ctx) {
      try {
        const res = await fetchWithTimeout(ctx.proxyFetch, 'https://www.cloudflare.com/cdn-cgi/trace', ctx.timeoutMs);
        if (res.status === 403 || res.status === 503) {
          return { cfStatus: 'blocked', check: { ok: false, badge: 'CF✗', detail: `HTTP ${res.status}` } };
        }
        const text = await res.text();
        const ipMatch = text.match(/^ip=(.+)$/m);
        const locMatch = text.match(/^loc=([A-Z]{2})$/m);
        const exitIp = ipMatch?.[1]?.trim() || null;
        const cfRegion = locMatch?.[1]?.trim() || null;
        return {
          exitIp,
          exitRegion: cfRegion,
          cfRegion,
          cfStatus: cfRegion ? 'ok_same' : 'non_cf',
          check: { ok: Boolean(cfRegion), badge: cfRegion ? `CF:${cfRegion}` : 'CF', region: cfRegion ?? undefined },
        };
      } catch (err) {
        return {
          cfStatus: 'blocked',
          check: { ok: false, badge: 'CF✗', detail: err instanceof Error ? err.message : 'timeout' },
        };
      }
    },
  },
  {
    id: 'cn_redirect',
    name: 'Google/YouTube 防送中检测',
    category: 'cf_geo',
    badge: 'NoCN',
    defaultEnabled: true,
    async run(ctx) {
      try {
        const [googleRes, ytRes] = await Promise.allSettled([
          fetchWithTimeout(
            ctx.proxyFetch,
            'https://www.google.com/search?q=test&hl=en',
            ctx.timeoutMs,
            { redirect: 'manual' },
          ),
          fetchWithTimeout(ctx.proxyFetch, 'https://www.youtube.com/premium', ctx.timeoutMs),
        ]);

        let hasResponse = false;
        if (googleRes.status === 'fulfilled') {
          hasResponse = true;
          const loc = googleRes.value.headers.get('location') ?? '';
          if (/google\.cn|google\.com\.hk|\/sorry\//i.test(loc)) {
            return {
              cnRedirect: true,
              check: { ok: false, badge: '送中', detail: loc },
            };
          }
          if (googleRes.value.ok) {
            const gBody = await googleRes.value.text();
            if (/"countryCode"\s*:\s*"CN"|"GL"\s*:\s*"CN"/i.test(gBody)) {
              return {
                cnRedirect: true,
                check: { ok: false, badge: '送中', detail: 'Google CN region' },
              };
            }
          }
        }

        if (ytRes.status === 'fulfilled') {
          hasResponse = true;
          if (ytRes.value.ok) {
            const ytBody = await ytRes.value.text();
            if (/"countryCode"\s*:\s*"CN"|"GL"\s*:\s*"CN"/i.test(ytBody)) {
              return {
                cnRedirect: true,
                check: { ok: false, badge: '送中', detail: 'YouTube CN region' },
              };
            }
          }
        }

        if (!hasResponse) {
          return { cnRedirect: false, check: { ok: false, badge: 'NoCN?' } };
        }
        return {
          cnRedirect: false,
          check: { ok: true, badge: 'NoCN' },
        };
      } catch {
        return { cnRedirect: false, check: { ok: false, badge: 'NoCN?' } };
      }
    },
  },

  // 2. AI Unlock
  {
    id: 'openai',
    name: 'OpenAI / ChatGPT',
    category: 'ai',
    badge: 'GPT⁺',
    defaultEnabled: true,
    async run(ctx) {
      try {
        const [apiRes, webRes] = await Promise.allSettled([
          fetchWithTimeout(ctx.proxyFetch, 'https://api.openai.com/v1/models', ctx.timeoutMs),
          fetchWithTimeout(ctx.proxyFetch, 'https://chatgpt.com/cdn-cgi/trace', ctx.timeoutMs),
        ]);
        const apiOk =
          apiRes.status === 'fulfilled' &&
          (apiRes.value.status === 200 || apiRes.value.status === 401);
        let webOk = false;
        let region: string | undefined;
        if (webRes.status === 'fulfilled' && webRes.value.ok) {
          const text = await webRes.value.text();
          region = text.match(/^loc=([A-Z]{2})$/m)?.[1];
          webOk = Boolean(region && !['CN', 'HK', 'MO', 'RU', 'BY', 'KP', 'IR'].includes(region));
        }
        if (apiOk && webOk) return { check: { ok: true, badge: 'GPT⁺', region } };
        if (apiOk) return { check: { ok: true, badge: 'GPT', region, detail: 'API only' } };
        return { check: { ok: false, badge: 'GPT✗', region } };
      } catch {
        return { check: { ok: false, badge: 'GPT✗' } };
      }
    },
  },
  {
    id: 'claude',
    name: 'Anthropic Claude',
    category: 'ai',
    badge: 'Claude',
    defaultEnabled: true,
    async run(ctx) {
      try {
        const res = await fetchWithTimeout(ctx.proxyFetch, 'https://claude.ai/cdn-cgi/trace', ctx.timeoutMs);
        if (!res.ok) return { check: { ok: false, badge: 'Claude✗' } };
        const text = await res.text();
        const region = text.match(/^loc=([A-Z]{2})$/m)?.[1];
        const ok = Boolean(region && !['CN', 'HK', 'MO', 'RU', 'BY', 'KP', 'IR'].includes(region));
        return { check: { ok, badge: ok ? 'Claude' : 'Claude✗', region } };
      } catch {
        return { check: { ok: false, badge: 'Claude✗' } };
      }
    },
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    category: 'ai',
    badge: 'GM',
    defaultEnabled: true,
    async run(ctx) {
      try {
        const res = await fetchWithTimeout(ctx.proxyFetch, 'https://gemini.google.com', ctx.timeoutMs);
        const body = await res.text();
        const ok = res.ok && !/isn't supported in your country|not available in your country/i.test(body);
        return { check: { ok, badge: ok ? 'GM' : 'GM✗' } };
      } catch {
        return { check: { ok: false, badge: 'GM✗' } };
      }
    },
  },
  {
    id: 'copilot',
    name: 'GitHub Copilot',
    category: 'ai',
    badge: 'CP',
    defaultEnabled: false,
    async run(ctx) {
      try {
        const res = await fetchWithTimeout(ctx.proxyFetch, 'https://api.githubcopilot.com/_ping', ctx.timeoutMs);
        const ok = res.status === 200;
        return { check: { ok, badge: ok ? 'CP' : 'CP✗' } };
      } catch {
        return { check: { ok: false, badge: 'CP✗' } };
      }
    },
  },

  // 3. International Streaming
  {
    id: 'netflix',
    name: 'Netflix',
    category: 'streaming',
    badge: 'NF',
    defaultEnabled: true,
    async run(ctx) {
      try {
        // 81280792 = licensed non-original title (full unlock); 80018499 = Netflix original
        const res = await fetchWithTimeout(ctx.proxyFetch, 'https://www.netflix.com/title/81280792', ctx.timeoutMs, {
          redirect: 'manual',
        });
        if (res.status === 200) return { check: { ok: true, badge: 'NF', detail: 'Full' } };
        const orig = await fetchWithTimeout(ctx.proxyFetch, 'https://www.netflix.com/title/80018499', ctx.timeoutMs, {
          redirect: 'manual',
        });
        if (orig.status === 200) return { check: { ok: true, badge: 'NF*', detail: 'Originals only' } };
        return { check: { ok: false, badge: 'NF✗' } };
      } catch {
        return { check: { ok: false, badge: 'NF✗' } };
      }
    },
  },
  {
    id: 'disney',
    name: 'Disney+',
    category: 'streaming',
    badge: 'D+',
    defaultEnabled: true,
    async run(ctx) {
      try {
        const res = await fetchWithTimeout(ctx.proxyFetch, 'https://www.disneyplus.com/', ctx.timeoutMs, {
          redirect: 'manual',
        });
        const loc = res.headers.get('location') ?? '';
        const ok = (res.status === 200 || res.status === 301 || res.status === 302) && !loc.includes('unavailable');
        return { check: { ok, badge: ok ? 'D+' : 'D+✗' } };
      } catch {
        return { check: { ok: false, badge: 'D+✗' } };
      }
    },
  },
  {
    id: 'youtube',
    name: 'YouTube Premium',
    category: 'streaming',
    badge: 'YT',
    defaultEnabled: true,
    async run(ctx) {
      try {
        const res = await fetchWithTimeout(ctx.proxyFetch, 'https://www.youtube.com/premium', ctx.timeoutMs);
        const body = await res.text();
        const ok = res.ok && !/YouTube Premium is not available in your country/i.test(body);
        return { check: { ok, badge: ok ? 'YT' : 'YT✗' } };
      } catch {
        return { check: { ok: false, badge: 'YT✗' } };
      }
    },
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    category: 'streaming',
    badge: 'TK',
    defaultEnabled: false,
    async run(ctx) {
      try {
        const traceRes = await fetchWithTimeout(
          ctx.proxyFetch,
          'https://www.tiktok.com/cdn-cgi/trace',
          ctx.timeoutMs,
        );
        if (traceRes.status === 200) {
          const text = await traceRes.text();
          const region = text.match(/^loc=([A-Z]{2})$/m)?.[1];
          if (region) {
            const ok = !['CN', 'HK', 'MO', 'IN', 'RU'].includes(region);
            return { check: { ok, badge: ok ? 'TK' : 'TK✗', region } };
          }
        }
        const homeRes = await fetchWithTimeout(ctx.proxyFetch, 'https://www.tiktok.com/', ctx.timeoutMs);
        if (homeRes.status !== 200) {
          return { check: { ok: false, badge: 'TK✗', detail: `HTTP ${homeRes.status}` } };
        }
        const body = await homeRes.text();
        const blocked = /not available in your country|access denied|region not supported|service is currently unavailable/i.test(
          body,
        );
        const ok = body.length > 0 && !blocked;
        return { check: { ok, badge: ok ? 'TK' : 'TK✗' } };
      } catch {
        return { check: { ok: false, badge: 'TK✗' } };
      }
    },
  },

  // 4. Regional Streaming (onlyRegions auto-skip for US/EU nodes!)
  {
    id: 'bilibili_hmt',
    name: 'Bilibili 港澳台',
    category: 'regional',
    badge: 'Bili',
    defaultEnabled: false,
    onlyRegions: ['HK', 'MO', 'TW'],
    async run(ctx) {
      try {
        const res = await fetchWithTimeout(
          ctx.proxyFetch,
          'https://api.bilibili.com/pgc/player/web/playurl?avid=18281381&cid=29892777&qn=0&type=&otype=json&ep_id=183799&fourk=1&fnver=0&fnval=16&module=bangumi',
          ctx.timeoutMs,
        );
        const json = (await res.json()) as { code?: number };
        const ok = json.code === 0;
        return { check: { ok, badge: ok ? 'Bili' : 'Bili✗' } };
      } catch {
        return { check: { ok: false, badge: 'Bili✗' } };
      }
    },
  },
  {
    id: 'bahamut',
    name: '巴哈姆特动画疯',
    category: 'regional',
    badge: 'Baha',
    defaultEnabled: false,
    onlyRegions: ['TW'],
    async run(ctx) {
      try {
        const res = await fetchWithTimeout(ctx.proxyFetch, 'https://ani.gamer.com.tw/ajax/getdeviceid.php', ctx.timeoutMs);
        if (!res.ok) return { check: { ok: false, badge: 'Baha✗' } };
        const json = (await res.json()) as { deviceid?: string };
        const ok = typeof json.deviceid === 'string' && json.deviceid.trim().length > 0;
        return { check: { ok, badge: ok ? 'Baha' : 'Baha✗' } };
      } catch {
        return { check: { ok: false, badge: 'Baha✗' } };
      }
    },
  },
  {
    id: 'abema',
    name: 'AbemaTV',
    category: 'regional',
    badge: 'Abema',
    defaultEnabled: false,
    onlyRegions: ['JP'],
    async run(ctx) {
      try {
        const res = await fetchWithTimeout(ctx.proxyFetch, 'https://api.abema.io/v1/ip/check?device=android', ctx.timeoutMs);
        const text = await res.text();
        const ok = text.includes('JP');
        return { check: { ok, badge: ok ? 'Abema' : 'Abema✗' } };
      } catch {
        return { check: { ok: false, badge: 'Abema✗' } };
      }
    },
  },
  {
    id: 'dmm',
    name: 'DMM',
    category: 'regional',
    badge: 'DMM',
    defaultEnabled: false,
    onlyRegions: ['JP'],
    async run(ctx) {
      try {
        const res = await fetchWithTimeout(ctx.proxyFetch, 'https://www.dmm.co.jp/', ctx.timeoutMs, {
          redirect: 'manual',
        });
        const loc = res.headers.get('location') ?? '';
        const ok = res.status < 400 && !loc.includes('not-available-in-your-region');
        return { check: { ok, badge: ok ? 'DMM' : 'DMM✗' } };
      } catch {
        return { check: { ok: false, badge: 'DMM✗' } };
      }
    },
  },

  // 5. Scrape / Anti-Bot
  {
    id: 'x_twitter',
    name: 'X (Twitter)',
    category: 'scrape',
    badge: 'X',
    defaultEnabled: false,
    async run(ctx) {
      try {
        const res = await fetchWithTimeout(ctx.proxyFetch, 'https://x.com/robots.txt', ctx.timeoutMs);
        const ok = res.ok;
        return { check: { ok, badge: ok ? 'X' : 'X✗' } };
      } catch {
        return { check: { ok: false, badge: 'X✗' } };
      }
    },
  },
  {
    id: 'tmdb',
    name: 'TMDB 刮削源',
    category: 'scrape',
    badge: 'Scrape',
    defaultEnabled: false,
    async run(ctx) {
      try {
        const res = await fetchWithTimeout(ctx.proxyFetch, 'https://www.themoviedb.org/robots.txt', ctx.timeoutMs);
        const ok = res.ok;
        return { check: { ok, badge: ok ? 'Scrape' : 'Scrape✗' } };
      } catch {
        return { check: { ok: false, badge: 'Scrape✗' } };
      }
    },
  },
];

export const PROBE_PLUGIN_INFOS: ProbePluginInfo[] = PROBE_PLUGINS.map(
  ({ id, name, category, badge, defaultEnabled, onlyRegions }) => ({
    id,
    name,
    category: category as ProbeCategory,
    badge,
    defaultEnabled,
    ...(onlyRegions ? { onlyRegions } : {}),
  }),
);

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
 */
export async function lookupIpPurityWithCache(
  ip: string,
  dbRuntime: DbRuntime,
  fetchFn: typeof fetch = fetch,
): Promise<IpPurityResult | null> {
  const cleanIp = ip.trim();
  if (!cleanIp) return null;
  const now = Date.now();

  const cached = await dbRuntime.db
    .select()
    .from(ipCache)
    .where(eq(ipCache.ip, cleanIp))
    .get();

  if (cached && cached.expiresAt > now) {
    return {
      country: cached.country,
      ispType: (cached.ispType as IspType | null) ?? null,
      isNative: cached.isNative === null ? null : cached.isNative === 1,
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
        return { country, ispType, isNative, fraudScore: Math.min(100, fraudScore), provider: 'ipapi.is' };
      },
    },
    {
      name: 'proxycheck.io',
      async run() {
        const res = await fetchFn(`https://proxycheck.io/v2/${encodeURIComponent(cleanIp)}?vpn=1&asn=1&risk=1`, {
          signal: lookupTimeoutSignal(),
        });
        if (!res.ok) return null;
        const json = (await res.json()) as Record<string, { isocode?: string; type?: string; risk?: number }>;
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
        const res = await fetchFn(`https://www.iplocate.io/api/lookup/${encodeURIComponent(cleanIp)}`, {
          signal: lookupTimeoutSignal(),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as {
          country_code?: string;
          privacy?: { is_hosting?: boolean; is_proxy?: boolean; is_vpn?: boolean };
        };
        const ispType: IspType = data.privacy?.is_hosting ? 'hosting' : 'residential';
        const fraudScore = (data.privacy?.is_hosting ? 30 : 5) + (data.privacy?.is_proxy || data.privacy?.is_vpn ? 25 : 0);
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
          typeof (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.IPDATA_API_KEY ===
            'string'
            ? (globalThis as { process?: { env?: Record<string, string | undefined> } }).process!.env!.IPDATA_API_KEY!.trim()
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
        const isHosting = /cloud|hosting|datacenter|amazon|google|microsoft|digitalocean|vultr|linode|ovh|hetzner|choopa|oracle|alibaba|tencent/i.test(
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
        await dbRuntime.db
          .insert(ipCache)
          .values({
            ip: cleanIp,
            country: result.country,
            asn: null,
            org: null,
            ispType: result.ispType,
            isNative: result.isNative === null ? null : result.isNative ? 1 : 0,
            fraudScore: result.fraudScore,
            provider: result.provider,
            expiresAt: now + IP_CACHE_TTL_MS,
          })
          .onConflictDoUpdate({
            target: ipCache.ip,
            set: {
              country: result.country,
              ispType: result.ispType,
              isNative: result.isNative === null ? null : result.isNative ? 1 : 0,
              fraudScore: result.fraudScore,
              provider: result.provider,
              expiresAt: now + IP_CACHE_TTL_MS,
            },
          });
        return result;
      }
    } catch {
      // Failover to next provider
    }
  }

  return null;
}
