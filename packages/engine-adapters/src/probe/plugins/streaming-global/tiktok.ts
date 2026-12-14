import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

export const tiktokPlugin = definePlugin({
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
      const homeRes = await fetchWithTimeout(
        ctx.proxyFetch,
        'https://www.tiktok.com/',
        ctx.timeoutMs,
      );
      if (homeRes.status !== 200) {
        return { check: { ok: false, badge: 'TK✗', detail: `HTTP ${homeRes.status}` } };
      }
      const body = await homeRes.text();
      const blocked =
        /not available in your country|access denied|region not supported|service is currently unavailable/i.test(
          body,
        );
      const ok = body.length > 0 && !blocked;
      return { check: { ok, badge: ok ? 'TK' : 'TK✗' } };
    } catch {
      return { check: { ok: false, badge: 'TK✗' } };
    }
  },
});
