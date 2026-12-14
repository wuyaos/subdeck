import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

export const disneyPlugin = definePlugin({
  id: 'disney',
  name: 'Disney+',
  category: 'streaming',
  badge: 'D+',
  defaultEnabled: true,
  async run(ctx) {
    try {
      const res = await fetchWithTimeout(
        ctx.proxyFetch,
        'https://www.disneyplus.com/',
        ctx.timeoutMs,
        {
          redirect: 'manual',
        },
      );
      const loc = res.headers.get('location') ?? '';
      const ok =
        (res.status === 200 || res.status === 301 || res.status === 302) &&
        !loc.includes('unavailable');
      return { check: { ok, badge: ok ? 'D+' : 'D+✗' } };
    } catch {
      return { check: { ok: false, badge: 'D+✗' } };
    }
  },
});
