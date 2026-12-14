import type { NodeHealthDto, ProxyNode } from '@subdeck/shared/models';
import type { IpCachePort } from './plugins/ip-purity/port';

/**
 * engine-adapters 侧的探测契约。
 *
 * 与 api 包 (`packages/api/src/types.ts`) 中的 `ProbeTargetItem` / `ProbeProgressEvent` /
 * `ProbeRunExecutionInput` / `ProbeAdapter` 结构化兼容，但两包之间没有 import 关系：
 * api 声明接口，apps/server-node 在组合根把本包的适配器赋值给 `AppDeps.probeAdapter`，
 * 由 tsc 在编译期校验两侧结构一致（见 docs/architecture/MONOREPO_BOUNDARIES.md §1）。
 */

export interface ProbeTargetItem {
  node: ProxyNode;
  dedupKey: string;
  dialerNode?: ProxyNode;
}

export interface ProbeProgressEvent {
  type: 'start' | 'liveness' | 'progress' | 'done' | 'error';
  stage?: 'liveness' | 'plugins' | 'saving';
  completed?: number;
  total?: number;
  aliveCount?: number;
  /** 两阶段探测：事件所属阶段（1=测活，2=插件深测），与 api 侧 ProbeProgressEvent 同步。 */
  phase?: 1 | 2;
  /** Pass 1 存活总数（进入 Pass 2 的节点数），Pass 2 帧携带。 */
  aliveTotal?: number;
  nodeName?: string;
  result?: NodeHealthDto;
  message?: string;
}

export interface ManagedProbeRunInput {
  nodes: ProbeTargetItem[];
  pluginIds: string[];
  concurrency: number;
  timeoutMs: number;
  speedTest?: boolean;
  speedTestDownloadMb?: number;
  ipCache: IpCachePort;
  signal?: AbortSignal;
  onProgress?: (event: ProbeProgressEvent) => void;
}

export interface ManagedProbeAdapter {
  getStatus(): { available: boolean; corePath: string | null };
  runProbe(input: ManagedProbeRunInput): Promise<NodeHealthDto[]>;
}
