import type { NodeHealthDto } from '@subdeck/shared/models';
import type { ProbePlugin } from '../plugins/types';
import type { ManagedProbeRunInput, ProbeProgressEvent, ProbeTargetItem } from '../types';
import type { TwoPassRunnerDeps } from './types';

/** Pass 1 batch size: zero-port liveness sweep per temp Mihomo instance. */
export const PASS1_BATCH_SIZE = 120;
/** Pass 2 batch size: alive nodes deep-probed with one listener port each. */
export const PASS2_BATCH_SIZE = 32;
/** Pass 1 default ceiling for concurrent controller /delay requests. */
export const PASS1_DELAY_CONCURRENCY = 32;

/** Alive node carried from Pass 1 into Pass 2 with its base latency. */
export interface Pass1AliveItem {
  item: ProbeTargetItem;
  latencyMs: number;
}

/** Shared mutable state threaded through both passes of one runProbe call. */
export interface TwoPassRunContext {
  input: ManagedProbeRunInput;
  deps: TwoPassRunnerDeps;
  corePath: string;
  plugins: readonly ProbePlugin[];
  /** Subnet-shuffled probe targets (Pass 1 sweep order). */
  ordered: readonly ProbeTargetItem[];
  total: number;
  results: NodeHealthDto[];
  counters: {
    /** Nodes with an interim (Pass 1) or final (Pass 2) conclusion. */
    completed: number;
    aliveCount: number;
    aliveTotal: number;
  };
  emit(event: ProbeProgressEvent): void;
}

/** Strict indexed access without non-null assertions (biome: noNonNullAssertion). */
export function at<T>(items: readonly T[], index: number, what: string): T {
  const value = items[index];
  if (value === undefined) {
    throw new Error(`Probe runner: missing ${what} at index ${index}`);
  }
  return value;
}

/** Hand-written worker-pool limiter (no third-party concurrency deps). */
export async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(limit, items.length));
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      const item = items[cursor];
      cursor += 1;
      if (item === undefined) return;
      await fn(item, index);
    }
  });
  await Promise.all(workers);
}

/** Pass 1 frame: interim conclusion for one node (dead DTO or alive-only temp DTO). */
export function concludePass1(
  ctx: TwoPassRunContext,
  item: ProbeTargetItem,
  result: NodeHealthDto,
): void {
  ctx.counters.completed += 1;
  ctx.emit({
    type: 'liveness',
    stage: 'liveness',
    phase: 1,
    completed: ctx.counters.completed,
    total: ctx.total,
    aliveCount: ctx.counters.aliveCount,
    nodeName: item.node.name,
    result,
  });
}

/** Pass 2 frame: final conclusion for one deep-probed node. */
export function concludePass2(
  ctx: TwoPassRunContext,
  item: ProbeTargetItem,
  result: NodeHealthDto,
): void {
  ctx.counters.completed += 1;
  ctx.emit({
    type: 'progress',
    stage: 'plugins',
    phase: 2,
    completed: ctx.counters.completed,
    total: ctx.total,
    aliveCount: ctx.counters.aliveCount,
    aliveTotal: ctx.counters.aliveTotal,
    nodeName: item.node.name,
    result,
  });
}
