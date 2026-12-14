import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

export const abemaPlugin = definePlugin({
  id: 'abema',
  name: 'AbemaTV',
  category: 'regional',
  badge: 'Abema',
  defaultEnabled: false,
  onlyRegions: ['JP'],
  async run(ctx) {
    try {
      const res = await fetchWithTimeout(
        ctx.proxyFetch,
        'https://api.abema.io/v1/ip/check?device=android',
        ctx.timeoutMs,
      );
      const text = await res.text();
      const ok = text.includes('JP');
      return { check: { ok, badge: ok ? 'Abema' : 'Abema✗' } };
    } catch {
      return { check: { ok: false, badge: 'Abema✗' } };
    }
  },
});
