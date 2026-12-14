import { createServer } from 'node:net';

/**
 * Ask the OS for `count` free loopback ports by binding ephemeral listeners and
 * closing them again. Ports are released before Mihomo binds them, so this is a
 * best-effort hint rather than a reservation (collision guard is Phase 2).
 */
export async function allocateFreePorts(count: number): Promise<number[]> {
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
