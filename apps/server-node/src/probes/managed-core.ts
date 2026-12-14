import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, promises as fsPromises, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  PROBE_PLUGINS,
  lookupIpPurityWithCache,
  type ProbeAdapter,
  type ProbeRunExecutionInput,
} from '@subdeck/api';
import { compileTemplate, detectNodeRegion } from '@subdeck/engine';
import { createDefaultTemplateIR } from '@subdeck/shared/ir';
import type { CfStatus, NodeHealthDto, ProbeCheckResult, ProxyNode } from '@subdeck/shared/models';
import ipaddr from 'ipaddr.js';
import { ProxyAgent, fetch as undiciFetch } from 'undici';
import yaml from 'yaml';

const IS_WIN = process.platform === 'win32';
const BIN_NAME = IS_WIN ? 'mihomo.exe' : 'mihomo';

export function discoverMihomoBinary(): string | null {
  const candidates: string[] = [];
  if (process.env.MIHOMO_BIN_PATH?.trim()) {
    candidates.push(process.env.MIHOMO_BIN_PATH.trim());
  }
  candidates.push(resolve(process.cwd(), 'data', 'bin', BIN_NAME));
  candidates.push('/usr/local/bin/mihomo');

  if (IS_WIN) {
    const localAppData = process.env.LOCALAPPDATA || '';
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
    candidates.push(
      join(programFiles, 'Clash Party', 'resources', 'sidecar', 'mihomo.exe'),
      join(localAppData, 'Programs', 'Clash Party', 'resources', 'sidecar', 'mihomo.exe'),
      join(programFiles, 'Mihomo Party', 'resources', 'sidecar', 'mihomo.exe'),
      join(localAppData, 'Programs', 'Mihomo Party', 'resources', 'sidecar', 'mihomo.exe'),
      join(programFiles, 'Clash Verge', 'resources', 'sidecar', 'verge-mihomo.exe'),
    );
  }

  for (const p of candidates) {
    if (p && existsSync(p)) return p;
  }

  // Search PATH
  const pathEnv = process.env.PATH || '';
  const sep = IS_WIN ? ';' : ':';
  for (const dir of pathEnv.split(sep)) {
    if (!dir) continue;
    const full = join(dir, BIN_NAME);
    if (existsSync(full)) return full;
  }
  return null;
}

/**
 * Group nodes by `/24` IPv4 subnet (or root domain) and round-robin interleave
 * to avoid hammering the same entry IP concurrently.
 */
export function shuffleBySubnet24<T extends { node: ProxyNode }>(items: readonly T[]): T[] {
  const buckets = new Map<string, T[]>();
  for (const item of items) {
    const server = item.node.server.trim().toLowerCase();
    let bucketKey = server;
    if (ipaddr.isValid(server)) {
      try {
        const parsed = ipaddr.parse(server);
        if (parsed.kind() === 'ipv4') {
          const octets = (parsed as ipaddr.IPv4).octets;
          bucketKey = `${octets[0]}.${octets[1]}.${octets[2]}.0/24`;
        } else {
          bucketKey = parsed.toNormalizedString().split(':').slice(0, 4).join(':');
        }
      } catch {
        // Keep raw server
      }
    } else {
      const parts = server.split('.');
      bucketKey = parts.length >= 2 ? parts.slice(-2).join('.') : server;
    }
    const list = buckets.get(bucketKey) ?? [];
    list.push(item);
    buckets.set(bucketKey, list);
  }

  const queues = [...buckets.values()].sort((a, b) => b.length - a.length);
  const out: T[] = [];
  let remaining = true;
  while (remaining) {
    remaining = false;
    for (const q of queues) {
      const next = q.shift();
      if (next) {
        out.push(next);
        remaining = true;
      }
    }
  }
  return out;
}

async function allocateFreePorts(count: number): Promise<number[]> {
  const servers: ReturnType<typeof createServer>[] = [];
  const ports: number[] = [];
  try {
    for (let i = 0; i < count; i += 1) {
      const srv = createServer();
      await new Promise<void>((res, rej) => {
        srv.once('error', rej);
        srv.listen(0, '127.0.0.1', () => res());
      });
      const addr = srv.address();
      if (addr && typeof addr === 'object') {
        ports.push(addr.port);
      }
      servers.push(srv);
    }
  } finally {
    await Promise.all(servers.map((s) => new Promise<void>((r) => s.close(() => r()))));
  }
  return ports;
}

