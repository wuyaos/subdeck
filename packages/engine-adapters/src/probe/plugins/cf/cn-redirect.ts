import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

export const cnRedirectPlugin = definePlugin({
  id: 'cn_redirect',
  name: 'Google/YouTube 防送中检测',
  category: 'cf_geo',
  badge: 'NoCN',
  defaultEnabled: true,
  async run(ctx) {
    try {
      const [googleRes, ytRes] = await Promise.allSettled([
        fetchWithTimeout(
          ctx.proxyFetch,
          'https://www.google.com/search?q=test&hl=en',
          ctx.timeoutMs,
          { redirect: 'manual' },
        ),
        fetchWithTimeout(ctx.proxyFetch, 'https://www.youtube.com/premium', ctx.timeoutMs),
      ]);

      let hasResponse = false;
      if (googleRes.status === 'fulfilled') {
        hasResponse = true;
        const loc = googleRes.value.headers.get('location') ?? '';
        if (/\/sorry\//i.test(loc)) {
          return {
            cnRedirect: true,
            check: { ok: false, badge: 'G拦', detail: loc },
          };
        }
        if (/google\.cn|google\.com\.hk/i.test(loc)) {
          return {
            cnRedirect: true,
            check: { ok: false, badge: '送中', detail: loc },
          };
        }
        if (googleRes.value.ok) {
          const gBody = await googleRes.value.text();
          if (/"countryCode"\s*:\s*"CN"|"GL"\s*:\s*"CN"/i.test(gBody)) {
            return {
              cnRedirect: true,
              check: { ok: false, badge: '送中', detail: 'Google CN region' },
            };
          }
        }
      }

      if (ytRes.status === 'fulfilled') {
        hasResponse = true;
        if (ytRes.value.ok) {
          const ytBody = await ytRes.value.text();
          if (/"countryCode"\s*:\s*"CN"|"GL"\s*:\s*"CN"/i.test(ytBody)) {
            return {
              cnRedirect: true,
              check: { ok: false, badge: '送中', detail: 'YouTube CN region' },
            };
          }
        }
      }

      if (!hasResponse) {
        return { cnRedirect: false, check: { ok: false, badge: 'NoCN?' } };
      }
      return {
        cnRedirect: false,
        check: { ok: true, badge: 'NoCN' },
      };
    } catch {
      return { cnRedirect: false, check: { ok: false, badge: 'NoCN?' } };
    }
  },
});
