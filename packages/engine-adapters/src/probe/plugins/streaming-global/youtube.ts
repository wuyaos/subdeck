import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

export const youtubePlugin = definePlugin({
  id: 'youtube',
  name: 'YouTube Premium',
  category: 'streaming',
  badge: 'YT',
  defaultEnabled: true,
  async run(ctx) {
    try {
      const res = await fetchWithTimeout(
        ctx.proxyFetch,
        'https://www.youtube.com/premium',
        ctx.timeoutMs,
      );
      const body = await res.text();
      const ok = res.ok && !/YouTube Premium is not available in your country/i.test(body);
      return { check: { ok, badge: ok ? 'YT' : 'YT✗' } };
    } catch {
      return { check: { ok: false, badge: 'YT✗' } };
    }
  },
});
