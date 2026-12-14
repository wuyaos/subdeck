import type { DbRuntime, SubDeckStore } from '@subdeck/db';
import type { IspType, NodeHealthDto, ProxyNode, RuntimeKind } from '@subdeck/shared/models';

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

/** ip_cache row as seen by the probe engine; storage is owned by the host (Drizzle port below). */
export interface IpCacheRecord {
  country: string | null;
  ispType: IspType | null;
  isNative: boolean | null;
  fraudScore: number | null;
  provider: string | null;
  /** epoch ms; expiry evaluation happens in the probe engine, not in the port */
  expiresAt: number;
}

/** Storage port for IP purity lookups; implemented by `createDbIpCachePort` (Drizzle) in this package. */
export interface IpCachePort {
  get(ip: string): Promise<IpCacheRecord | null>;
  put(ip: string, record: IpCacheRecord): Promise<void>;
}

export interface ProbeRunExecutionInput {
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
  /**
   * Repository facade derived by `createApp` from `dbRuntime`. Optional so hosts can
   * pass plain `AppDeps`; services fall back to a stateless derivation via `resolveStore`.
   */
  readonly store?: SubDeckStore;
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
