import { fetchWithTimeout } from '../http';
import { definePlugin } from '../types';

export const openaiPlugin = definePlugin({
  id: 'openai',
  name: 'OpenAI / ChatGPT',
  category: 'ai',
  badge: 'GPT⁺',
  defaultEnabled: true,
  async run(ctx) {
    try {
      const [apiRes, webRes] = await Promise.allSettled([
        fetchWithTimeout(ctx.proxyFetch, 'https://api.openai.com/v1/models', ctx.timeoutMs),
        fetchWithTimeout(ctx.proxyFetch, 'https://chatgpt.com/cdn-cgi/trace', ctx.timeoutMs),
      ]);
      const apiOk =
        apiRes.status === 'fulfilled' &&
        (apiRes.value.status === 200 || apiRes.value.status === 401);
      let webOk = false;
      let region: string | undefined;
      if (webRes.status === 'fulfilled' && webRes.value.ok) {
        const text = await webRes.value.text();
        region = text.match(/^loc=([A-Z]{2})$/m)?.[1];
        webOk = Boolean(region && !['CN', 'HK', 'MO', 'RU', 'BY', 'KP', 'IR'].includes(region));
      }
      if (apiOk && webOk) return { check: { ok: true, badge: 'GPT⁺', region } };
      if (apiOk) return { check: { ok: true, badge: 'GPT', region, detail: 'API only' } };
      return { check: { ok: false, badge: 'GPT✗', region } };
    } catch {
      return { check: { ok: false, badge: 'GPT✗' } };
    }
  },
});
