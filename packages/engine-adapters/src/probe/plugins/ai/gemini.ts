import { AI_RESTRICTED_REGIONS } from '@subdeck/shared';
import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

const RESTRICTED_REGIONS = new Set<string>(AI_RESTRICTED_REGIONS);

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
        'https://gemini.google.com/app',
        ctx.timeoutMs,
        {
          // Minimal Google consent cookie so EEA/EU exits don't get trapped on consent.google.com
          headers: { cookie: 'SOCS=CAI' },
        },
      );
      if (!res.ok) {
        void res.body?.cancel().catch(() => {});
        return { check: { ok: false, badge: 'GM✗', detail: `HTTP ${res.status}` } };
      }
      const finalUrl = res.url ?? '';
      if (/\/(?:faq|unsupported)\b/i.test(finalUrl)) {
        void res.body?.cancel().catch(() => {});
        return { check: { ok: false, badge: 'GM✗', detail: 'redirected unsupported' } };
      }
      const body = await res.text();
      if (
        /45631641,null,false/i.test(body) ||
        /isn't supported in your country|not available in your country|gemini isn't available/i.test(
          body,
        )
      ) {
        return { check: { ok: false, badge: 'GM✗', detail: 'unsupported country' } };
      }

      // Positive availability signal embedded by Google Gemini app shell (WIZ_global_data)
      if (body.includes('45631641,null,true')) {
        return { check: { ok: true, badge: 'GM' } };
      }

      // If Google returned the WIZ app shell WITHOUT the positive availability flag, treat as unsupported
      if (body.includes('WIZ_global_data')) {
        return { check: { ok: false, badge: 'GM✗', detail: 'missing availability flag' } };
      }

      // Fallback when non-WIZ page is returned (e.g. consent/redirect): reject known restricted regions
      const knownRegion = (ctx.exitRegion ?? ctx.cfRegion ?? '').trim().toUpperCase();
      if (knownRegion && RESTRICTED_REGIONS.has(knownRegion)) {
        return { check: { ok: false, badge: 'GM✗', detail: `restricted:${knownRegion}` } };
      }

      return { check: { ok: false, badge: 'GM✗', detail: 'unverified response' } };
    } catch {
      return { check: { ok: false, badge: 'GM✗' } };
    }
  },
});
