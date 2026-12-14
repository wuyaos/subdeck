import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

export const claudePlugin = definePlugin({
  id: 'claude',
  name: 'Anthropic Claude',
  category: 'ai',
  badge: 'Claude',
  defaultEnabled: true,
  async run(ctx) {
    try {
      const res = await fetchWithTimeout(
        ctx.proxyFetch,
        'https://claude.ai/cdn-cgi/trace',
        ctx.timeoutMs,
      );
      if (!res.ok) return { check: { ok: false, badge: 'Claude✗' } };
      const text = await res.text();
      const region = text.match(/^loc=([A-Z]{2})$/m)?.[1];
      const ok = Boolean(region && !['CN', 'HK', 'MO', 'RU', 'BY', 'KP', 'IR'].includes(region));
      return { check: { ok, badge: ok ? 'Claude' : 'Claude✗', region } };
    } catch {
      return { check: { ok: false, badge: 'Claude✗' } };
    }
  },
});
