import { detectNodeRegion } from '@subdeck/engine';
import type {
  CfStatus,
  IspType,
  NodeHealthDto,
  ProbeCheckResult,
  ProxyNode,
} from '@subdeck/shared/models';
import { ProxyAgent, fetch as undiciFetch } from 'undici';
import { lookupIpPurityWithCache } from './plugins/ip-purity/lookup';
import type { IpCachePort } from './plugins/ip-purity/port';
import type { ProbePlugin, ProbePluginContext } from './plugins/types';

export function makeDeadHealth(dedupKey: string, now: number): NodeHealthDto {
  return {
    dedupKey,
    alive: false,
    latencyMs: null,
    uptimeScore: 0,
    exitIp: null,
    exitRegion: null,
    cfStatus: null,
    cfRegion: null,
    cnRedirect: false,
    ispType: null,
    isNativeIp: null,
    fraudScore: null,
    speedKbps: null,
    checks: {},
    checkedAt: now,
  };
}

/**
 * Pass 1（测活阶段）存活节点的临时 DTO：只含 alive / latencyMs / uptimeScore /
 * checkedAt，其余字段留空（null 或空对象）。这些节点尚未插件深测，不能带着空
 * 深测字段的 DTO 落库——只有 Pass 2 完成后的完整 DTO 才会进入最终结果集。
 */
export function makeTempAliveHealth(
  dedupKey: string,
  latencyMs: number,
  now: number,
): NodeHealthDto {
  return {
    dedupKey,
    alive: true,
    latencyMs,
    uptimeScore: 100,
    exitIp: null,
    exitRegion: null,
    cfStatus: null,
    cfRegion: null,
    cnRedirect: false,
    ispType: null,
    isNativeIp: null,
    fraudScore: null,
    speedKbps: null,
    checks: {},
    checkedAt: now,
  };
}

