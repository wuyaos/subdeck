import { isSafePublicHttpUrl } from '@subdeck/engine';
import ipaddr from 'ipaddr.js';

/**
 * 云元数据主机名（域名形态）。这类主机名即使用户显式放行内网也必须拦截；
 * 比对前统一去掉末尾 `.`（FQDN 根标注）。
 */
const METADATA_HOSTNAMES = new Set(['metadata.google.internal', 'metadata.goog']);

/** AWS IMDS 的 IPv6 端点（ipaddr 标准化后的 canonical 形式）。 */
const AWS_IMDS_IPV6 = 'fd00:ec2::254';
/** 阿里云 ECS 元数据端点（ IPv4 精确比对，标准化后 canonical 形式）。 */
const ALIYUN_METADATA_IPV4 = '100.100.100.200';

function isBlockedMetadataHostname(hostname: string): boolean {
  const bare = hostname.endsWith('.') ? hostname.slice(0, -1) : hostname;
  return METADATA_HOSTNAMES.has(bare.toLowerCase());
}

/**
 * 云元数据 / 链路本地主机判定。这类地址即使用户显式放行内网
 * （`allowPrivate: true`）也必须始终拦截，防止 SSRF 打到实例凭据端点：
 * - IPv4 `169.254.0.0/16`（AWS/GCP/Azure 云元数据端点所在链路本地段）；
 * - IPv6 `fe80::/10`；
 * - IPv4-mapped IPv6（`::ffff:169.254.x.x`，含十六进制形式 `::ffff:a9fe:a9fe`）；
 * - 整数 / `0x` 十六进制 IPv4 变体（WHATWG URL 保留原样 hostname，运行时
 *   fetch 会按 IPv4 连接，例如 `http://2852039166/` ≡ `169.254.169.254`）；
 * - `metadata.google.internal` / `metadata.goog`（GCP 元数据域名）；
 * - `fd00:ec2::254`（AWS IPv6 IMDS，经 `ipaddr.parse` 标准化比对，
 *   兼容 `fd00:0ec2::0254` 等缩写 / 全写变体）；
 * - `100.100.100.200`（阿里云元数据，含 v4-mapped IPv6 与整数 / 十六进制变体）。
 */
function isLinkLocalOrMetadataHost(hostname: string): boolean {
  if (isBlockedMetadataHostname(hostname)) return true;
  if (ipaddr.isValid(hostname)) {
    try {
      const addr = ipaddr.parse(hostname);
      if (addr.kind() === 'ipv6') {
        const v6 = addr as ipaddr.IPv6;
        if (v6.isIPv4MappedAddress()) {
          const v4 = v6.toIPv4Address();
          return v4.range() === 'linkLocal' || v4.toString() === ALIYUN_METADATA_IPV4;
        }
        return v6.range() === 'linkLocal' || v6.toString() === AWS_IMDS_IPV6;
      }
      const v4 = addr as ipaddr.IPv4;
      return v4.range() === 'linkLocal' || v4.toString() === ALIYUN_METADATA_IPV4;
    } catch {
      return false;
    }
  }
  // 数字变体：ipaddr 不识别单 part 形式，但 WHATWG fetch 会按 IPv4 解析连接。
  let value: number;
  if (/^\d{1,10}$/.test(hostname)) {
    value = Number(hostname);
  } else if (/^0x[0-9a-f]{1,8}$/i.test(hostname)) {
    value = parseInt(hostname, 16);
  } else {
    return false;
  }
  if (!Number.isSafeInteger(value) || value < 0 || value > 0xffff_ffff) return false;
  const high = (value >>> 16) & 0xffff; // 前两个八位组
  if (high === 0xa9fe) return true; // 169.254.0.0/16
  return value === 0x6464_64c8; // 100.100.100.200（0x646464c8）
}

/**
 * 出站 URL 的 SSRF 防护（Cloudflare Workers 兼容，不依赖 Node 专属模块）：
 * - 始终要求 URL 可解析且协议为 `http:`/`https:`；
 * - 始终拦截云元数据 / 链路本地地址（不受 `allowPrivate` 影响）；
 * - `allowPrivate: false`（默认）时复用 `@subdeck/engine` 的 `isSafePublicHttpUrl`，
 *   拦截 localhost、RFC1918 私网、`.local`/`.internal` 及非单播地址。
 * 违规抛 `Error('Outbound URL is not allowed: ...')`；错误消息不含完整 URL，
 * 避免把带凭据的订阅地址泄入日志。
 */
