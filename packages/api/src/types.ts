import type { DbRuntime, SubDeckStore } from '@subdeck/db';
import type { ProbeConfig } from '@subdeck/shared';
import type { IspType, NodeHealthDto, ProxyNode, RuntimeKind } from '@subdeck/shared/models';

export type { ProbeConfig };

export interface ProbeProgressEvent {
  type: 'start' | 'liveness' | 'progress' | 'done' | 'error';
  stage?: 'liveness' | 'plugins' | 'saving';
  /** 两阶段探测：1 = 零端口测活，2 = 存活节点绑端口深测（与 shared ProbeStreamEventSchema 同步）。 */
  phase?: 1 | 2;
  completed?: number;
  total?: number;
  aliveCount?: number;
  /** Pass 1 结束后确定的存活节点总数（Pass 2 帧携带）。 */
  aliveTotal?: number;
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

/** 告警事件与 Webhook 测试响应：单一事实源在 `@subdeck/shared` 的 `alert.schema.ts`。 */
export type { AlertEvent, TestWebhookResponse } from '@subdeck/shared';

/**
 * Host-provided scheduler bridge for the persisted probe config. Implemented by
 * `apps/server-node` (`createProbeScheduler`); `server-cf` omits it.
 */
export interface ProbeSchedulerPort {
  /** 热应用新配置（停掉旧 Cron、按需新建）；返回下次执行时间（epoch ms，未启用为 null）。 */
  apply(config: ProbeConfig): { nextRunAt: number | null };
  nextRunAt(): number | null;
  isActive(): boolean;
}

export interface AppDeps {
  dbRuntime: DbRuntime;
  appSecret: string;
  probeIngestToken?: string;
  runtime: RuntimeKind;
  version?: string;
  fetchFn?: typeof fetch;
  /**
   * 出站 SSRF 开关：`true` 时允许订阅拉取 / 告警 Webhook 请求内网地址（自托管场景）。
   * 云元数据与链路本地地址（169.254.0.0/16、fe80::/10）无论开关状态始终拦截。
   */
  allowPrivateUpstream?: boolean;
  /**
   * 仅本地环回测试模式（server-node `TEST_NO_AUTH=true`）使用：跳过控制台登录鉴权。
   * 生产环境与 Cloudflare Workers 绝不开启。
   */
  testNoAuth?: boolean;
  createProxyFetch?: (proxyUrl: string) => typeof fetch;
  probeAdapter?: ProbeAdapter;
  rulesetCache?: RulesetCache;
  publicBaseUrl?: string;
  waitUntil?: (promise: Promise<unknown>) => void;
  /** 定时任务桥接（server-node 实现）；不传时 GET /api/settings/probe 用 paused Cron 预览 nextRunAt。 */
  probeScheduler?: ProbeSchedulerPort;
  /** ProbeConfig 落库后的即时回调（server-node scheduler 借此热更新）；不传则只依赖 probeScheduler。 */
  onProbeConfigChanged?: (config: ProbeConfig) => void;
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
