import type { ChildProcess } from 'node:child_process';
import type { TempMihomoRunConfig } from '../core-runner/config-builder';

/**
 * Seam between the two-pass runner and its process / port / clock side effects.
 *
 * 生产默认装配在 `managed-core.ts`（真实 Mihomo 子进程、OS 端口分配、控制器 REST 客户端）；
 * 测试注入内存假实现（不起真实 Mihomo、不联网）。
 */
export interface TwoPassRunnerDeps {
  /** Reserve `count` loopback ports; the caller owns them until `releasePorts`. */
  allocatePorts(count: number): Promise<number[]>;
  /** Return previously allocated ports to the drawable pool. */
  releasePorts(ports: readonly number[]): void;
  /** Create the temp run dir that holds one batch's Mihomo config. */
  createRunDir(): string;
  /** Serialize the batch config into the run dir; return the config file path. */
  writeConfig(runDir: string, cfg: TempMihomoRunConfig): string;
  /** Spawn the temp Mihomo process for one batch. */
  spawnMihomo(corePath: string, runDir: string, cfgPath: string): ChildProcess;
  /** Best-effort SIGTERM, used by the AbortSignal listener while a batch is in flight. */
  sigtermChild(child: ChildProcess | null): void;
  /** Kill the child (if still running) and remove the run dir; called once per batch. */
  stopChildAndCleanup(child: ChildProcess | null, runDir: string): Promise<void>;
  /** Poll the temp controller until it answers /version (or abort / timeout). */
  waitForController(
    ctrlUrl: string,
    secret: string,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<void>;
  /** Controller REST liveness check: measured delay ms, or null when dead/unreachable. */
  fetchDelay(
    ctrlUrl: string,
    secret: string,
    proxyName: string,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<number | null>;
  /** Wall clock for batch secrets / checkedAt stamps (injectable for deterministic tests). */
  now(): number;
}
