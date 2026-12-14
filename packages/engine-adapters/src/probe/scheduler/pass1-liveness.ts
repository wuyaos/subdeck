import type { ChildProcess } from 'node:child_process';
import {
  buildProbeRunConfig,
  buildTempMihomoProxies,
  tagBatchNodes,
  wireDialerProxies,
} from '../core-runner/config-builder';
import { CONTROLLER_READY_TIMEOUT_MS } from '../core-runner/mihomo-process';
import { makeDeadHealth, makeTempAliveHealth } from '../node-checks';
import type { ProbeTargetItem } from '../types';
import {
  at,
  concludePass1,
  PASS1_BATCH_SIZE,
  PASS1_DELAY_CONCURRENCY,
  type Pass1AliveItem,
  runWithConcurrency,
  type TwoPassRunContext,
} from './context';

/** Alive nodes carried into Pass 2, in Pass 1 sweep order. */
export type { Pass1AliveItem } from './context';

/** Pass 1: zero-port liveness sweep over all nodes, PASS1_BATCH_SIZE per batch. */
export async function runPass1(ctx: TwoPassRunContext): Promise<Pass1AliveItem[]> {
  const alive: Pass1AliveItem[] = [];
  const delayConcurrency = Math.max(PASS1_DELAY_CONCURRENCY, ctx.input.concurrency);
  for (let offset = 0; offset < ctx.total; offset += PASS1_BATCH_SIZE) {
    if (ctx.input.signal?.aborted) break;
    const batch = ctx.ordered.slice(offset, offset + PASS1_BATCH_SIZE);
    alive.push(...(await runPass1Batch(ctx, batch, delayConcurrency)));
  }
  return alive;
}

/**
 * One zero-port Pass 1 batch: a temp Mihomo with NO listeners (only the
 * external-controller answers); liveness via controller REST /delay.
 */
async function runPass1Batch(
  ctx: TwoPassRunContext,
  batch: readonly ProbeTargetItem[],
  delayConcurrency: number,
): Promise<Pass1AliveItem[]> {
  const { input, deps } = ctx;
  // Controller port only — Pass 1 never binds listener ports.
  const ports = await deps.allocatePorts(1);
  const ctrlPort = at(ports, 0, 'pass1 controller port');
  const secret = `probe-${deps.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const ctrlUrl = `http://127.0.0.1:${ctrlPort}`;

  // Everything after port allocation runs under the finally below: a config /
  // run-dir / spawn failure must still release the reserved controller port.
  let child: ChildProcess | null = null;
  let runDir: string | null = null;
  const onAbort = (): void => deps.sigtermChild(child);
  input.signal?.addEventListener('abort', onAbort, { once: true });
  const alive: Pass1AliveItem[] = [];
  try {
    // Dialer companions must stay in the config: relay nodes test through their chain.
    const taggedNodes = tagBatchNodes(batch);
    const serializedProxies = buildTempMihomoProxies(taggedNodes);
    wireDialerProxies(serializedProxies, batch);
    const validProxyNames = new Set(serializedProxies.map((p) => String(p.name)));
    const cfg = buildProbeRunConfig({
      ctrlPort,
      secret,
      proxies: serializedProxies,
      listeners: [],
    });

    runDir = deps.createRunDir();
    const cfgPath = deps.writeConfig(runDir, cfg);
    child = deps.spawnMihomo(ctx.corePath, runDir, cfgPath);
    try {
      await deps.waitForController(ctrlUrl, secret, CONTROLLER_READY_TIMEOUT_MS, input.signal);
    } catch (err) {
      // C1: abort during startup → tear down silently, resolve partial results.
      if (input.signal?.aborted) return alive;
      throw err;
    }

    await runWithConcurrency(batch, delayConcurrency, async (item, idx) => {
      if (input.signal?.aborted) return;
      const pName = `p_${idx}`;
      const now = deps.now();
      const concludeDead = (): void => {
        const dead = makeDeadHealth(item.dedupKey, now);
        ctx.results.push(dead);
        concludePass1(ctx, item, dead);
      };
      // Invalid (uncompilable) node config → dead without a controller roundtrip.
      if (!validProxyNames.has(pName)) {
        concludeDead();
        return;
      }
      // C2: Mihomo controller /delay liveness — zero extra ports.
      const latencyMs = await deps.fetchDelay(
        ctrlUrl,
        secret,
        pName,
        input.timeoutMs,
        input.signal,
      );
      // Aborted checks must not mark the node dead.
      if (input.signal?.aborted) return;
      if (latencyMs === null) {
        concludeDead();
        return;
      }
      ctx.counters.aliveCount += 1;
      concludePass1(ctx, item, makeTempAliveHealth(item.dedupKey, latencyMs, now));
      alive.push({ item, latencyMs });
    });
  } finally {
    input.signal?.removeEventListener('abort', onAbort);
    // runDir stays null only when the batch failed before the temp dir existed.
    if (runDir !== null) await deps.stopChildAndCleanup(child, runDir);
    deps.releasePorts(ports);
  }
  return alive;
}
