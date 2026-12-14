import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

export const xTwitterPlugin = definePlugin({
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
});
