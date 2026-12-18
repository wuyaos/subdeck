import type { ChildProcess } from 'node:child_process';
import type { NodeHealthDto } from '@subdeck/shared/models';
import {
  buildListeners,
  buildProbeRunConfig,
  buildTempMihomoProxies,
  tagBatchNodes,
  wireDialerProxies,
} from '../core-runner/config-builder';
import { CONTROLLER_READY_TIMEOUT_MS } from '../core-runner/mihomo-process';
import {
  createListenerProxyFetch,
  makeDeadHealth,
  measureThroughputKbps,
  runUnlockPlugins,
} from '../node-checks';
import {
  at,
  concludePass2,
  PASS2_BATCH_SIZE,
  type Pass1AliveItem,
  runWithConcurrency,
  type TwoPassRunContext,
} from './context';

/** Pass 2: alive survivors only, PASS2_BATCH_SIZE per batch, 1 listener port per node. */
export async function runPass2(
  ctx: TwoPassRunContext,
  aliveItems: readonly Pass1AliveItem[],
): Promise<void> {
  for (let offset = 0; offset < aliveItems.length; offset += PASS2_BATCH_SIZE) {
    if (ctx.input.signal?.aborted) return;
    await runPass2Batch(ctx, aliveItems.slice(offset, offset + PASS2_BATCH_SIZE));
  }
}

/** One deep-probe batch: 1 controller + ≤32 listener ports on one temp Mihomo. */
async function runPass2Batch(
  ctx: TwoPassRunContext,
  batch: readonly Pass1AliveItem[],
): Promise<void> {
  const { input, deps } = ctx;
  const ports = await deps.allocatePorts(batch.length + 1);
  const ctrlPort = at(ports, 0, 'pass2 controller port');
  const listenerPorts = ports.slice(1);
  const secret = `probe-${deps.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const ctrlUrl = `http://127.0.0.1:${ctrlPort}`;
  const items = batch.map((entry) => entry.item);

  // Everything after port allocation runs under the finally below: a config /
  // run-dir / spawn failure must still release the reserved ports.
  let child: ChildProcess | null = null;
  let runDir: string | null = null;
  const onAbort = (): void => deps.sigtermChild(child);
  input.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    // Dialer companions must stay in the config: relay nodes test through their chain.
    const taggedNodes = tagBatchNodes(items);
    const serializedProxies = buildTempMihomoProxies(taggedNodes);
    wireDialerProxies(serializedProxies, items);
    const validProxyNames = new Set(serializedProxies.map((p) => String(p.name)));
    const listeners = buildListeners(items.length, listenerPorts, validProxyNames);
    const cfg = buildProbeRunConfig({ ctrlPort, secret, proxies: serializedProxies, listeners });

    runDir = deps.createRunDir();
    const cfgPath = deps.writeConfig(runDir, cfg);
    child = deps.spawnMihomo(ctx.corePath, runDir, cfgPath);
    try {
      await deps.waitForController(ctrlUrl, secret, CONTROLLER_READY_TIMEOUT_MS, input.signal);
    } catch (err) {
      // C1: abort during startup → tear down silently, resolve partial results.
      if (input.signal?.aborted) return;
      throw err;
    }

    await runWithConcurrency(batch, Math.max(1, input.concurrency), async (entry, idx) => {
      if (input.signal?.aborted) return;
      const item = entry.item;
      if (!validProxyNames.has(`p_${idx}`)) {
        // Alive in Pass 1 but failed to recompile here — record a dead conclusion.
        const dead = makeDeadHealth(item.dedupKey, deps.now());
        ctx.results.push(dead);
        concludePass2(ctx, item, dead);
        return;
      }
      const { proxyFetch, close } = createListenerProxyFetch(
        at(listenerPorts, idx, 'pass2 listener port'),
      );
      try {
        const outcome = await runUnlockPlugins({
          plugins: ctx.plugins,
          proxyFetch,
          timeoutMs: input.timeoutMs,
          node: item.node,
          ipCache: input.ipCache,
          signal: input.signal,
        });
        // Optional on-demand speed test — only when explicitly requested.
        const speedKbps = input.speedTest
          ? await measureThroughputKbps(proxyFetch, input.speedTestDownloadMb ?? 5, {
              timeoutMs: Math.max(input.timeoutMs * 2, 15_000),
              signal: input.signal,
            })
          : null;
        // C1: results still in flight when abort fires must not land.
        if (input.signal?.aborted) return;
        const health: NodeHealthDto = {
          dedupKey: item.dedupKey,
          alive: true,
          latencyMs: entry.latencyMs,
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
          checkedAt: deps.now(),
        };
        ctx.results.push(health);
        concludePass2(ctx, item, health);
      } finally {
        await close();
      }
    });
  } finally {
    input.signal?.removeEventListener('abort', onAbort);
    // runDir stays null only when the batch failed before the temp dir existed.
    if (runDir !== null) await deps.stopChildAndCleanup(child, runDir);
    deps.releasePorts(ports);
  }
}
