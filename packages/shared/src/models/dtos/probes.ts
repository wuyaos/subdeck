import { z } from 'zod';
import { ProxyProtocolSchema } from '../../models/proxy-node';
import { NodeHealthDtoSchema } from '../../schemas/probe.schema';
import { RawFormatSchema, SourceNameOriginSchema, SubscriptionUserinfoSchema } from './sources';

export const ProbeSourceRequestSchema = z.object({
  url: z.string().url(),
  customUserAgent: z.string().max(256).nullable().optional(),
  useUpstreamProxy: z.boolean().default(false),
  upstreamProxyOverride: z.string().max(512).nullable().optional(),
});
export type ProbeSourceRequest = z.infer<typeof ProbeSourceRequestSchema>;

export const ProbeExistingSourceRequestSchema = z.object({
  url: z.string().url().optional(),
  customUserAgent: z.string().max(256).nullable().optional(),
  useUpstreamProxy: z.boolean().optional(),
  upstreamProxyOverride: z.string().max(512).nullable().optional(),
});
export type ProbeExistingSourceRequest = z.infer<typeof ProbeExistingSourceRequestSchema>;

export const ProbeSourceResponseSchema = z.object({
  name: z.string(),
  nameSource: SourceNameOriginSchema,
  updateIntervalHours: z.number().int().positive().nullable(),
  userinfo: SubscriptionUserinfoSchema,
  nodeCount: z.number().int().nonnegative(),
  format: RawFormatSchema,
  httpStatus: z.number().int(),
  effectiveUserAgent: z.string().optional(),
  protocolCounts: z.record(z.number().int().nonnegative()).optional(),
  warnings: z.array(z.string()).default([]),
});
export type ProbeSourceResponse = z.infer<typeof ProbeSourceResponseSchema>;

export * from '../../schemas/probe.schema';

export const ProbeIngestRequestSchema = z.object({
  items: z.array(NodeHealthDtoSchema).min(1).max(2000),
});
export type ProbeIngestRequest = z.infer<typeof ProbeIngestRequestSchema>;

export const SourceHealthScorecardSchema = z.object({
  sourceId: z.string(),
  sourceName: z.string(),
  totalNodes: z.number().int().nonnegative(),
  checkedNodes: z.number().int().nonnegative(),
  aliveNodes: z.number().int().nonnegative(),
  aiUnlockedNodes: z.number().int().nonnegative(),
  streamingUnlockedNodes: z.number().int().nonnegative(),
  residentialNodes: z.number().int().nonnegative(),
  avgLatencyMs: z.number().int().nullable(),
  lastCheckedAt: z.number().int().nullable(),
});
export type SourceHealthScorecard = z.infer<typeof SourceHealthScorecardSchema>;

export const NodeHealthListResponseSchema = z.object({
  available: z.boolean(),
  corePath: z.string().nullable(),
  scorecards: z.array(SourceHealthScorecardSchema),
  nodes: z.array(
    z.object({
      id: z.string(),
      dedupKey: z.string(),
      name: z.string(),
      protocol: ProxyProtocolSchema,
      server: z.string(),
      port: z.number().int(),
      sourceId: z.string(),
      sourceName: z.string(),
      isManual: z.boolean(),
      region: z.string().nullable(),
      health: NodeHealthDtoSchema.nullable(),
    }),
  ),
});
export type NodeHealthListResponse = z.infer<typeof NodeHealthListResponseSchema>;
