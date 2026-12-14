import type { ChildProcess } from 'node:child_process';
import type { NodeHealthDto } from '@subdeck/shared/models';
import {
  buildListeners,
  buildProbeRunConfig,
  buildTempMihomoProxies,
  tagBatchNodes,
  wireDialerProxies,
} from './core-runner/config-builder';
import {
  CONTROLLER_READY_TIMEOUT_MS,
  createProbeRunDir,
  discoverMihomoBinary,
  sigtermChild,
  spawnMihomo,
  stopChildAndCleanup,
  waitForController,
  writeProbeConfig,
} from './core-runner/mihomo-process';
import { allocateFreePorts } from './core-runner/port-allocator';
import {
  checkLiveness,
  createListenerProxyFetch,
  makeDeadHealth,
  measureThroughputKbps,
  runUnlockPlugins,
} from './node-checks';
import { shuffleBySubnet24 } from './node-ordering';
import { PROBE_PLUGINS } from './plugins/registry';
import type { ManagedProbeAdapter, ManagedProbeRunInput, ProbeProgressEvent } from './types';

/** Hard ceiling on concurrent nodes per Mihomo batch (listeners + controller port). */
const MAX_BATCH_SIZE = 48;

/**
 * Local probe adapter: spawns a temporary Mihomo with one loopback listener per node,
 * runs liveness + unlock plugins + IP purity, then tears everything down.
 */
export function createManagedCoreProbeAdapter(): ManagedProbeAdapter {
  return {
    getStatus() {
      const corePath = discoverMihomoBinary();
      return { available: Boolean(corePath), corePath };
    },

    async runProbe(input: ManagedProbeRunInput): Promise<NodeHealthDto[]> {
      const corePath = discoverMihomoBinary();
      if (!corePath) {
        throw new Error('Mihomo binary not found');
      }

      const ordered = shuffleBySubnet24(input.nodes);
      if (ordered.length === 0) return [];

      const batchSize = Math.min(MAX_BATCH_SIZE, Math.max(1, input.concurrency));
      const selectedPlugins = PROBE_PLUGINS.filter((p) => input.pluginIds.includes(p.id));
      const results: NodeHealthDto[] = [];
      let completed = 0;
      let aliveCount = 0;

      const emit = (event: ProbeProgressEvent) => input.onProgress?.(event);
      const progress = (
        stage: 'liveness' | 'plugins',
        nodeName: string,
        result: NodeHealthDto,
      ): ProbeProgressEvent => ({
        type: 'progress',
        stage,
        completed,
        total: ordered.length,
        aliveCount,
        nodeName,
        result,
      });

      for (let offset = 0; offset < ordered.length; offset += batchSize) {
        if (input.signal?.aborted) break;
        const batch = ordered.slice(offset, offset + batchSize);
        const ports = await allocateFreePorts(batch.length + 1);
        const ctrlPort = ports[0]!;
        const listenerPorts = ports.slice(1);
        const secret = `probe-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

        const taggedNodes = tagBatchNodes(batch);
        const serializedProxies = buildTempMihomoProxies(taggedNodes);
        wireDialerProxies(serializedProxies, batch);
        const validProxyNames = new Set(serializedProxies.map((p) => String(p.name)));
        const listeners = buildListeners(batch.length, listenerPorts, validProxyNames);
        const cfg = buildProbeRunConfig({
          ctrlPort,
          secret,
          proxies: serializedProxies,
          listeners,
        });

        const runDir = createProbeRunDir();
        const cfgPath = writeProbeConfig(runDir, cfg);

        let child: ChildProcess | null = null;
        const onAbort = () => sigtermChild(child);
        input.signal?.addEventListener('abort', onAbort, { once: true });
        try {
          if (input.signal?.aborted) break;
          child = spawnMihomo(corePath, runDir, cfgPath);

          const ctrlUrl = `http://127.0.0.1:${ctrlPort}`;
          await waitForController(ctrlUrl, secret, CONTROLLER_READY_TIMEOUT_MS, input.signal);

          // Stage 1 + Stage 2 per node in parallel within this batch
          await Promise.all(
            batch.map(async (item, idx) => {
              if (input.signal?.aborted) return;
              const pName = `p_${idx}`;
              const now = Date.now();
              if (!validProxyNames.has(pName)) {
                const dead = makeDeadHealth(item.dedupKey, now);
                results.push(dead);
                completed += 1;
                emit(progress('liveness', item.node.name, dead));
                return;
              }

              // Stage 1: Mihomo /delay liveness check
              const latencyMs = await checkLiveness(
                ctrlUrl,
                secret,
                pName,
                input.timeoutMs,
                input.signal,
              );

              if (input.signal?.aborted) return;
              if (latencyMs === null) {
                const dead = makeDeadHealth(item.dedupKey, now);
                results.push(dead);
                completed += 1;
                emit(progress('liveness', item.node.name, dead));
                return;
              }

              aliveCount += 1;

              // Stage 2: Concurrent plugin checks over dedicated loopback listener
              const { proxyFetch, close } = createListenerProxyFetch(listenerPorts[idx]!);

              try {
                const outcome = await runUnlockPlugins({
                  plugins: selectedPlugins,
                  proxyFetch,
                  timeoutMs: input.timeoutMs,
                  node: item.node,
                  ipCache: input.ipCache,
                });

                // Optional on-demand speed test
                const speedKbps = input.speedTest
                  ? await measureThroughputKbps(proxyFetch, input.speedTestDownloadMb ?? 5)
                  : null;

                const health: NodeHealthDto = {
                  dedupKey: item.dedupKey,
                  alive: true,
                  latencyMs,
                  uptimeScore: 100,
                  exitIp: outcome.exitIp,
                  exitRegion: outcome.exitRegion,
                  cfStatus: outcome.cfStatus,
                  cfRegion: outcome.cfRegion,
                  cnRedirect: outcome.cnRedirect,
                  ispType: outcome.ispType,
                  isNativeIp: outcome.isNativeIp,
                  fraudScore: outcome.fraudScore,
                  speedKbps,
                  checks: outcome.checks,
                  checkedAt: Date.now(),
                };
                results.push(health);
                completed += 1;
                emit(progress('plugins', item.node.name, health));
              } finally {
                await close();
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
