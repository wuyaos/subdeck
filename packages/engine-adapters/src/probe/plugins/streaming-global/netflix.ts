import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

export const netflixPlugin = definePlugin({
  id: 'netflix',
  name: 'Netflix',
  category: 'streaming',
  badge: 'NF',
  defaultEnabled: true,
  async run(ctx) {
    try {
      // 81280792 = licensed non-original title (full unlock); 80018499 = Netflix original
      const res = await fetchWithTimeout(
        ctx.proxyFetch,
        'https://www.netflix.com/title/81280792',
        ctx.timeoutMs,
        {
          redirect: 'manual',
        },
      );
      if (res.status === 200) return { check: { ok: true, badge: 'NF', detail: 'Full' } };
      const orig = await fetchWithTimeout(
        ctx.proxyFetch,
        'https://www.netflix.com/title/80018499',
        ctx.timeoutMs,
        {
          redirect: 'manual',
        },
      );
      if (orig.status === 200)
        return { check: { ok: true, badge: 'NF*', detail: 'Originals only' } };
      return { check: { ok: false, badge: 'NF✗' } };
    } catch {
      return { check: { ok: false, badge: 'NF✗' } };
    }
  },
});
