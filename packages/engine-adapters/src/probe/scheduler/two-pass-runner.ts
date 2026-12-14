import type { NodeHealthDto } from '@subdeck/shared/models';
import type { ManagedProbeRunInput } from '../types';
import type { TwoPassRunContext } from './context';
import type { TwoPassRunnerDeps } from './types';

/**
 * Two-pass probe scheduling:
 *
 * Pass 1 — zero-port liveness sweep over ALL nodes in PASS1_BATCH_SIZE chunks.
 * Each batch's temp Mihomo config carries NO listeners (only its
 * external-controller answers); liveness comes from REST
 * `GET /proxies/{name}/delay`. Dead nodes conclude immediately (full
 * alive:false DTO + `liveness` progress frame per C2).
 *
 * Pass 2 — only Pass 1 survivors, PASS2_BATCH_SIZE per batch with one listener
 * port per node; reuses runUnlockPlugins semantics (7-day ip_cache,
 * onlyRegions auto-skip) and the optional on-demand speed test.
 *
 * C1 abort semantics: any abort stops new dispatch, SIGTERMs the in-flight
 * child, cleans the temp dir, releases ports, and RESOLVES the collected
 * results. Nodes that were alive in Pass 1 but never deep-probed do NOT enter
 * the result set (avoids EMA penalizing them); in-flight Pass 2 outcomes that
 * land after abort are discarded.
 */
export async function runTwoPassProbe(
  input: ManagedProbeRunInput,
  deps: TwoPassRunnerDeps,
  corePath: string,
): Promise<NodeHealthDto[]> {
  const ctx: TwoPassRunContext = {
    input,
    deps,
    corePath,
    plugins: [],
    ordered: [],
    total: 0,
    results: [],
    counters: { completed: 0, aliveCount: 0, aliveTotal: 0 },
    emit: (event) => input.onProgress?.(event),
  };
  // Lazy imports kept out of module init to avoid cycles with node-checks.
  const { shuffleBySubnet24 } = await import('../node-ordering');
  const { PROBE_PLUGINS } = await import('../plugins/registry');
  const { runPass1 } = await import('./pass1-liveness');
  const { runPass2 } = await import('./pass2-deep-probe');

  ctx.ordered = shuffleBySubnet24(input.nodes);
  if (ctx.ordered.length === 0) return [];
  ctx.total = ctx.ordered.length;
  ctx.plugins = PROBE_PLUGINS.filter((p) => input.pluginIds.includes(p.id));

  // Pass 1: zero-port liveness sweep; dead nodes land in results immediately.
  const aliveItems = await runPass1(ctx);
  ctx.counters.aliveTotal = aliveItems.length;
  // C1: abort → resolve collected results, never start Pass 2.
  if (input.signal?.aborted) return ctx.results;

  if (aliveItems.length > 0) {
    ctx.emit({
      type: 'start',
      stage: 'plugins',
      phase: 2,
      completed: ctx.counters.completed,
      total: ctx.total,
      aliveCount: ctx.counters.aliveCount,
      aliveTotal: ctx.counters.aliveTotal,
    });
    // Pass 2: only Pass 1 survivors, one listener port per node.
    await runPass2(ctx, aliveItems);
  }
  return ctx.results;
}
