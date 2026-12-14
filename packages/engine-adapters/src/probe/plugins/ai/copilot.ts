import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

export const copilotPlugin = definePlugin({
  id: 'copilot',
  name: 'GitHub Copilot',
  category: 'ai',
  badge: 'CP',
  defaultEnabled: false,
  async run(ctx) {
    try {
      const res = await fetchWithTimeout(
        ctx.proxyFetch,
        'https://api.githubcopilot.com/_ping',
        ctx.timeoutMs,
      );
      const ok = res.status === 200;
      return { check: { ok, badge: ok ? 'CP' : 'CP✗' } };
    } catch {
      return { check: { ok: false, badge: 'CP✗' } };
    }
  },
});