export function assertSafeOutboundUrl(rawUrl: string, opts?: { allowPrivate?: boolean }): void {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Outbound URL is not allowed: cannot parse URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Outbound URL is not allowed: unsupported protocol "${parsed.protocol}"`);
  }
  // WHATWG URL 的 hostname getter 对 IPv6 保留方括号，需去掉后再判定。
  const hostname = parsed.hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new Error('Outbound URL is not allowed: empty hostname');
  }
  if (isLinkLocalOrMetadataHost(hostname)) {
    throw new Error(
      'Outbound URL is not allowed: cloud metadata / link-local addresses are always blocked',
    );
  }
  if (!opts?.allowPrivate && !isSafePublicHttpUrl(rawUrl)) {
    throw new Error(
      `Outbound URL is not allowed: private or non-public host "${hostname}" (set ALLOW_PRIVATE_UPSTREAM=true to permit)`,
    );
  }
}

/** 上游代理允许的协议（自托管 LAN/回环代理也在此白名单内）。 */
const ALLOWED_PROXY_PROTOCOLS = new Set([
  'http:',
  'https:',
  'socks:',
  'socks4:',
  'socks5:',
  'socks5h:',
]);

/**
 * 校验上游代理地址（`upstreamProxyUrl` / `upstreamProxyOverride`）：
 * - 允许 `http:`/`https:`/`socks:`/`socks4:`/`socks5:`/`socks5h:`；
 * - 自托管 LAN / 回环代理（如 `127.0.0.1:7890`、`192.168.1.1:1080`）天然放行
 *   （代理地址由管理员配置，不套用公网白名单）；
 * - 拒绝非法 URL、其他协议（`file:`/`ftp:` 等）以及云元数据 / 链路本地地址。
 * 违规抛 `Error('Upstream proxy URL is not allowed: ...')`；错误消息不含完整
 * URL（代理地址常内嵌账号密码）。
 */
export function assertSafeProxyUrl(rawUrl: string): void {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Upstream proxy URL is not allowed: cannot parse URL');
  }
  if (!ALLOWED_PROXY_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(`Upstream proxy URL is not allowed: unsupported protocol "${parsed.protocol}"`);
  }
  const hostname = parsed.hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new Error('Upstream proxy URL is not allowed: empty hostname');
  }
  if (isLinkLocalOrMetadataHost(hostname)) {
    throw new Error(
      'Upstream proxy URL is not allowed: cloud metadata / link-local addresses are always blocked',
    );
  }
}

/** 重定向防护中需要剥离的凭据头（跨源跳转时）。 */
const SENSITIVE_HEADERS_ON_REDIRECT = new Set(['authorization', 'cookie', 'proxy-authorization']);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function normalizeHeaderRecord(headers: RequestInit['headers']): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  if (typeof (headers as Headers).forEach === 'function') {
    (headers as Headers).forEach((value, key) => {
      out[key.toLowerCase()] = value;
    });
  } else if (Array.isArray(headers)) {
    for (const [key, value] of headers as [string, string][]) {
      out[key.toLowerCase()] = value;
    }
  } else {
    for (const [key, value] of Object.entries(headers as Record<string, string>)) {
      out[key.toLowerCase()] = value;
    }
  }
  return out;
}

/**
 * 带逐跳 SSRF 防护的出站 fetch：
 * - 请求前对目标 URL 执行 `assertSafeOutboundUrl`；
 * - 强制 `redirect: 'manual'`，逐跳校验 `Location` 目标（重定向是 SSRF 绕过
 *   公网白名单的最常见手法：公网入口 302 → 云元数据）；
 * - 跨源跳转剥离 `authorization` / `cookie` / `proxy-authorization`；
 * - 303（及 301/302 且原方法为 POST）按 HTTP 规范改写为 `GET` 并丢弃 body
 *   与 `content-length` / `content-type` 头；
 * - 超过 `maxRedirects`（默认 5）抛出明确错误。
 * 兼容测试用 mock `fetchFn`（返回普通 `new Response(...)`）。
 */
export async function safeFetch(
  fetchFn: typeof fetch,
  inputUrl: string,
  init?: RequestInit,
  opts?: { allowPrivate?: boolean; maxRedirects?: number },
): Promise<Response> {
  assertSafeOutboundUrl(inputUrl, opts);
  const maxRedirects = opts?.maxRedirects ?? 5;
  let currentUrl = inputUrl;
  let currentInit: RequestInit | undefined = init;

  for (let redirectsFollowed = 0; ; redirectsFollowed++) {
    const res = await fetchFn(currentUrl, { ...currentInit, redirect: 'manual' });
    if (!REDIRECT_STATUSES.has(res.status) || !res.headers.get('location')) {
      return res;
    }
    // 释放未消费的响应体，避免连接悬挂。
    try {
      void res.body?.cancel?.()?.catch(() => {});
    } catch {
      // mock Response 可能没有可用的 body.cancel —— 忽略。
    }
    if (redirectsFollowed >= maxRedirects) {
      throw new Error(`Outbound fetch aborted: too many redirects (max ${maxRedirects})`);
    }
    const current = new URL(currentUrl);
    let nextUrl: URL;
    try {
      nextUrl = new URL(res.headers.get('location') as string, current);
    } catch {
      throw new Error('Outbound fetch aborted: redirect location is not a valid URL');
    }
    // 关键：重定向目标必须重新过 SSRF 校验（含云元数据黑名单与私网白名单）。
    assertSafeOutboundUrl(nextUrl.toString(), opts);

    const prevMethod = (currentInit?.method ?? 'GET').toUpperCase();
    const crossOrigin = nextUrl.origin !== current.origin;
    const headers = normalizeHeaderRecord(currentInit?.headers);
    let body = currentInit?.body;
    let method = prevMethod;
    if (
      res.status === 303 ||
      ((res.status === 301 || res.status === 302) && prevMethod === 'POST')
    ) {
      method = 'GET';
      body = undefined;
      delete headers['content-length'];
      delete headers['content-type'];
    }
    if (crossOrigin) {
      for (const key of Object.keys(headers)) {
        if (SENSITIVE_HEADERS_ON_REDIRECT.has(key)) delete headers[key];
      }
    }
    currentUrl = nextUrl.toString();
    currentInit = { ...currentInit, method, body, headers };
  }
}
