import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

export const bilibiliHmtPlugin = definePlugin({
  id: 'bilibili_hmt',
  name: 'Bilibili 港澳台',
  category: 'regional',
  badge: 'Bili',
  defaultEnabled: false,
  onlyRegions: ['HK', 'MO', 'TW'],
  async run(ctx) {
    try {
      const res = await fetchWithTimeout(
        ctx.proxyFetch,
        'https://api.bilibili.com/pgc/player/web/playurl?avid=18281381&cid=29892777&qn=0&type=&otype=json&ep_id=183799&fourk=1&fnver=0&fnval=16&module=bangumi',
        ctx.timeoutMs,
      );
      const json = (await res.json()) as { code?: number };
      const ok = json.code === 0;
      return { check: { ok, badge: ok ? 'Bili' : 'Bili✗' } };
    } catch {
      return { check: { ok: false, badge: 'Bili✗' } };
    }
  },
});
