import {
  parseSubscription,
  parseSubscriptionName,
  parseUpdateIntervalHeader,
  parseUserinfoHeader,
} from '@subdeck/engine';
import type { ProbeSourceRequest, ProbeSourceResponse } from '@subdeck/shared/models';
import type { AppDeps } from '../../types';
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
): Promise<{ response: Response; extraWarnings: string[] }> {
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

  const response = await fetchImpl(params.url, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(params.timeoutMs ?? 15_000),
  });

  return { response, extraWarnings };
}

export async function probeSubscriptionSource(
  deps: AppDeps,
  req: ProbeSourceRequest,
  timeoutMs = 12_000,
): Promise<ProbeSourceResponse> {
  const { response, extraWarnings } = await fetchUpstreamSubscription(deps, {
    url: req.url,
    customUserAgent: req.customUserAgent,
    useUpstreamProxy: req.useUpstreamProxy,
    upstreamProxyOverride: req.upstreamProxyOverride,
    timeoutMs,
  });

  if (!response.ok) {
    throw new Error(`Upstream HTTP ${response.status} ${response.statusText}`.trim());
  }

  const rawText = await response.text();
  const resolved = parseSubscriptionName(response.headers, req.url);
  const updateIntervalHours = parseUpdateIntervalHeader(
    response.headers.get('profile-update-interval'),
  );
  const userinfo = parseUserinfoHeader(response.headers.get('subscription-userinfo'));
  const parsed = parseSubscription(rawText);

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
    warnings: [...extraWarnings, ...parsed.warnings],
  };
}
