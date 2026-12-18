import { AI_RESTRICTED_REGIONS } from '@subdeck/shared';
import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

const RESTRICTED_REGIONS = new Set<string>(AI_RESTRICTED_REGIONS);

export const openaiPlugin = definePlugin({
  id: 'openai',
  name: 'OpenAI / ChatGPT',
  category: 'ai',
  badge: 'GPT⁺',
  defaultEnabled: true,
  async run(ctx) {
    try {
      const [apiRes, webRes, iosRes] = await Promise.allSettled([
        fetchWithTimeout(ctx.proxyFetch, 'https://api.openai.com/v1/models', ctx.timeoutMs),
        fetchWithTimeout(ctx.proxyFetch, 'https://chatgpt.com/cdn-cgi/trace', ctx.timeoutMs),
        fetchWithTimeout(
          ctx.proxyFetch,
          'https://ios.chat.openai.com/public-api/mobile/server_status/v1',
          ctx.timeoutMs,
        ),
      ]);

      let apiOk = false;
      if (apiRes.status === 'fulfilled') {
        const status = apiRes.value.status;
        if (status === 200 || status === 401) {
          const body = await apiRes.value.text().catch(() => '');
          apiOk = !/unsupported_country_region_territory/i.test(body);
        }
      }

      let webOk = false;
      let restrictedRegion = false;
      let region: string | undefined;
      if (webRes.status === 'fulfilled' && webRes.value.ok) {
        const text = await webRes.value.text();
        region = text.match(/^loc=([A-Z]{2})$/m)?.[1];
        if (region) {
          restrictedRegion = RESTRICTED_REGIONS.has(region);
          webOk = !restrictedRegion;
        }
      }

      // If ChatGPT mobile status explicitly blocks this IP/region (403 / unsupported), downgrade webOk
      if (webOk && iosRes.status === 'fulfilled') {
        const status = iosRes.value.status;
        const cfMitigated = iosRes.value.headers.get('cf-mitigated');
        if (status === 403 || status === 451 || cfMitigated === 'challenge') {
          webOk = false;
        } else if (iosRes.value.ok) {
          const body = await iosRes.value.text().catch(() => '');
          if (/unsupported_country_region_territory|vpn_detected/i.test(body)) {
            webOk = false;
          }
        }
      }

      if (restrictedRegion) {
        return { check: { ok: false, badge: 'GPT✗', region, detail: `restricted:${region}` } };
      }
      if (apiOk && webOk) return { check: { ok: true, badge: 'GPT⁺', region } };
      if (apiOk) return { check: { ok: true, badge: 'GPT', region, detail: 'API only' } };
      return { check: { ok: false, badge: 'GPT✗', region } };
    } catch {
      return { check: { ok: false, badge: 'GPT✗' } };
    }
  },
});