async function waitForController(
  ctrlUrl: string,
  secret: string,
  timeoutMs = 6000,
  signal?: AbortSignal,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (signal?.aborted) {
      throw new Error('Probe aborted');
    }
    try {
      const res = await fetch(`${ctrlUrl}/version`, {
        headers: { Authorization: `Bearer ${secret}` },
        signal,
      });
      if (res.ok) return;
    } catch {
      if (signal?.aborted) throw new Error('Probe aborted');
      // Not ready yet
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('Timed out waiting for temporary Mihomo probe controller');
}

async function stopChildAndCleanup(child: ChildProcess | null, runDir: string): Promise<void> {
  if (child && child.exitCode === null && child.signalCode === null) {
    await new Promise<void>((resolveExit) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(termTimer);
        clearTimeout(killTimer);
        resolveExit();
      };
      child.once('exit', finish);
      child.once('close', finish);
      try {
        child.kill('SIGTERM');
      } catch {
        finish();
        return;
      }
      const termTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          try {
            child.kill('SIGKILL');
          } catch {
            finish();
          }
        }
      }, 2000);
      const killTimer = setTimeout(finish, 2500);
    });
  }
  try {
    await fsPromises.rm(runDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
  } catch {
    // Best-effort cleanup
  }
}

function buildTempMihomoProxies(nodes: readonly ProxyNode[]): Record<string, unknown>[] {
  const ir = createDefaultTemplateIR({
    clientBase: {
      fullConfig: false,
      mixedPort: 0,
      allowLan: false,
      unifiedDelay: true,
      tcpConcurrent: true,
      singboxTun: false,
      singboxClashApi: false,
    },
    dns: {
      enabled: false,
      preset: 'anti-leak-fakeip',
      mode: 'fake-ip',
      ipv6: false,
      respectRules: false,
      dnsProxyGroupId: null,
      bootstrapDns: [],
      domesticDns: [],
      proxyServerDns: [],
      overseasDns: [],
      windowsNcsiBypass: false,
      extraFakeIpBypass: [],
      fakeIpRangeV4: '198.18.0.1/16',
      fakeIpRangeV6: 'fc00::/18',
      hosts: {},
    },
    nodePipeline: {
      dedup: { enabled: false, strategy: 'server_port_type_creds', keep: 'first' },
      filters: {
        excludeInfoNodes: false,
        excludeKeywords: [],
        includeKeywords: [],
        excludeRegions: [],
        includeRegions: [],
        multiplierFilter: { enabled: false, includeUnknown: true },
      },
      rename: {
        preset: 'classic',
        sourcePrefix: { enabled: false, format: 'none' },
        flagFronting: false,
        emojiTagging: { enabled: false, useBuiltin364Rules: false, removeOldEmoji: false, customRules: [] },
        replacements: [],
        normalizeWhitespace: false,
        dedupNodeNames: false,
      },
    },
  });

  const compiled = compileTemplate({
    ir,
    nodes: [...nodes],
    target: 'mihomo',
    mode: 'preview',
  });
  const doc = (yaml.parse(compiled.content) ?? {}) as { proxies?: Record<string, unknown>[] };
  return doc.proxies ?? [];
}

