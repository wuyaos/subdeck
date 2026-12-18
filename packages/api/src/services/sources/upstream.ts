import {
  parseSubscription,
  parseSubscriptionName,
  parseUpdateIntervalHeader,
  parseUserinfoHeader,
} from '@subdeck/engine';
import type { ProbeSourceRequest, ProbeSourceResponse } from '@subdeck/shared/models';
import type { AppDeps } from '../../types';
import { assertSafeOutboundUrl, assertSafeProxyUrl, safeFetch } from '../../utils/outbound-url';
import { loadSystemSettings } from '../settings';

interface UpstreamFetchParams {
  url: string;
  customUserAgent?: string | null;
  useUpstreamProxy: boolean;
  upstreamProxyOverride?: string | null;
  etag?: string | null;
  timeoutMs?: number;
}

export async function fetchUpstreamSubscription(
  deps: AppDeps,
  params: UpstreamFetchParams,
): Promise<{ response: Response; extraWarnings: string[]; effectiveUserAgent: string }> {
  // SSRF 防护：在任何 IO（含系统设置读取）之前先校验目标 URL。
  assertSafeOutboundUrl(params.url, { allowPrivate: deps.allowPrivateUpstream });
  const sysSettings = await loadSystemSettings(deps.dbRuntime, deps.appSecret);
  const userAgent = params.customUserAgent || sysSettings.dto.defaultFetchUserAgent;
  const extraWarnings: string[] = [];

  let proxyUrl: string | null = null;
  if (params.useUpstreamProxy) {
    if (params.upstreamProxyOverride) {
      proxyUrl = params.upstreamProxyOverride;
    } else if (sysSettings.dto.upstreamProxyEnabled && sysSettings.upstreamProxyUrl) {
      proxyUrl = sysSettings.upstreamProxyUrl;
    }
  }

  let fetchImpl: typeof fetch = deps.fetchFn ?? fetch;
  if (proxyUrl) {
    // SSRF 防护：代理地址也不能指向云元数据 / 链路本地端点。
    assertSafeProxyUrl(proxyUrl);
    if (deps.createProxyFetch) {
      fetchImpl = deps.createProxyFetch(proxyUrl);
    } else if (/^socks/i.test(proxyUrl)) {
      throw new Error(
        'SOCKS5 upstream proxy is not supported in this runtime; configure an HTTP relay or run on Node.js.',
      );
    } else {
      extraWarnings.push(
        'Upstream HTTP proxy configured but runtime has no ProxyAgent; falling back to direct fetch.',
      );
    }
  }

  const headers: Record<string, string> = {
    'User-Agent': userAgent,
    Accept: '*/*',
  };
  if (params.etag) {
    headers['If-None-Match'] = params.etag;
  }

  const response = await safeFetch(
    fetchImpl,
    params.url,
    {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(params.timeoutMs ?? 15_000),
    },
    { allowPrivate: deps.allowPrivateUpstream },
  );

  return { response, extraWarnings, effectiveUserAgent: userAgent };
}

export async function probeSubscriptionSource(
  deps: AppDeps,
  req: ProbeSourceRequest,
  timeoutMs = 12_000,
): Promise<ProbeSourceResponse> {
  const { response, extraWarnings, effectiveUserAgent } = await fetchUpstreamSubscription(deps, {
    url: req.url,
    customUserAgent: req.customUserAgent,
    useUpstreamProxy: req.useUpstreamProxy,
    upstreamProxyOverride: req.upstreamProxyOverride,
    timeoutMs,
  });

  if (!response.ok) {
    throw new Error(`Upstream HTTP ${response.status} ${response.statusText}`.trim());
  }

  const MAX_UPSTREAM_BYTES = 20 * 1024 * 1024;
  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_UPSTREAM_BYTES) {
    void response.body?.cancel().catch(() => {});
    throw new Error(`Upstream subscription exceeds 20 MiB limit (${contentLength} bytes)`);
  }

  const rawText = await response.text();
  if (rawText.length > MAX_UPSTREAM_BYTES) {
    throw new Error(`Upstream subscription exceeds 20 MiB limit (${rawText.length} chars)`);
  }
  const resolved = parseSubscriptionName(response.headers, req.url);
  const updateIntervalHours = parseUpdateIntervalHeader(
    response.headers.get('profile-update-interval'),
  );
  const userinfo = parseUserinfoHeader(response.headers.get('subscription-userinfo'));
  const parsed = parseSubscription(rawText);

  const protocolCounts: Record<string, number> = {};
  let hy2VerifyFalseNoPin = 0;
  for (const node of parsed.nodes) {
    protocolCounts[node.protocol] = (protocolCounts[node.protocol] ?? 0) + 1;
    if (
      node.protocol === 'hysteria2' &&
      node.tls?.skipCertVerify === false &&
      !node.tls?.certFingerprint
    ) {
      hy2VerifyFalseNoPin += 1;
    }
  }

  const formatHints: string[] = [];
  if (parsed.format === 'base64-uri') {
    if (hy2VerifyFalseNoPin > 0) {
      formatHints.push(
        `检测到 ${hy2VerifyFalseNoPin} 条 Hysteria2 节点为 Base64 URI 且 skip-cert-verify=false（无证书指纹），建议将 User-Agent 切换为 clash-verge/v2.2.3 再测试拉取 Clash YAML。`,
      );
    } else if (!effectiveUserAgent.toLowerCase().includes('clash')) {
      formatHints.push(
        `当前 UA（${effectiveUserAgent}）拉回 Base64 URI；如需完整 Clash/Mihomo 节点参数，可尝试切换为 clash-verge/v2.2.3 测试。`,
      );
    }
  }

  let fallbackName = '新订阅';
  try {
    fallbackName = new URL(req.url).hostname || fallbackName;
  } catch {
    // ignore
  }

  return {
    name: resolved.name || fallbackName,
    nameSource: resolved.source ?? 'hostname',
    updateIntervalHours,
    userinfo,
    nodeCount: parsed.nodes.length,
    format: parsed.format,
    httpStatus: response.status,
    effectiveUserAgent,
    protocolCounts,
    warnings: [...extraWarnings, ...formatHints, ...parsed.warnings],
  };
}
