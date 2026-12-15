import { z } from 'zod';

/** 告警种类：与 `@subdeck/api` 的 `services/alerts` 三类检测一一对应。 */
export const AlertKindSchema = z.enum([
  'subscription_expiring',
  'traffic_threshold',
  'golden_nodes_degraded',
  'test',
]);
export type AlertKind = z.infer<typeof AlertKindSchema>;

export const AlertEventSchema = z.object({
  kind: AlertKindSchema,
  /** 去重键：同一资源同一类告警 24 小时内只推送一次，例如 `subscription_expiring:<sourceId>`。 */
  key: z.string(),
  title: z.string(),
  message: z.string(),
  /** 触发时间（epoch ms）。 */
  firedAt: z.number().int(),
});
export type AlertEvent = z.infer<typeof AlertEventSchema>;

/**
 * 告警通道配置。复用 `probe_config.alertWebhookUrl` 作为唯一 Webhook 地址，
 * 这里只承载阈值开关与冷却时长，由告警评估服务读取。
 */
export const AlertConfigSchema = z.object({
  webhookUrl: z.string().url().optional(),
  alertOnExpiryDays: z.number().int().min(0).max(365).default(3),
  alertOnTrafficPercent: z.number().int().min(1).max(100).default(90),
  alertOnDegradation: z.boolean().default(true),
  /** 主力策略组存活黄金节点数跌破该值即视为降级。 */
  minSurvivingNodes: z.number().int().min(0).max(50).default(2),
  cooldownMs: z
    .number()
    .int()
    .min(0)
    .default(24 * 60 * 60 * 1000),
});
export type AlertConfig = z.infer<typeof AlertConfigSchema>;

/** `system_settings.alert_cooldown_state`：`{ [alertKey]: lastSentEpochMs }`。 */
export const AlertCooldownStateSchema = z.record(z.string(), z.number().int().nonnegative());
export type AlertCooldownState = z.infer<typeof AlertCooldownStateSchema>;

export const TestWebhookResponseSchema = z.object({
  ok: z.boolean(),
  provider: z.enum(['telegram', 'bark', 'generic', 'none']),
  status: z.number().int().optional(),
  error: z.string().optional(),
});
export type TestWebhookResponse = z.infer<typeof TestWebhookResponseSchema>;