/** Stage 1: Mihomo `/delay` liveness check; `null` means dead / unreachable. */
export async function checkLiveness(
  ctrlUrl: string,
  secret: string,
  proxyName: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<number | null> {
  try {
    const delayUrl = `${ctrlUrl}/proxies/${encodeURIComponent(proxyName)}/delay?url=${encodeURIComponent('https://www.gstatic.com/generate_204')}&timeout=${timeoutMs}`;
    const delayRes = await fetch(delayUrl, {
      headers: { Authorization: `Bearer ${secret}` },
      signal,
    });
    if (delayRes.ok) {
      const data = (await delayRes.json()) as { delay?: number };
      if (typeof data.delay === 'number' && data.delay > 0) {
        return Math.round(data.delay);
      }
    }
  } catch {
    return null;
  }
  return null;
}

export interface ListenerProxyFetch {
  /** undici fetch routed through a dedicated per-node loopback listener */
  proxyFetch: ProbePluginContext['proxyFetch'];
  close(): Promise<void>;
}

export function createListenerProxyFetch(port: number): ListenerProxyFetch {
  const agent = new ProxyAgent({
    uri: `http://127.0.0.1:${port}`,
    // Google / Gemini returns ~30 KB of CSP/Link headers, exceeding undici's 16 KB default.
    maxHeaderSize: 65536,
  });
  const proxyFetch = (url: string, init?: RequestInit) =>
    undiciFetch(url, {
      ...(init ? (init as Record<string, unknown>) : {}),
      dispatcher: agent,
    } as Parameters<typeof undiciFetch>[1]) as unknown as Promise<Response>;
  return {
    proxyFetch,
    close: () => agent.close().catch(() => {}),
  };
}

export interface UnlockPluginOutcome {
  exitIp: string | null;
  exitRegion: string | null;
  cfStatus: CfStatus | null;
  cfRegion: string | null;
  cnRedirect: boolean;
  ispType: IspType | null;
  isNativeIp: boolean | null;
  fraudScore: number | null;
  checks: Record<string, ProbeCheckResult>;
}

/**
 * Stage 2 for one alive node: run `cf_trace` first (so exitRegion/exitIp are known),
 * then the remaining plugins concurrently (respecting `onlyRegions`), then the
 * IP purity lookup (7-day `ip_cache` via `IpCachePort`).
 */
export async function runUnlockPlugins(params: {
  plugins: readonly ProbePlugin[];
  proxyFetch: ProbePluginContext['proxyFetch'];
  timeoutMs: number;
  node: ProxyNode;
  ipCache: IpCachePort;
  signal?: AbortSignal;
}): Promise<UnlockPluginOutcome> {
  const { plugins, proxyFetch, timeoutMs, node, ipCache, signal } = params;

  const checks: Record<string, ProbeCheckResult> = {};
  let exitIp: string | null = null;
  let exitRegion: string | null = node.meta?.detectedRegion ?? detectNodeRegion(node.name) ?? null;
  let cfStatus: CfStatus | null = null;
  let cfRegion: string | null = null;
  let cnRedirect = false;

  const cfPlugin = plugins.find((p) => p.id === 'cf_trace');
  if (cfPlugin) {
    const cfOut = await cfPlugin.run({ proxyFetch, timeoutMs });
    if (cfOut.check) checks[cfPlugin.id] = cfOut.check;
    if (cfOut.exitIp) exitIp = cfOut.exitIp;
    if (cfOut.cfRegion) cfRegion = cfOut.cfRegion;
    if (cfOut.exitRegion) exitRegion = cfOut.exitRegion;
    if (cfOut.cfStatus) cfStatus = cfOut.cfStatus;
  }

  // Fallback exit-IP discovery only when cf_trace was requested so targeted plugin probes avoid extra egress
  if (cfPlugin && !exitIp && !signal?.aborted) {
    const echoUrls = ['https://api.ipify.org', 'https://icanhazip.com'] as const;
    const echoTimeout = Math.min(timeoutMs, 3500);
    for (const url of echoUrls) {
      if (signal?.aborted) break;
      try {
        const echoSignal = signal
          ? AbortSignal.any([signal, AbortSignal.timeout(echoTimeout)])
          : AbortSignal.timeout(echoTimeout);
        const res = await proxyFetch(url, { signal: echoSignal });
        if (!res.ok) {
          void res.body?.cancel().catch(() => {});
          continue;
        }
        const candidate = (await res.text()).trim();
        if (
          /^(?:\d{1,3}\.){3}\d{1,3}$/.test(candidate) ||
          (candidate.includes(':') && /^[0-9a-fA-F:]+$/.test(candidate))
        ) {
          exitIp = candidate;
          break;
        }
      } catch {
        // Try next echo endpoint
      }
    }
  }

  const otherPlugins = plugins.filter((p) => p.id !== 'cf_trace');
  await Promise.all(
    otherPlugins.map(async (plugin) => {
      if (plugin.onlyRegions && plugin.onlyRegions.length > 0) {
        const reg = (exitRegion ?? cfRegion ?? '').toUpperCase();
        if (!reg || !plugin.onlyRegions.includes(reg)) return;
      }
      const out = await plugin.run({
        proxyFetch,
        timeoutMs,
        exitIp,
        exitRegion,
        cfRegion,
      });
      if (out.check) checks[plugin.id] = out.check;
      if (out.cnRedirect !== undefined) cnRedirect = out.cnRedirect;
    }),
  );

  let ispType: IspType | null = null;
  let isNativeIp: boolean | null = null;
  let fraudScore: number | null = null;
  if (exitIp && !signal?.aborted) {
    const purity = await lookupIpPurityWithCache(exitIp, ipCache, fetch, signal);
    if (purity) {
      ispType = purity.ispType;
      isNativeIp = purity.isNative;
      fraudScore = purity.fraudScore;
      if (purity.country) {
        exitRegion = purity.country;
        if (cfRegion && cfRegion !== purity.country) {
          cfStatus = 'ok_drift';
        }
      }
    }
  }

  return {
    exitIp,
    exitRegion,
    cfStatus,
    cfRegion,
    cnRedirect,
    ispType,
    isNativeIp,
    fraudScore,
    checks,
  };
}

/** Optional on-demand throughput measurement (kB/s) via speed.cloudflare.com. */
export async function measureThroughputKbps(
  proxyFetch: ProbePluginContext['proxyFetch'],
  downloadMb = 5,
  options: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<number | null> {
  try {
    const timeoutMs = options.timeoutMs ?? 20_000;
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = options.signal
      ? AbortSignal.any([options.signal, timeoutSignal])
      : timeoutSignal;
    const bytes = Math.round(downloadMb * 1024 * 1024);
    const t0 = Date.now();
    const res = await proxyFetch(`https://speed.cloudflare.com/__down?bytes=${bytes}`, {
      signal,
    });
    if (res.ok) {
      const buf = await res.arrayBuffer();
      if (signal.aborted) return null;
      const elapsedSec = Math.max(0.05, (Date.now() - t0) / 1000);
      return Math.round(buf.byteLength / 1024 / elapsedSec);
    }
  } catch {
    return null;
  }
  return null;
}
