import { describe, expect, it, vi } from 'vitest';
import { sendAlertToProvider } from '../src/services/alerts/providers';
import {
  runScheduledSourceSync,
  type ScheduledSourceSyncDeps,
} from '../src/services/sources/scheduled-sync';
import { fetchUpstreamSubscription } from '../src/services/sources/upstream';
import { probeMirrorTargets } from '../src/services/system.service';
import type { AppDeps } from '../src/types';
import { assertSafeOutboundUrl, assertSafeProxyUrl, safeFetch } from '../src/utils/outbound-url';

const BLOCKED = /Outbound URL is not allowed/;

describe('assertSafeOutboundUrl — 默认公网白名单', () => {
  it('放行公网 http(s) URL', () => {
    expect(() => assertSafeOutboundUrl('https://example.com/sub')).not.toThrow();
    expect(() => assertSafeOutboundUrl('http://example.com:8080/a?b=1')).not.toThrow();
  });

  it('默认拦截非 http(s) 协议与本机/私网/链路本地地址', () => {
    expect(() => assertSafeOutboundUrl('file:///etc/passwd')).toThrow(BLOCKED);
    expect(() => assertSafeOutboundUrl('http://127.0.0.1/sub')).toThrow(BLOCKED);
    expect(() => assertSafeOutboundUrl('http://localhost/sub')).toThrow(BLOCKED);
    expect(() => assertSafeOutboundUrl('http://169.254.169.254/latest/meta-data/')).toThrow(
      BLOCKED,
    );
    expect(() => assertSafeOutboundUrl('http://192.168.1.1/sub')).toThrow(BLOCKED);
    expect(() => assertSafeOutboundUrl('http://[::1]/a')).toThrow(BLOCKED);
  });
});

describe('assertSafeOutboundUrl — allowPrivate 开关', () => {
  it('放行私网与本机回环地址', () => {
    expect(() =>
      assertSafeOutboundUrl('http://192.168.1.1/sub', { allowPrivate: true }),
    ).not.toThrow();
    expect(() =>
      assertSafeOutboundUrl('http://127.0.0.1:8080/hook', { allowPrivate: true }),
    ).not.toThrow();
  });

  it('始终拦截云元数据 / 链路本地与非 http(s) 协议', () => {
    expect(() =>
      assertSafeOutboundUrl('http://169.254.169.254/latest/meta-data/', {
        allowPrivate: true,
      }),
    ).toThrow(BLOCKED);
    expect(() => assertSafeOutboundUrl('file:///etc/passwd', { allowPrivate: true })).toThrow(
      BLOCKED,
    );
    expect(() => assertSafeOutboundUrl('http://fe80::1/a', { allowPrivate: true })).toThrow(
      BLOCKED,
    );
  });

  it('拦截元数据地址的编码变体（v4-mapped / 整数 / 十六进制）', () => {
    expect(() =>
      assertSafeOutboundUrl('http://[::ffff:169.254.169.254]/meta', { allowPrivate: true }),
    ).toThrow(BLOCKED);
    expect(() =>
      assertSafeOutboundUrl('http://[::ffff:a9fe:a9fe]/meta', { allowPrivate: true }),
    ).toThrow(BLOCKED);
    expect(() => assertSafeOutboundUrl('http://2852039166/meta', { allowPrivate: true })).toThrow(
      BLOCKED,
    );
    expect(() => assertSafeOutboundUrl('http://0xa9fea9fe/meta', { allowPrivate: true })).toThrow(
      BLOCKED,
    );
  });
});

