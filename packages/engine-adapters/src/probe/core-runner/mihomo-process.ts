import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, promises as fsPromises, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import yaml from 'yaml';

const IS_WIN = process.platform === 'win32';
const BIN_NAME = IS_WIN ? 'mihomo.exe' : 'mihomo';

export const CONTROLLER_READY_TIMEOUT_MS = 6000;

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

export function isChildRunning(child: ChildProcess | null): child is ChildProcess {
  return Boolean(child && child.exitCode === null && child.signalCode === null);
}

/** Best-effort SIGTERM, used by the AbortSignal listener while a run is in flight. */
export function sigtermChild(child: ChildProcess | null): void {
  if (!isChildRunning(child)) return;
  try {
    child.kill('SIGTERM');
  } catch {
    // ignore
  }
}

export function createProbeRunDir(): string {
  const runDir = join(
    tmpdir(),
    `subdeck-probe-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  );
  mkdirSync(runDir, { recursive: true, mode: 0o700 });
  return runDir;
}

export function writeProbeConfig(runDir: string, cfg: Record<string, unknown>): string {
  const cfgPath = join(runDir, 'config.yaml');
  writeFileSync(cfgPath, yaml.stringify(cfg), { encoding: 'utf8', mode: 0o600 });
  return cfgPath;
}

export function spawnMihomo(corePath: string, runDir: string, cfgPath: string): ChildProcess {
  return spawn(corePath, ['-d', runDir, '-f', cfgPath], {
    stdio: 'ignore',
    windowsHide: true,
  });
}

export async function waitForController(
  ctrlUrl: string,
  secret: string,
  timeoutMs = CONTROLLER_READY_TIMEOUT_MS,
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

export async function stopChildAndCleanup(
  child: ChildProcess | null,
  runDir: string,
): Promise<void> {
  if (isChildRunning(child)) {
    await new Promise<void>((resolveExit) => {
      let settled = false;
      let termTimer: ReturnType<typeof setTimeout> | undefined;
      let killTimer: ReturnType<typeof setTimeout> | undefined;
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
      termTimer = setTimeout(() => {
        if (isChildRunning(child)) {
          try {
            child.kill('SIGKILL');
          } catch {
            finish();
          }
        }
      }, 2000);
      killTimer = setTimeout(finish, 2500);
    });
  }
  try {
    await fsPromises.rm(runDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
  } catch {
    // Best-effort cleanup
  }
}
