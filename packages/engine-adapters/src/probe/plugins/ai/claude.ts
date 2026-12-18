import { AI_RESTRICTED_REGIONS } from '@subdeck/shared';
import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

const RESTRICTED_REGIONS = new Set<string>(AI_RESTRICTED_REGIONS);

export const claudePlugin = definePlugin({
  id: 'claude',
  name: 'Anthropic Claude',
  category: 'ai',
  badge: 'Claude',
  defaultEnabled: true,
  async run(ctx) {
    try {
      const [traceRes, apiRes] = await Promise.allSettled([
        fetchWithTimeout(ctx.proxyFetch, 'https://claude.ai/cdn-cgi/trace', ctx.timeoutMs),
        fetchWithTimeout(ctx.proxyFetch, 'https://api.anthropic.com/v1/messages', ctx.timeoutMs, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'anthropic-version': '2023-06-01',
          },
          body: '{}',
        }),
      ]);

      let region: string | undefined;
      let traceOk = false;
      if (traceRes.status === 'fulfilled' && traceRes.value.ok) {
        const text = await traceRes.value.text();
        region = text.match(/^loc=([A-Z]{2})$/m)?.[1];
        traceOk = Boolean(region && !RESTRICTED_REGIONS.has(region));
      }
      if (!traceOk) {
        return {
          check: {
            ok: false,
            badge: 'Claude✗',
            region,
            ...(region && RESTRICTED_REGIONS.has(region) ? { detail: `restricted:${region}` } : {}),
          },
        };
      }

      // Verify api.anthropic.com actually accepts this IP (401/400 = allowed; 403/451/CF challenge = blocked)
      if (apiRes.status === 'fulfilled') {
        const status = apiRes.value.status;
        const cfMitigated = apiRes.value.headers.get('cf-mitigated');
        if (status === 403 || status === 451 || cfMitigated === 'challenge') {
          return {
            check: {
              ok: false,
              badge: 'Claude✗',
              region,
              detail: cfMitigated === 'challenge' ? 'CF challenge' : `API HTTP ${status}`,
            },
          };
        }
        if (status === 401 || status === 400 || status === 200 || status === 405) {
          const body = await apiRes.value.text().catch(() => '');
          if (/unsupported_country|request_not_allowed|region not supported/i.test(body)) {
            return { check: { ok: false, badge: 'Claude✗', region, detail: 'region blocked' } };
          }
          return { check: { ok: true, badge: 'Claude', region } };
        }
        return { check: { ok: false, badge: 'Claude✗', region, detail: `API HTTP ${status}` } };
      }

      return { check: { ok: false, badge: 'Claude✗', region, detail: 'API unreachable' } };
    } catch {
      return { check: { ok: false, badge: 'Claude✗' } };
    }
  },
});
