import type { DbRuntime } from '@subdeck/db';
import type { NodeHealthDto, ProxyNode, RuntimeKind } from '@subdeck/shared/models';

export interface ProbeProgressEvent {
  type: 'start' | 'liveness' | 'progress' | 'done' | 'error';
  stage?: 'liveness' | 'plugins' | 'saving';
  completed?: number;
  total?: number;
  aliveCount?: number;
  nodeName?: string;
  result?: NodeHealthDto;
  message?: string;
}

export interface ProbeTargetItem {
  node: ProxyNode;
  dedupKey: string;
  dialerNode?: ProxyNode;
}

export interface ProbeRunExecutionInput {
  nodes: ProbeTargetItem[];
  pluginIds: string[];
  concurrency: number;
  timeoutMs: number;
  speedTest?: boolean;
  speedTestDownloadMb?: number;
  dbRuntime: DbRuntime;
  signal?: AbortSignal;
  onProgress?: (event: ProbeProgressEvent) => void;
}

export interface ProbeAdapter {
  getStatus(): { available: boolean; corePath: string | null };
  runProbe(input: ProbeRunExecutionInput): Promise<NodeHealthDto[]>;
}

export interface RulesetCacheEntry {
  body: string;
  totalRules: number;
  droppedByType: Record<string, number>;
  warnings: string[];
  expiresAt: number;
}

export interface RulesetCache {
  get(key: string): Promise<RulesetCacheEntry | null> | RulesetCacheEntry | null;
  set(key: string, entry: RulesetCacheEntry, ttlSec: number): Promise<void> | void;
}

export interface AppDeps {
  dbRuntime: DbRuntime;
  appSecret: string;
  probeIngestToken?: string;
  runtime: RuntimeKind;
  version?: string;
  fetchFn?: typeof fetch;
  createProxyFetch?: (proxyUrl: string) => typeof fetch;
  probeAdapter?: ProbeAdapter;
  rulesetCache?: RulesetCache;
  publicBaseUrl?: string;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export interface AuthenticatedUser {
  id: string;
  username: string;
  role: string;
  sessionVersion: number;
}

export interface AppHonoEnv {
  Variables: {
    user?: AuthenticatedUser;
  };
}
