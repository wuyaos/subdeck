import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

export const bahamutPlugin = definePlugin({
  id: 'bahamut',
  name: '巴哈姆特动画疯',
  category: 'regional',
  badge: 'Baha',
  defaultEnabled: false,
  onlyRegions: ['TW'],
  async run(ctx) {
    try {
      const res = await fetchWithTimeout(
        ctx.proxyFetch,
        'https://ani.gamer.com.tw/ajax/getdeviceid.php',
        ctx.timeoutMs,
      );
      if (!res.ok) return { check: { ok: false, badge: 'Baha✗' } };
      const json = (await res.json()) as { deviceid?: string };
      const ok = typeof json.deviceid === 'string' && json.deviceid.trim().length > 0;
      return { check: { ok, badge: ok ? 'Baha' : 'Baha✗' } };
    } catch {
      return { check: { ok: false, badge: 'Baha✗' } };
    }
  },
});
