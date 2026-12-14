import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

export const geminiPlugin = definePlugin({
  id: 'gemini',
  name: 'Google Gemini',
  category: 'ai',
  badge: 'GM',
  defaultEnabled: true,
  async run(ctx) {
    try {
      const res = await fetchWithTimeout(
        ctx.proxyFetch,
        'https://gemini.google.com',
        ctx.timeoutMs,
      );
      const body = await res.text();
      const ok =
        res.ok && !/isn't supported in your country|not available in your country/i.test(body);
      return { check: { ok, badge: ok ? 'GM' : 'GM✗' } };
    } catch {
      return { check: { ok: false, badge: 'GM✗' } };
    }
  },
});
