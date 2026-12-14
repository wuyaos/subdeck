import { createServer } from 'node:net';

/**
 * Ports handed out by this module and not released yet. The OS bind probe below
 * is best-effort only (ports are closed before Mihomo binds them), so this
 * in-process guard is what guarantees two allocations never observe the same
 * port (Phase 2 collision guard). Runners call `releasePorts` after each batch's
 * `stopChildAndCleanup`.
 */
const activePorts = new Set<number>();

/** Give up instead of spinning forever if the OS keeps returning active ports. */
const MAX_ATTEMPTS_PER_PORT = 200;

/**
 * Ask the OS for `count` free loopback ports by binding ephemeral listeners and
 * closing them again. Results never intersect ports that are still active
 * (not released via `releasePorts`), including across concurrent allocations.
 */
export async function allocateFreePorts(count: number): Promise<number[]> {
  const ports: number[] = [];
  try {
    for (let i = 0; i < count; i += 1) {
      ports.push(await drawFreePort());
    }
  } catch (err) {
    // Never leak partially drawn ports on failure.
    releasePorts(ports);
    throw err;
  }
  return ports;
}

/** Release previously allocated ports back into the drawable pool. */
export function releasePorts(ports: readonly number[]): void {
  for (const port of ports) activePorts.delete(port);
}

/** Snapshot of ports currently reserved (test / observability helper). */
export function snapshotActivePorts(): number[] {
  return [...activePorts];
}

/** Bind an ephemeral listener on loopback, read the port, close the listener. */
async function bindEphemeralPort(): Promise<number> {
  const srv = createServer();
  try {
    await new Promise<void>((res, rej) => {
      srv.once('error', rej);
      srv.listen(0, '127.0.0.1', () => res());
    });
    const addr = srv.address();
    return addr && typeof addr === 'object' ? addr.port : -1;
  } finally {
    await new Promise<void>((r) => srv.close(() => r()));
  }
}

async function drawFreePort(): Promise<number> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS_PER_PORT; attempt += 1) {
    const port = await bindEphemeralPort();
    if (port > 0 && !activePorts.has(port)) {
      activePorts.add(port);
      return port;
    }
  }
  throw new Error(
    `Port allocator failed to draw a non-active port after ${MAX_ATTEMPTS_PER_PORT} attempts`,
  );
}