describe('fetchUpstreamSubscription SSRF 防护', () => {
  it('SSRF URL 直接拒绝且绝不调用 fetchFn', async () => {
    const fetchFn = vi.fn();
    const deps = { fetchFn } as unknown as AppDeps;
    await expect(
      fetchUpstreamSubscription(deps, {
        url: 'http://169.254.169.254/latest/meta-data/',
        useUpstreamProxy: false,
      }),
    ).rejects.toThrow(BLOCKED);
    expect(fetchFn).not.toHaveBeenCalled();

    await expect(
      fetchUpstreamSubscription(deps, { url: 'file:///etc/passwd', useUpstreamProxy: false }),
    ).rejects.toThrow(BLOCKED);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('sendAlertToProvider SSRF 防护', () => {
  const event = {
    kind: 'test' as const,
    key: 'test',
    title: 't',
    message: 'm',
    firedAt: 1,
  };

  it('SSRF URL 返回 ok:false 且绝不调用 fetchFn', async () => {
    const fetchFn = vi.fn();
    const result = await sendAlertToProvider(
      fetchFn,
      'http://169.254.169.254/latest/meta-data/',
      event,
    );
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(BLOCKED);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('allowPrivate 放行私网 webhook，但仍拦截元数据地址', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 }));
    const allowed = await sendAlertToProvider(fetchFn, 'http://192.168.1.1:8080/hook', event, {
      allowPrivate: true,
    });
    expect(allowed.ok).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    const blocked = await sendAlertToProvider(
      fetchFn,
      'http://169.254.169.254/latest/meta-data/',
      event,
      { allowPrivate: true },
    );
    expect(blocked.ok).toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

describe('assertSafeOutboundUrl — 云元数据黑名单扩展', () => {
  it('allowPrivate: true 仍拦截 GCP 域名 / AWS IPv6 IMDS / 阿里云元数据', () => {
    expect(() =>
      assertSafeOutboundUrl('http://metadata.google.internal/computeMetadata/v1/', {
        allowPrivate: true,
      }),
    ).toThrow(BLOCKED);
    expect(() => assertSafeOutboundUrl('http://metadata.goog/', { allowPrivate: true })).toThrow(
      BLOCKED,
    );
    expect(() => assertSafeOutboundUrl('http://metadata.goog./', { allowPrivate: true })).toThrow(
      BLOCKED,
    );
    expect(() => assertSafeOutboundUrl('http://[fd00:ec2::254]/', { allowPrivate: true })).toThrow(
      BLOCKED,
    );
    expect(() =>
      assertSafeOutboundUrl('http://[fd00:0ec2:0000:0000:0000:0000:0000:0254]/', {
        allowPrivate: true,
      }),
    ).toThrow(BLOCKED);
    expect(() =>
      assertSafeOutboundUrl('http://100.100.100.200/latest/meta-data/', {
        allowPrivate: true,
      }),
    ).toThrow(BLOCKED);
    expect(() =>
      assertSafeOutboundUrl('http://[::ffff:100.100.100.200]/meta', { allowPrivate: true }),
    ).toThrow(BLOCKED);
    expect(() => assertSafeOutboundUrl('http://0x646464c8/meta', { allowPrivate: true })).toThrow(
      BLOCKED,
    );
    expect(() => assertSafeOutboundUrl('http://1684301000/meta', { allowPrivate: true })).toThrow(
      BLOCKED,
    );
  });
});

describe('assertSafeProxyUrl — 上游代理校验', () => {
  const PROXY_BLOCKED = /Upstream proxy URL is not allowed/;

  it('放行自托管 LAN / 回环 HTTP/SOCKS 代理与公网 https 代理', () => {
    expect(() => assertSafeProxyUrl('http://127.0.0.1:7890')).not.toThrow();
    expect(() => assertSafeProxyUrl('http://192.168.1.1:1080')).not.toThrow();
    expect(() => assertSafeProxyUrl('socks5://192.168.1.1:1080')).not.toThrow();
    expect(() => assertSafeProxyUrl('socks5h://10.0.0.2:1080')).not.toThrow();
    expect(() => assertSafeProxyUrl('https://proxy.example.com:8443')).not.toThrow();
  });

  it('拦截非法 URL / 非白名单协议 / 云元数据与链路本地地址', () => {
    expect(() => assertSafeProxyUrl('not a url')).toThrow(PROXY_BLOCKED);
    expect(() => assertSafeProxyUrl('file:///etc/passwd')).toThrow(PROXY_BLOCKED);
    expect(() => assertSafeProxyUrl('ftp://mirror.example.com')).toThrow(PROXY_BLOCKED);
    expect(() => assertSafeProxyUrl('http://169.254.169.254:80')).toThrow(PROXY_BLOCKED);
    expect(() => assertSafeProxyUrl('socks5://100.100.100.200:1080')).toThrow(PROXY_BLOCKED);
    expect(() => assertSafeProxyUrl('socks5://[fd00:ec2::254]:1080')).toThrow(PROXY_BLOCKED);
  });

  it('错误消息不泄露含账号密码的完整 URL', () => {
    try {
      assertSafeProxyUrl('http://user:secret@169.254.169.254:80');
    } catch (err) {
      expect((err as Error).message).not.toContain('secret');
    }
    expect.hasAssertions();
  });
});

describe('safeFetch — 3xx 重定向逐跳防护', () => {
  const redirectResponse = (location: string, status = 302): Response =>
    new Response(null, { status, headers: { location } });

  it('拦截 302 跳转到云元数据，第二次 fetch 不被调用', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(redirectResponse('http://169.254.169.254/latest/meta-data/'));
    await expect(safeFetch(fetchFn, 'https://example.com/start')).rejects.toThrow(BLOCKED);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('拦截 302 跳转到私网地址，第二次 fetch 不被调用', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(redirectResponse('http://127.0.0.1/secret'));
    await expect(safeFetch(fetchFn, 'https://example.com/start')).rejects.toThrow(BLOCKED);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('放行合法公网 302 跳转，且跨源剥离 Authorization', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(redirectResponse('https://cdn.example.net/landing'))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    const res = await safeFetch(fetchFn, 'https://start.example.com/a', {
      method: 'GET',
      headers: { authorization: 'Bearer token', 'x-custom': 'keep' },
    });
    expect(res.status).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const secondUrl = fetchFn.mock.calls[1]?.[0] ?? '';
    expect(secondUrl).toBe('https://cdn.example.net/landing');
    const secondInit = (fetchFn.mock.calls[1]?.[1] ?? {}) as RequestInit;
    expect(secondInit.redirect).toBe('manual');
    const carriedHeaders = new Headers(secondInit.headers);
    expect(carriedHeaders.get('authorization')).toBeNull();
    expect(carriedHeaders.get('x-custom')).toBe('keep');
  });

  it('303 按 HTTP 规范改写为 GET 并移除 body 与相关请求头', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(redirectResponse('https://example.com/landing', 303))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    await safeFetch(fetchFn, 'https://start.example.com/a', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': '2' },
      body: '{"a":1}',
    });
    const secondInit = (fetchFn.mock.calls[1]?.[1] ?? {}) as RequestInit;
    expect(secondInit.method).toBe('GET');
    expect(secondInit.body).toBeUndefined();
    const carriedHeaders = new Headers(secondInit.headers);
    expect(carriedHeaders.get('content-type')).toBeNull();
    expect(carriedHeaders.get('content-length')).toBeNull();
  });

  it('超过 maxRedirects 抛出明确错误', async () => {
    let calls = 0;
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(async () => {
      calls += 1;
      return redirectResponse(`https://hop-${calls}.example.com/next`);
    });
    await expect(
      safeFetch(fetchFn, 'https://start.example.com/a', undefined, { maxRedirects: 2 }),
    ).rejects.toThrow(/too many redirects/);
    expect(fetchFn).toHaveBeenCalledTimes(3); // 1 次初始 + 2 次跳转
  });
});

describe('probeMirrorTargets — SSRF 前缀拦截', () => {
  const makeFetch = (): ReturnType<typeof vi.fn<typeof fetch>> =>
    vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 }));

  it('拦截指向云元数据的镜像代理前缀且不向非法地址发 fetch', async () => {
    const fetchFn = makeFetch();
    const results = await probeMirrorTargets('http://169.254.169.254/latest/meta-data/#', {
      fetchFn,
    });
    const ghproxy = results.find((r) => r.id === 'ghproxy');
    expect(ghproxy?.ok).toBe(false);
    expect(ghproxy?.error).toMatch(BLOCKED);
    for (const call of fetchFn.mock.calls) {
      expect(String(call[0])).not.toContain('169.254.169.254');
    }
  });

  it('拦截指向回环地址的镜像代理前缀（默认拒绝私网）', async () => {
    const fetchFn = makeFetch();
    const results = await probeMirrorTargets('http://127.0.0.1:8080/?u=', { fetchFn });
    const ghproxy = results.find((r) => r.id === 'ghproxy');
    expect(ghproxy?.ok).toBe(false);
    expect(ghproxy?.error).toMatch(BLOCKED);
    for (const call of fetchFn.mock.calls) {
      expect(String(call[0])).not.toContain('127.0.0.1');
    }
  });
});

describe('runScheduledSourceSync — allowPrivateUpstream 透传', () => {
  it('接受 allowPrivateUpstream: true 并正常执行空同步', async () => {
    const deps = {
      allowPrivateUpstream: true,
      store: { sources: { listSources: async () => [] } },
    } as unknown as ScheduledSourceSyncDeps;
    const result = await runScheduledSourceSync(deps);
    expect(result.checked).toBe(0);
    expect(result.due).toBe(0);
    expect(result.synced).toBe(0);
    expect(result.failed).toBe(0);
    expect(result.skippedBusy).toBeUndefined();
  });
});
