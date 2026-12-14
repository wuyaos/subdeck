import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

export const dmmPlugin = definePlugin({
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
});
