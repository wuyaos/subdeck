/**
 * 插件行为测试：从 packages/api/test/v2-probes-and-sim.test.ts 的 P1-2 用例原样迁入（断言未改）。
 * 插件实现已随 v2.1 迁移到本包；api 不再直接依赖插件表。
 */
import { describe, expect, it } from 'vitest';
import { PROBE_PLUGINS } from '../src/index';

describe('probe plugins behaviour (migrated from api P1-2)', () => {
  it('prevents 502/500 false positives in openai/copilot/tiktok/bahamut plugins and detects Google /sorry/ & YT CN (P1-2)', async () => {
    const byId = new Map(PROBE_PLUGINS.map((p) => [p.id, p]));

    // 502 Bad Gateway must NOT mark openai/copilot/tiktok as unlocked
    const badGwFetch = async () => new Response('Bad Gateway', { status: 502 });
    const mustPlugin = (id: Parameters<typeof byId.get>[0]) => {
      const p = byId.get(id);
      if (!p) throw new Error(`Missing plugin: ${id}`);
      return p;
    };
    const openai502 = await mustPlugin('openai').run({ proxyFetch: badGwFetch, timeoutMs: 2000 });
    expect(openai502.check?.ok).toBe(false);

    const copilot502 = await mustPlugin('copilot').run({ proxyFetch: badGwFetch, timeoutMs: 2000 });
    expect(copilot502.check?.ok).toBe(false);

    const tiktok502 = await mustPlugin('tiktok').run({ proxyFetch: badGwFetch, timeoutMs: 2000 });
    expect(tiktok502.check?.ok).toBe(false);

    // OpenAI 401 (expected without key) + chatgpt US trace -> GPT⁺
    const openaiOk = await mustPlugin('openai').run({
      proxyFetch: async (url) =>
        url.includes('api.openai.com')
          ? new Response('Unauthorized', { status: 401 })
          : new Response('ip=1.2.3.4\nloc=US\n', { status: 200 }),
      timeoutMs: 2000,
    });
    expect(openaiOk.check).toMatchObject({ ok: true, badge: 'GPT⁺' });

    // Bahamut requires valid non-empty deviceid
    const bahaEmpty = await mustPlugin('bahamut').run({
      proxyFetch: async () => new Response(JSON.stringify({ deviceid: '' }), { status: 200 }),
      timeoutMs: 2000,
    });
    expect(bahaEmpty.check?.ok).toBe(false);
    const bahaValid = await mustPlugin('bahamut').run({
      proxyFetch: async () =>
        new Response(JSON.stringify({ deviceid: 'abc12345' }), { status: 200 }),
      timeoutMs: 2000,
    });
    expect(bahaValid.check?.ok).toBe(true);

    // cn_redirect detects YouTube CN countryCode
    const cnYt = await mustPlugin('cn_redirect').run({
      proxyFetch: async (url) =>
        url.includes('youtube.com')
          ? new Response('<html>{"countryCode":"CN"}</html>', { status: 200 })
          : new Response('', { status: 200 }),
      timeoutMs: 2000,
    });
    expect(cnYt.cnRedirect).toBe(true);
    expect(cnYt.check?.badge).toBe('送中');
  });
});
