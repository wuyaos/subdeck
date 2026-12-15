import { z } from 'zod';

import { ProxyNodeSchema, ProxyProtocolSchema } from '../proxy-node';

export const SourceKindSchema = z.enum(['subscription', 'manual_collection']);
export type SourceKind = z.infer<typeof SourceKindSchema>;

export const SourceStatusSchema = z.enum(['never', 'ok', 'fallback', 'error']);
export type SourceStatus = z.infer<typeof SourceStatusSchema>;

export const RawFormatSchema = z.enum(['clash-yaml', 'base64-uri', 'uri-list', 'singbox-json']);
export type RawFormat = z.infer<typeof RawFormatSchema>;

export const SubscriptionUserinfoSchema = z.object({
  upload: z.number().int().nonnegative().nullable(),
  download: z.number().int().nonnegative().nullable(),
  total: z.number().int().nonnegative().nullable(),
  expire: z.number().int().nonnegative().nullable(),
});
export type SubscriptionUserinfo = z.infer<typeof SubscriptionUserinfoSchema>;

export const SnapshotMetaDtoSchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  isCurrent: z.boolean(),
  rawFormat: RawFormatSchema,
  contentHash: z.string(),
  nodeCount: z.number().int().nonnegative(),
  parseWarnings: z.array(z.string()),
  fetchedAt: z.number().int(),
});
export type SnapshotMetaDto = z.infer<typeof SnapshotMetaDtoSchema>;

export const SourceSummaryDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: SourceKindSchema,
  hasUrl: z.boolean(),
  customUserAgent: z.string().nullable(),
  useUpstreamProxy: z.boolean(),
  hasUpstreamProxyOverride: z.boolean(),
  enabled: z.boolean(),
  sortOrder: z.number().int(),
  prefixTag: z.string().nullable(),
  syncIntervalMin: z.number().int().positive(),
  lastSyncAt: z.number().int().nullable(),
  lastSuccessAt: z.number().int().nullable(),
  lastStatus: SourceStatusSchema,
  lastError: z.string().nullable(),
  lastHttpStatus: z.number().int().nullable(),
  userinfo: SubscriptionUserinfoSchema,
  nodeCount: z.number().int().nonnegative(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});
export type SourceSummaryDto = z.infer<typeof SourceSummaryDtoSchema>;

export const SourceDetailDtoSchema = SourceSummaryDtoSchema.extend({
  url: z.string().nullable(),
  upstreamProxyOverride: z.string().nullable(),
  snapshots: z.array(SnapshotMetaDtoSchema).default([]),
});
export type SourceDetailDto = z.infer<typeof SourceDetailDtoSchema>;

export const CreateSourceRequestSchema = z.object({
  name: z.string().trim().max(120).optional().default(''),
  kind: SourceKindSchema.default('subscription'),
  url: z.string().url().optional(),
  customUserAgent: z.string().max(256).nullable().optional(),
  useUpstreamProxy: z.boolean().default(false),
  upstreamProxyOverride: z.string().max(512).nullable().optional(),
  enabled: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
  prefixTag: z.string().max(64).nullable().optional(),
  syncIntervalMin: z.number().int().min(5).max(43200).default(360),
});
export type CreateSourceRequest = z.infer<typeof CreateSourceRequestSchema>;

export const UpdateSourceRequestSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  kind: SourceKindSchema.optional(),
  url: z.string().url().optional(),
  customUserAgent: z.string().max(256).nullable().optional(),
  useUpstreamProxy: z.boolean().optional(),
  upstreamProxyOverride: z.string().max(512).nullable().optional(),
  enabled: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
  prefixTag: z.string().max(64).nullable().optional(),
  syncIntervalMin: z.number().int().min(5).max(43200).optional(),
});
export type UpdateSourceRequest = z.infer<typeof UpdateSourceRequestSchema>;

export const SourceNameOriginSchema = z.enum([
  'profile-title',
  'content-disposition',
  'url-fragment',
  'url-param',
  'hostname',
]);
export type SourceNameOrigin = z.infer<typeof SourceNameOriginSchema>;

export const SourceSyncResultSchema = z.object({
  sourceId: z.string(),
  status: SourceStatusSchema,
  changed: z.boolean(),
  nodeCount: z.number().int().nonnegative(),
  httpStatus: z.number().int().nullable(),
  error: z.string().nullable(),
  warnings: z.array(z.string()).default([]),
  resolvedName: z.string().nullable().optional(),
  syncedAt: z.number().int(),
});
export type SourceSyncResult = z.infer<typeof SourceSyncResultSchema>;

export const RedactedProxyNodeSchema = ProxyNodeSchema.omit({
  uuid: true,
  password: true,
  username: true,
  wg: true,
}).extend({
  hasCredentials: z.boolean(),
});
export type RedactedProxyNode = z.infer<typeof RedactedProxyNodeSchema>;

export const ManualNodeDtoSchema = z.object({
  id: z.string(),
  sourceId: z.string().nullable(),
  name: z.string(),
  protocol: ProxyProtocolSchema,
  server: z.string(),
  port: z.number().int(),
  tags: z.array(z.string()),
  enabled: z.boolean(),
  sortOrder: z.number().int(),
  config: ProxyNodeSchema.optional(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});
export type ManualNodeDto = z.infer<typeof ManualNodeDtoSchema>;

export const CreateManualNodeRequestSchema = z.object({
  sourceId: z.string().nullable().optional(),
  tags: z.array(z.string()).default([]),
  enabled: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
  config: ProxyNodeSchema,
});
export type CreateManualNodeRequest = z.infer<typeof CreateManualNodeRequestSchema>;

export const ImportManualNodesRequestSchema = z.object({
  input: z.string().min(1),
  sourceId: z.string().nullable().optional(),
  tags: z.array(z.string()).default([]),
  enabled: z.boolean().default(true),
});
export type ImportManualNodesRequest = z.infer<typeof ImportManualNodesRequestSchema>;

export const UpdateManualNodeRequestSchema = z.object({
  sourceId: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
  enabled: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
  config: ProxyNodeSchema.optional(),
});
export type UpdateManualNodeRequest = z.infer<typeof UpdateManualNodeRequestSchema>;
