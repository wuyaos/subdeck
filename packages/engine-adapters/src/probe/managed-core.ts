import type { TempMihomoRunConfig } from './core-runner/config-builder';
import {
  createProbeRunDir,
  discoverMihomoBinary,
  sigtermChild,
  spawnMihomo,
  stopChildAndCleanup,
  waitForController,
  writeProbeConfig,
} from './core-runner/mihomo-process';
import { allocateFreePorts, releasePorts } from './core-runner/port-allocator';
import { runTwoPassProbe } from './scheduler/two-pass-runner';
import type { TwoPassRunnerDeps } from './scheduler/types';
import type { ManagedProbeAdapter, ManagedProbeRunInput } from './types';

/**
 * Controller `/delay` timeout ceiling passed as the mihomo handshake budget and
 * used as the HTTP request deadline for the liveness probe itself.
 */
const DELAY_HTTP_TIMEOUT_MS = 10000;

/** Full HTTP(S) URL passed to Mihomo controller `/proxies/{name}/delay`. */
export const PROBE_DELAY_TEST_URL = 'https://www.gstatic.com/generate_204';

export function buildControllerDelayUrl(
  ctrlUrl: string,
  proxyName: string,
  timeoutMs: number,
): string {
  return `${ctrlUrl}/proxies/${encodeURIComponent(proxyName)}/delay?url=${encodeURIComponent(PROBE_DELAY_TEST_URL)}&timeout=${timeoutMs}`;
}

/**
 * Production wiring of the two-pass runner: real temp Mihomo child processes,
 * OS port allocation and external-controller REST calls. Tests inject fakes
 * over the same `TwoPassRunnerDeps` interface (no real Mihomo, no network).
 */
function createDefaultRunnerDeps(): TwoPassRunnerDeps {
  return {
    allocatePorts: (count) => allocateFreePorts(count),
    releasePorts: (ports) => releasePorts(ports),
    createRunDir: () => createProbeRunDir(),
    writeConfig: (runDir: string, cfg: TempMihomoRunConfig) => writeProbeConfig(runDir, cfg),
    spawnMihomo: (corePath: string, runDir: string, cfgPath: string) =>
      spawnMihomo(corePath, runDir, cfgPath),
    sigtermChild: (child) => sigtermChild(child),
    stopChildAndCleanup: (child, runDir) => stopChildAndCleanup(child, runDir),
    waitForController: (ctrlUrl, secret, timeoutMs, signal) =>
      waitForController(ctrlUrl, secret, timeoutMs, signal),
    fetchDelay: (ctrlUrl, secret, proxyName, timeoutMs, signal) =>
      fetchDelay(ctrlUrl, secret, proxyName, timeoutMs, signal),
    now: () => Date.now(),
  };
}

/**
 * Controller REST liveness: `GET /proxies/{name}/delay?url=<encoded_gstatic_204>&timeout=`.
 * Returns the measured delay in ms, or null when the request fails, the answer
 * is non-2xx (proxy handshake timeout) or `delay <= 0`. Aborting the signal
 * also yields null — the caller re-checks the signal before judging a node.
 */
async function fetchDelay(
  ctrlUrl: string,
  secret: string,
  proxyName: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<number | null> {
  const controller = new AbortController();
  const httpBudgetMs = Math.max(DELAY_HTTP_TIMEOUT_MS, timeoutMs + 2000);
  const timer = setTimeout(() => controller.abort(), httpBudgetMs);
  const onOuterAbort = (): void => controller.abort();
  signal?.addEventListener('abort', onOuterAbort, { once: true });
  try {
    const url = buildControllerDelayUrl(ctrlUrl, proxyName, timeoutMs);
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${secret}` },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { delay?: unknown };
    const delay = typeof json.delay === 'number' ? json.delay : null;
    return delay !== null && delay > 0 ? delay : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onOuterAbort);
  }
}

/**
 * Managed probe adapter: two-pass probing inside temp Mihomo child processes.
 * Public surface (`createManagedCoreProbeAdapter`, `runProbe(input)` signature,
 * `getStatus`) must stay stable — apps/server-node wires it by structure.
 */
export function createManagedCoreProbeAdapter(): ManagedProbeAdapter {
  const runnerDeps = createDefaultRunnerDeps();
  return {
    async runProbe(input: ManagedProbeRunInput) {
      const corePath = discoverMihomoBinary();
      if (!corePath) {
        throw new Error('Mihomo binary not found; probing is unavailable');
      }
      return runTwoPassProbe(input, runnerDeps, corePath);
    },
    getStatus() {
      const corePath = discoverMihomoBinary();
      return { available: corePath !== null, corePath };
    },
  };
}