export function createManagedCoreProbeAdapter(): ProbeAdapter {
  return {
    getStatus() {
      const corePath = discoverMihomoBinary();
      return { available: Boolean(corePath), corePath };
    },

    async runProbe(input: ProbeRunExecutionInput): Promise<NodeHealthDto[]> {
      const corePath = discoverMihomoBinary();
      if (!corePath) {
        throw new Error('Mihomo binary not found');
      }

      const ordered = shuffleBySubnet24(input.nodes);
      if (ordered.length === 0) return [];

      const batchSize = Math.min(48, Math.max(1, input.concurrency));
      const selectedPlugins = PROBE_PLUGINS.filter((p) => input.pluginIds.includes(p.id));
      const results: NodeHealthDto[] = [];
      let completed = 0;
      let aliveCount = 0;

      for (let offset = 0; offset < ordered.length; offset += batchSize) {
        if (input.signal?.aborted) break;
        const batch = ordered.slice(offset, offset + batchSize);
        const ports = await allocateFreePorts(batch.length + 1);
        const ctrlPort = ports[0]!;
        const listenerPorts = ports.slice(1);
        const secret = `probe-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

        // Give each node a safe deterministic unique name in the temp Mihomo instance
        const taggedNodes: ProxyNode[] = batch.map((b, i) => ({
          ...b.node,
          name: `p_${i}`,
        }));

        // Support chain-proxy (dialer-proxy) for landing nodes via explicit dialerNode
        for (let i = 0; i < batch.length; i += 1) {
          const dialerNode = batch[i]!.dialerNode;
          if (dialerNode) {
            taggedNodes.push({ ...dialerNode, name: `dialer_${i}` });
          }
        }

        const serializedProxies = buildTempMihomoProxies(taggedNodes);
        const serializedByName = new Map(serializedProxies.map((p) => [String(p.name), p]));
        for (let i = 0; i < batch.length; i += 1) {
          const dialerTag = `dialer_${i}`;
          const targetProxy = serializedByName.get(`p_${i}`);
          if (batch[i]!.dialerNode && targetProxy && serializedByName.has(dialerTag)) {
            targetProxy['dialer-proxy'] = dialerTag;
          }
        }
        const validProxyNames = new Set(serializedProxies.map((p) => String(p.name)));

        const listeners = batch
          .map((_, i) =>
            validProxyNames.has(`p_${i}`)
              ? {
                  name: `in_${i}`,
                  type: 'mixed',
                  port: listenerPorts[i]!,
                  listen: '127.0.0.1',
                  proxy: `p_${i}`,
                }
              : null,
          )
          .filter(Boolean);

        const cfg = {
          mode: 'rule',
          'allow-lan': false,
          'log-level': 'silent',
          'unified-delay': true,
          'external-controller': `127.0.0.1:${ctrlPort}`,
          secret,
          proxies: serializedProxies,
          listeners,
          rules: ['MATCH,DIRECT'],
        };

        const runDir = join(tmpdir(), `subdeck-probe-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
        mkdirSync(runDir, { recursive: true });
        const cfgPath = join(runDir, 'config.yaml');
        writeFileSync(cfgPath, yaml.stringify(cfg), 'utf8');

        let child: ChildProcess | null = null;
        const onAbort = () => {
          if (child && child.exitCode === null && child.signalCode === null) {
            try {
              child.kill('SIGTERM');
            } catch {
              // ignore
            }
          }
        };
        input.signal?.addEventListener('abort', onAbort, { once: true });
        try {
          if (input.signal?.aborted) break;
          child = spawn(corePath, ['-d', runDir, '-f', cfgPath], {
            stdio: 'ignore',
            windowsHide: true,
          });

          const ctrlUrl = `http://127.0.0.1:${ctrlPort}`;
          await waitForController(ctrlUrl, secret, 6000, input.signal);

          // Stage 1 + Stage 2 per node in parallel within this batch
          await Promise.all(
            batch.map(async (item, idx) => {
              if (input.signal?.aborted) return;
              const pName = `p_${idx}`;
              const now = Date.now();
              if (!validProxyNames.has(pName)) {
                const dead: NodeHealthDto = {
                  dedupKey: item.dedupKey,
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
                results.push(dead);
                completed += 1;
                input.onProgress?.({
                  type: 'progress',
                  stage: 'liveness',
                  completed,
                  total: ordered.length,
                  aliveCount,
                  nodeName: item.node.name,
                  result: dead,
                });
                return;
              }

              // Stage 1: Mihomo /delay liveness check
              let latencyMs: number | null = null;
              try {
                const delayUrl = `${ctrlUrl}/proxies/${encodeURIComponent(pName)}/delay?url=${encodeURIComponent('https://www.gstatic.com/generate_204')}&timeout=${input.timeoutMs}`;
                const delayRes = await fetch(delayUrl, {
                  headers: { Authorization: `Bearer ${secret}` },
                  signal: input.signal,
                });
                if (delayRes.ok) {
                  const data = (await delayRes.json()) as { delay?: number };
                  if (typeof data.delay === 'number' && data.delay > 0) {
                    latencyMs = Math.round(data.delay);
                  }
                }
              } catch {
                latencyMs = null;
              }

              if (input.signal?.aborted) return;
              if (latencyMs === null) {
                const dead: NodeHealthDto = {
                  dedupKey: item.dedupKey,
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
                results.push(dead);
                completed += 1;
                input.onProgress?.({
                  type: 'progress',
                  stage: 'liveness',
                  completed,
                  total: ordered.length,
                  aliveCount,
                  nodeName: item.node.name,
                  result: dead,
                });
                return;
              }

              aliveCount += 1;

              // Stage 2: Concurrent plugin checks over dedicated loopback listener
              const agent = new ProxyAgent(`http://127.0.0.1:${listenerPorts[idx]!}`);
              const proxyFetch = (url: string, init?: RequestInit) =>
                undiciFetch(url, {
                  ...(init ? (init as Record<string, unknown>) : {}),
                  dispatcher: agent,
                } as Parameters<typeof undiciFetch>[1]) as unknown as Promise<Response>;

              const checks: Record<string, ProbeCheckResult> = {};
              let exitIp: string | null = null;
              let exitRegion: string | null = item.node.meta?.detectedRegion ?? detectNodeRegion(item.node.name) ?? null;
              let cfStatus: CfStatus | null = null;
              let cfRegion: string | null = null;
              let cnRedirect = false;

              try {
                // Run cf_trace first if selected so we know exitRegion/exitIp for regional & IP purity plugins
                const cfPlugin = selectedPlugins.find((p) => p.id === 'cf_trace');
                if (cfPlugin) {
                  const cfOut = await cfPlugin.run({ proxyFetch, timeoutMs: input.timeoutMs });
                  if (cfOut.check) checks[cfPlugin.id] = cfOut.check;
                  if (cfOut.exitIp) exitIp = cfOut.exitIp;
                  if (cfOut.cfRegion) cfRegion = cfOut.cfRegion;
                  if (cfOut.exitRegion) exitRegion = cfOut.exitRegion;
                  if (cfOut.cfStatus) cfStatus = cfOut.cfStatus;
                }

                // Run remaining plugins concurrently (respecting `onlyRegions`)
                const otherPlugins = selectedPlugins.filter((p) => p.id !== 'cf_trace');
                await Promise.all(
                  otherPlugins.map(async (plugin) => {
                    if (plugin.onlyRegions && plugin.onlyRegions.length > 0) {
                      const reg = (exitRegion ?? cfRegion ?? '').toUpperCase();
                      if (!reg || !plugin.onlyRegions.includes(reg)) return;
                    }
                    const out = await plugin.run({
                      proxyFetch,
                      timeoutMs: input.timeoutMs,
                      exitIp,
                      exitRegion,
                      cfRegion,
                    });
                    if (out.check) checks[plugin.id] = out.check;
                    if (out.cnRedirect !== undefined) cnRedirect = out.cnRedirect;
                  }),
                );

                // IP purity lookup (cached 7d in ip_cache)
                let ispType: NodeHealthDto['ispType'] = null;
                let isNativeIp: boolean | null = null;
                let fraudScore: number | null = null;
                if (exitIp) {
                  const purity = await lookupIpPurityWithCache(exitIp, input.dbRuntime);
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

                // Optional on-demand speed test
                let speedKbps: number | null = null;
                if (input.speedTest) {
                  try {
                    const bytes = Math.round((input.speedTestDownloadMb ?? 5) * 1024 * 1024);
                    const t0 = Date.now();
                    const res = await proxyFetch(`https://speed.cloudflare.com/__down?bytes=${bytes}`);
                    if (res.ok) {
                      const buf = await res.arrayBuffer();
                      const elapsedSec = Math.max(0.05, (Date.now() - t0) / 1000);
                      speedKbps = Math.round(buf.byteLength / 1024 / elapsedSec);
                    }
                  } catch {
                    speedKbps = null;
                  }
                }

                const health: NodeHealthDto = {
                  dedupKey: item.dedupKey,
                  alive: true,
                  latencyMs,
                  uptimeScore: 100,
                  exitIp,
                  exitRegion,
                  cfStatus,
                  cfRegion,
                  cnRedirect,
                  ispType,
                  isNativeIp,
                  fraudScore,
                  speedKbps,
                  checks,
                  checkedAt: Date.now(),
                };
                results.push(health);
                completed += 1;
                input.onProgress?.({
                  type: 'progress',
                  stage: 'plugins',
                  completed,
                  total: ordered.length,
                  aliveCount,
                  nodeName: item.node.name,
                  result: health,
                });
              } finally {
                await agent.close().catch(() => {});
              }
            }),
          );
        } finally {
          input.signal?.removeEventListener('abort', onAbort);
          await stopChildAndCleanup(child, runDir);
        }
      }

      return results;
    },
  };
}
