import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

const CF_TRACE_URLS = [
  'https://www.cloudflare.com/cdn-cgi/trace',
  'https://1.1.1.1/cdn-cgi/trace',
] as const;

export const cfTracePlugin = definePlugin({
  id: 'cf_trace',
  name: 'Cloudflare 出口与双位置',
  category: 'cf_geo',
  badge: 'CF',
  defaultEnabled: true,
  async run(ctx) {
    let lastErr = 'timeout';
    for (const url of CF_TRACE_URLS) {
      try {
        const res = await fetchWithTimeout(ctx.proxyFetch, url, ctx.timeoutMs);
        if (
          res.status === 403 ||
          res.status === 503 ||
          res.headers.get('cf-mitigated') === 'challenge'
        ) {
          void res.body?.cancel().catch(() => {});
          return {
            cfStatus: 'blocked',
            check: { ok: false, badge: 'CF✗', detail: `HTTP ${res.status}` },
          };
        }
        if (!res.ok) {
          void res.body?.cancel().catch(() => {});
          lastErr = `HTTP ${res.status}`;
          continue;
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
          check: {
            ok: Boolean(cfRegion),
            badge: cfRegion ? `CF:${cfRegion}` : 'CF',
            region: cfRegion ?? undefined,
          },
        };
      } catch (err) {
        lastErr = err instanceof Error ? err.message : 'timeout';
      }
    }
    // Network/timeout failure is NOT a confirmed Cloudflare IP block — avoid false `CF拦`
    return {
      cfStatus: 'non_cf',
      check: { ok: false, badge: 'CF?', detail: lastErr },
    };
  },
});
