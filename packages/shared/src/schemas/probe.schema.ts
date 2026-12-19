import { z } from 'zod';
import {
  DEFAULT_PROBE_PLUGIN_IDS,
  type ProbeDimensionId,
  ProbeDimensionIdSchema,
  ProbePluginIdSchema,
} from '../catalog/probe-plugins';

export type { ProbeDimensionId, ProbePluginId } from '../catalog/probe-plugins';
export {
  ProbeDimensionIdSchema,
  ProbePluginIdSchema,
} from '../catalog/probe-plugins';

/** 既有命名：取值与 `PROBE_DIMENSIONS` 完全一致。 */
export const ProbeCategorySchema = ProbeDimensionIdSchema;
export type ProbeCategory = ProbeDimensionId;

export const ProbePluginInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: ProbeCategorySchema,
  badge: z.string(),
  defaultEnabled: z.boolean(),
  onlyRegions: z.array(z.string()).optional(),
});
export type ProbePluginInfo = z.infer<typeof ProbePluginInfoSchema>;

export const ProbeCheckResultSchema = z.object({
  ok: z.boolean(),
  badge: z.string(),
  detail: z.string().optional(),
  region: z.string().optional(),
});
export type ProbeCheckResult = z.infer<typeof ProbeCheckResultSchema>;

export const CfStatusSchema = z.enum(['ok_same', 'ok_drift', 'blocked', 'non_cf']);
export type CfStatus = z.infer<typeof CfStatusSchema>;

export const IspTypeSchema = z.enum(['residential', 'hosting', 'business', 'mobile']);
export type IspType = z.infer<typeof IspTypeSchema>;

export const NodeHealthSchema = z.object({
  dedupKey: z.string(),
  alive: z.boolean(),
  latencyMs: z.number().int().nullable(),
  uptimeScore: z.number().int().min(0).max(100),
  exitIp: z.string().nullable(),
  exitRegion: z.string().nullable(),
  cfStatus: CfStatusSchema.nullable(),
  cfRegion: z.string().nullable(),
  cnRedirect: z.boolean(),
  ispType: IspTypeSchema.nullable(),
  isNativeIp: z.boolean().nullable(),
  fraudScore: z.number().int().min(0).max(100).nullable(),
  speedKbps: z.number().int().nullable(),
  checks: z.record(ProbeCheckResultSchema).default({}),
  checkedAt: z.number().int(),
  consecutiveFailures: z.number().int().min(0).optional(),
  circuitOpenSince: z.number().int().nullable().optional(),
  ewmaLatencyMs: z.number().int().nullable().optional(),
  lastLatencyAt: z.number().int().nullable().optional(),
});
export type NodeHealth = z.infer<typeof NodeHealthSchema>;

/** 既有命名（v2 全仓在用），与 `NodeHealthSchema` 为同一 Schema。 */
export const NodeHealthDtoSchema = NodeHealthSchema;
export type NodeHealthDto = NodeHealth;

export const ProbeRunRequestSchema = z.object({
  sourceIds: z.array(z.string()).optional(),
  nodeIds: z.array(z.string()).optional(),
  pluginIds: z.array(z.string()).optional(),
  includeManualNodes: z.boolean().default(true),
  concurrency: z.number().int().min(1).max(48).default(24),
  timeoutMs: z.number().int().min(1000).max(30000).default(8000),
  speedTest: z.boolean().default(false),
  speedTestDownloadMb: z.number().min(1).max(50).default(5),
});
export type ProbeRunRequest = z.infer<typeof ProbeRunRequestSchema>;

/**
 * `POST /api/probes/run` 的 SSE 帧。
 * 服务端通过 SSE `event:` 字段携带帧类型，`data:` 内的 `type` 可省略；
 * `done` 帧携带 `alive` / `skippedDirtyWrite`，显式中止时额外带 `aborted: true`；`error` 帧携带 `message`。
 * 两阶段探测：`phase: 1` 为零端口测活，`phase: 2` 为存活节点绑端口深测。
 */
export const ProbeStreamEventSchema = z.object({
  type: z.enum(['start', 'liveness', 'progress', 'done', 'error']).optional(),
  stage: z.enum(['liveness', 'plugins', 'saving']).optional(),
  phase: z.union([z.literal(1), z.literal(2)]).optional(),
  completed: z.number().int().nonnegative().optional(),
  total: z.number().int().nonnegative().optional(),
  aliveCount: z.number().int().nonnegative().optional(),
  /** Pass 1 结束后确定的存活节点总数（Pass 2 帧携带）。 */
  aliveTotal: z.number().int().nonnegative().optional(),
  alive: z.number().int().nonnegative().optional(),
  /** `done` 帧实际写入数据库的节点结果条数（脏写保护跳过时为 0）。 */
  written: z.number().int().nonnegative().optional(),
  skippedDirtyWrite: z.boolean().optional(),
  /** 仅 `done` 帧：本次运行由 `POST /api/probes/abort` 显式中止，结果为已产出的部分数据。 */
  aborted: z.boolean().optional(),
  nodeName: z.string().optional(),
  result: NodeHealthSchema.optional(),
  message: z.string().optional(),
});
export type ProbeStreamEvent = z.infer<typeof ProbeStreamEventSchema>;

/**
 * 定时体检与告警配置（`system_settings.probe_config`）。
 * 由 `settings.repo.ts` 与 `GET / PUT /api/settings/probe` 持久化并热更新定时调度器。
 */
export const ProbeConfigSchema = z.object({
  enabled: z.boolean().default(true),
  /** 5 字段 Cron 表达式（croner 语法）。语法校验在服务层用 croner 完成，这里只约束形状。 */
  cron: z.string().trim().min(9).default('0 */6 * * *'),
  concurrency: z.number().int().min(1).max(48).default(24),
  timeoutMs: z.number().int().min(1000).max(30000).default(8000),
  enabledPlugins: z.array(ProbePluginIdSchema).default([...DEFAULT_PROBE_PLUGIN_IDS]),
  circuitBreakerThreshold: z.number().int().min(1).max(10).default(2),
  latencyDecayWindowMs: z.number().int().min(60_000).max(86_400_000).default(3_600_000),
  /** 只允许测活而不跑插件的维度子集；为空表示全部维度。 */
  dimensions: z.array(ProbeDimensionIdSchema).optional(),
  alertWebhookUrl: z.string().url().optional(),
  alertOnExpiryDays: z.number().int().min(0).max(365).default(3),
  alertOnTrafficPercent: z.number().int().min(1).max(100).default(90),
  alertOnDegradation: z.boolean().default(true),
  /** 主力节点池中存活黄金节点数跌破该值即视为降级。 */
  minSurvivingNodes: z.number().int().min(0).max(50).default(2),
  /** 同类告警冷却时长（默认 24 小时），状态存 `system_settings.alert_cooldown_state`。 */
  cooldownMs: z
    .number()
    .int()
    .min(0)
    .default(24 * 60 * 60 * 1000),
});
export type ProbeConfig = z.infer<typeof ProbeConfigSchema>;
