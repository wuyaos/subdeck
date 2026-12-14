import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

export const tmdbPlugin = definePlugin({
  id: 'tmdb',
  name: 'TMDB 刮削源',
  category: 'scrape',
  badge: 'Scrape',
  defaultEnabled: false,
  async run(ctx) {
    try {
      const res = await fetchWithTimeout(
        ctx.proxyFetch,
        'https://www.themoviedb.org/robots.txt',
        ctx.timeoutMs,
      );
      const ok = res.ok;
      return { check: { ok, badge: ok ? 'Scrape' : 'Scrape✗' } };
    } catch {
      return { check: { ok: false, badge: 'Scrape✗' } };
    }
  },
});
