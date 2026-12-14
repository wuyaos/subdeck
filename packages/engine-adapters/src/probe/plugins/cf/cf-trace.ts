import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

export const cfTracePlugin = definePlugin({
  id: 'cf_trace',
  name: 'Cloudflare 出口与双位置',
  category: 'cf_geo',
  badge: 'CF',
  defaultEnabled: true,
  async run(ctx) {
    try {
      const res = await fetchWithTimeout(
        ctx.proxyFetch,
        'https://www.cloudflare.com/cdn-cgi/trace',
        ctx.timeoutMs,
      );
      if (res.status === 403 || res.status === 503) {
        return {
          cfStatus: 'blocked',
          check: { ok: false, badge: 'CF✗', detail: `HTTP ${res.status}` },
        };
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
      return {
        cfStatus: 'blocked',
        check: { ok: false, badge: 'CF✗', detail: err instanceof Error ? err.message : 'timeout' },
      };
    }
  },
});
