import { z } from 'zod';
import { PlatformFilterSchema, TemplateIRv1Schema } from '../ir/schema';
import { DiagnosticSchema } from './diagnostics';
import { ProxyNodeSchema, ProxyProtocolSchema } from './proxy-node';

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

export const ProbeSourceRequestSchema = z.object({
  url: z.string().url(),
  customUserAgent: z.string().max(256).nullable().optional(),
  useUpstreamProxy: z.boolean().default(false),
  upstreamProxyOverride: z.string().max(512).nullable().optional(),
});
export type ProbeSourceRequest = z.infer<typeof ProbeSourceRequestSchema>;

export const ProbeSourceResponseSchema = z.object({
  name: z.string(),
  nameSource: SourceNameOriginSchema,
  updateIntervalHours: z.number().int().positive().nullable(),
  userinfo: SubscriptionUserinfoSchema,
  nodeCount: z.number().int().nonnegative(),
  format: RawFormatSchema,
  httpStatus: z.number().int(),
  warnings: z.array(z.string()).default([]),
});
export type ProbeSourceResponse = z.infer<typeof ProbeSourceResponseSchema>;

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

export const TemplateSummaryDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  isBuiltin: z.boolean(),
  presetKey: z.string().nullable(),
  schemaVersion: z.literal(1),
  revision: z.number().int().positive(),
  groupCount: z.number().int().nonnegative(),
  ruleSetCount: z.number().int().nonnegative(),
  referencingProfileCount: z.number().int().nonnegative(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});
export type TemplateSummaryDto = z.infer<typeof TemplateSummaryDtoSchema>;

export const TemplateDetailDtoSchema = TemplateSummaryDtoSchema.extend({
  ir: TemplateIRv1Schema,
});
export type TemplateDetailDto = z.infer<typeof TemplateDetailDtoSchema>;

export const CreateTemplateRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(1000).default(''),
  ir: TemplateIRv1Schema,
});
export type CreateTemplateRequest = z.infer<typeof CreateTemplateRequestSchema>;

export const UpdateTemplateRequestSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(1000).optional(),
  revision: z.number().int().positive(),
  ir: TemplateIRv1Schema,
});
export type UpdateTemplateRequest = z.infer<typeof UpdateTemplateRequestSchema>;

export const ValidateTemplateRequestSchema = z.object({
  ir: z.unknown(),
});
export type ValidateTemplateRequest = z.infer<typeof ValidateTemplateRequestSchema>;

export const ValidateTemplateResponseSchema = z.object({
  valid: z.boolean(),
  diagnostics: z.array(DiagnosticSchema),
});
export type ValidateTemplateResponse = z.infer<typeof ValidateTemplateResponseSchema>;

export const ImportTemplateRequestSchema = z.object({
  content: z.string().min(1),
  format: z.enum(['auto', 'json', 'yaml']).default('auto'),
  nameOverride: z.string().trim().min(1).max(120).optional(),
});
export type ImportTemplateRequest = z.infer<typeof ImportTemplateRequestSchema>;

export const TargetFormatSchema = z.enum([
  'mihomo',
  'mihomo-js',
  'singbox',
  'surge',
  'loon',
  'shadowrocket',
  'quanx',
  'base64',
]);
export type TargetFormat = z.infer<typeof TargetFormatSchema>;

export const ProfileTargetSchema = z.union([z.literal('auto'), TargetFormatSchema]);
export type ProfileTarget = z.infer<typeof ProfileTargetSchema>;

export const RuleMirrorSchema = z.enum([
  'off',
  'jsdelivr',
  'jsdelivr-testingcf',
  'jsdelivr-fastly',
  'ghproxy',
]);
export type RuleMirror = z.infer<typeof RuleMirrorSchema>;

export const QueryOverridesSchema = z.object({
  ipv6: z.boolean().optional(),
  threshold: z.number().int().min(0).optional(),
  groupEmoji: z.boolean().optional(),
  full: z.boolean().optional(),
  ruleMirror: RuleMirrorSchema.optional(),
  platform: PlatformFilterSchema.optional(),
});
export type QueryOverrides = z.infer<typeof QueryOverridesSchema>;

export const SimulateRouteRequestSchema = z.object({
  ir: TemplateIRv1Schema,
  input: z.string().trim().min(1).max(512),
  portId: z.string().default('main'),
  platform: PlatformFilterSchema.default('all'),
  processName: z.string().trim().max(256).optional(),
  srcIp: z.string().trim().max(64).optional(),
  dstPort: z.number().int().min(1).max(65535).optional(),
});
export type SimulateRouteRequest = z.infer<typeof SimulateRouteRequestSchema>;

export const SimulateRouteResponseSchema = z.object({
  matched: z.boolean(),
  portId: z.string(),
  platform: PlatformFilterSchema,
  matchSource: z.enum(['custom-rule', 'ruleset', 'port-direct-proxy', 'port-bypass', 'final']),
  ruleId: z.string().optional(),
  ruleSetId: z.string().optional(),
  ruleSetName: z.string().optional(),
  matchedLine: z.string(),
  targetKind: z.enum(['builtin', 'group']),
  targetId: z.string(),
  targetName: z.string(),
  notes: z.array(z.string()).default([]),
});
export type SimulateRouteResponse = z.infer<typeof SimulateRouteResponseSchema>;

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

export const NodeHealthDtoSchema = z.object({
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
});
export type NodeHealthDto = z.infer<typeof NodeHealthDtoSchema>;

export const ProbeCategorySchema = z.enum([
  'ai',
  'cf_geo',
  'ip_purity',
  'streaming',
  'regional',
  'scrape',
]);
export type ProbeCategory = z.infer<typeof ProbeCategorySchema>;

export const ProbePluginInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: ProbeCategorySchema,
  badge: z.string(),
  defaultEnabled: z.boolean(),
  onlyRegions: z.array(z.string()).optional(),
});
export type ProbePluginInfo = z.infer<typeof ProbePluginInfoSchema>;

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

export const ProfileSummaryDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  templateId: z.string(),
  templateName: z.string().optional(),
  sourceIds: z.array(z.string()),
  includeAllManualNodes: z.boolean(),
  manualNodeIds: z.array(z.string()),
  tokenPrefix: z.string(),
  defaultTarget: ProfileTargetSchema,
  queryOverrides: QueryOverridesSchema,
  enabled: z.boolean(),
  autoSyncOnFetch: z.boolean(),
  accessCount: z.number().int().nonnegative(),
  lastAccessAt: z.number().int().nullable(),
  lastAccessUa: z.string().nullable(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});
export type ProfileSummaryDto = z.infer<typeof ProfileSummaryDtoSchema>;

export const ProfileDetailDtoSchema = ProfileSummaryDtoSchema.extend({
  token: z.string(),
  urls: z.record(z.string()),
});
export type ProfileDetailDto = z.infer<typeof ProfileDetailDtoSchema>;

export const CreateProfileRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(1000).default(''),
  templateId: z.string().min(1),
  sourceIds: z.array(z.string()).default([]),
  includeAllManualNodes: z.boolean().default(true),
  manualNodeIds: z.array(z.string()).default([]),
  defaultTarget: ProfileTargetSchema.default('auto'),
  queryOverrides: QueryOverridesSchema.default({}),
  enabled: z.boolean().default(true),
  autoSyncOnFetch: z.boolean().default(false),
});
export type CreateProfileRequest = z.infer<typeof CreateProfileRequestSchema>;

export const UpdateProfileRequestSchema = CreateProfileRequestSchema.partial();
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;

export const TopologyNodeSchema = z.object({
  id: z.string(),
  kind: z.enum(['source', 'group', 'builtin', 'ruleset']),
  label: z.string(),
  groupType: z.enum(['select', 'url-test', 'fallback', 'load-balance']).optional(),
  hitCount: z.number().int().nonnegative().optional(),
  inCycle: z.boolean().optional(),
});
export type TopologyNode = z.infer<typeof TopologyNodeSchema>;

export const TopologyEdgeSchema = z.object({
  id: z.string(),
  source: z.string(),
  target: z.string(),
  kind: z.enum(['member', 'dialer', 'rule']),
  inCycle: z.boolean().optional(),
});
export type TopologyEdge = z.infer<typeof TopologyEdgeSchema>;

export const TopologyGraphSchema = z.object({
  nodes: z.array(TopologyNodeSchema),
  edges: z.array(TopologyEdgeSchema),
});
export type TopologyGraph = z.infer<typeof TopologyGraphSchema>;

export const CompileStatsSchema = z.object({
  inputNodeCount: z.number().int().nonnegative(),
  survivingNodeCount: z.number().int().nonnegative(),
  filteredOutCount: z.number().int().nonnegative(),
  dedupedCount: z.number().int().nonnegative(),
  emittedGroupCount: z.number().int().nonnegative(),
  foldedGroupCount: z.number().int().nonnegative(),
  prunedGroupCount: z.number().int().nonnegative(),
  chainedVirtualNodeCount: z.number().int().nonnegative(),
  ruleSetCount: z.number().int().nonnegative(),
  customRuleCount: z.number().int().nonnegative(),
});
export type CompileStats = z.infer<typeof CompileStatsSchema>;

export const ClientViewGroupMemberSchema = z.object({
  kind: z.enum(['builtin', 'group', 'node']),
  id: z.string(),
  label: z.string(),
  protocol: z.string().optional(),
  dialerTarget: z.string().optional(),
  isChainedClone: z.boolean().optional(),
});
export type ClientViewGroupMember = z.infer<typeof ClientViewGroupMemberSchema>;

export const ClientViewBoundRuleSchema = z.object({
  id: z.string(),
  kind: z.enum(['ruleset', 'custom', 'fallback']),
  label: z.string(),
  category: z.string().optional(),
});
export type ClientViewBoundRule = z.infer<typeof ClientViewBoundRuleSchema>;

export const ClientViewGroupSchema = z.object({
  id: z.string(),
  editorKind: z.enum(['group', 'relay-entry', 'relay-exit']),
  editorId: z.string(),
  displayName: z.string(),
  type: z.enum(['select', 'url-test', 'fallback', 'load-balance']),
  compiledType: z.string(),
  strategy: z.string().optional(),
  icon: z.string().optional(),
  hidden: z.boolean().default(false),
  defaultTarget: z.string().nullable(),
  members: z.array(ClientViewGroupMemberSchema),
  totalHitCount: z.number().int().nonnegative(),
  boundRules: z.array(ClientViewBoundRuleSchema),
  dialerTarget: z.string().optional(),
  relayChain: z
    .object({
      entryName: z.string(),
      landingCount: z.number().int().nonnegative(),
      relayTargetLabels: z.array(z.string()),
    })
    .optional(),
});
export type ClientViewGroup = z.infer<typeof ClientViewGroupSchema>;

export const ClientViewPrunedGroupSchema = z.object({
  id: z.string(),
  editorKind: z.enum(['group', 'relay-entry', 'relay-exit']),
  editorId: z.string(),
  name: z.string(),
  reason: z.string(),
});
export type ClientViewPrunedGroup = z.infer<typeof ClientViewPrunedGroupSchema>;

export const ClientViewSnapshotSchema = z.object({
  target: TargetFormatSchema,
  groups: z.array(ClientViewGroupSchema),
  prunedGroups: z.array(ClientViewPrunedGroupSchema),
  finalTargetName: z.string(),
  survivingNodeCount: z.number().int().nonnegative(),
  rejectedRuleCount: z.number().int().nonnegative().default(0),
});
export type ClientViewSnapshot = z.infer<typeof ClientViewSnapshotSchema>;

export const PreviewTemplateRequestSchema = z.object({
  ir: TemplateIRv1Schema.optional(),
  sourceIds: z.array(z.string()).default([]),
  includeAllManualNodes: z.boolean().default(true),
  manualNodeIds: z.array(z.string()).default([]),
  target: TargetFormatSchema.default('mihomo'),
  queryOverrides: QueryOverridesSchema.default({}),
});
export type PreviewTemplateRequest = z.infer<typeof PreviewTemplateRequestSchema>;

export const PreviewTemplateResponseSchema = z.object({
  target: TargetFormatSchema,
  content: z.string(),
  contentType: z.string(),
  diagnostics: z.array(DiagnosticSchema),
  topology: TopologyGraphSchema,
  stats: CompileStatsSchema,
  clientView: ClientViewSnapshotSchema.optional(),
});
export type PreviewTemplateResponse = z.infer<typeof PreviewTemplateResponseSchema>;

export const AuthStatusDtoSchema = z.object({
  initialized: z.boolean(),
  authenticated: z.boolean(),
  user: z.object({
    id: z.string(),
    username: z.string(),
  }).optional(),
});
export type AuthStatusDto = z.infer<typeof AuthStatusDtoSchema>;

export const SetupAdminRequestSchema = z.object({
  username: z.string().trim().min(2).max(64).default('admin'),
  password: z.string().min(10).max(256),
});
export type SetupAdminRequest = z.infer<typeof SetupAdminRequestSchema>;

export const LoginRequestSchema = z.object({
  username: z.string().trim().min(1),
  password: z.string().min(1),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const ChangePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(10).max(256),
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

export const RuntimeKindSchema = z.enum(['node', 'bun', 'cloudflare-workers']);
export type RuntimeKind = z.infer<typeof RuntimeKindSchema>;

export const SystemHealthDtoSchema = z.object({
  ok: z.boolean(),
  runtime: RuntimeKindSchema,
  version: z.string(),
});
export type SystemHealthDto = z.infer<typeof SystemHealthDtoSchema>;

export const SystemSettingsDtoSchema = z.object({
  defaultFetchUserAgent: z.string().default('mihomo'),
  upstreamProxyEnabled: z.boolean().default(false),
  upstreamProxyUrlRedacted: z.string().nullable().default(null),
  hasUpstreamProxy: z.boolean().default(false),
  brandingTitle: z.string().default('SubDeck'),
  ruleMirror: RuleMirrorSchema.default('jsdelivr-testingcf'),
  ruleMirrorProxyPrefix: z.string().nullable().default(null),
  updatedAt: z.number().int().default(0),
});
export type SystemSettingsDto = z.infer<typeof SystemSettingsDtoSchema>;

export const UpdateSystemSettingsRequestSchema = z.object({
  defaultFetchUserAgent: z.string().trim().min(1).max(256).optional(),
  upstreamProxyEnabled: z.boolean().optional(),
  upstreamProxyUrl: z.string().max(512).nullable().optional(),
  brandingTitle: z.string().trim().min(1).max(80).optional(),
  ruleMirror: RuleMirrorSchema.optional(),
  ruleMirrorProxyPrefix: z.string().trim().max(512).nullable().optional(),
});
export type UpdateSystemSettingsRequest = z.infer<typeof UpdateSystemSettingsRequestSchema>;

export const AuditLogDtoSchema = z.object({
  id: z.string(),
  category: z.string(),
  action: z.string(),
  targetId: z.string().nullable(),
  level: z.enum(['info', 'warn', 'error']),
  detail: z.record(z.unknown()),
  createdAt: z.number().int(),
});
export type AuditLogDto = z.infer<typeof AuditLogDtoSchema>;

export const BackupSourceRecordSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: SourceKindSchema,
  url: z.string().nullable().optional(),
  customUserAgent: z.string().nullable().optional(),
  useUpstreamProxy: z.boolean().default(false),
  upstreamProxyOverride: z.string().nullable().optional(),
  enabled: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
  prefixTag: z.string().nullable().optional(),
  syncIntervalMin: z.number().int().positive().default(360),
  lastSyncAt: z.number().int().nullable().optional(),
  lastSuccessAt: z.number().int().nullable().optional(),
  lastStatus: SourceStatusSchema.default('never'),
  lastError: z.string().nullable().optional(),
  lastHttpStatus: z.number().int().nullable().optional(),
  etag: z.string().nullable().optional(),
  userinfo: SubscriptionUserinfoSchema.optional(),
  nodeCount: z.number().int().nonnegative().default(0),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});
export type BackupSourceRecord = z.infer<typeof BackupSourceRecordSchema>;

export const BackupSnapshotRecordSchema = z.object({
  id: z.string().min(1),
  sourceId: z.string().min(1),
  isCurrent: z.boolean(),
  rawFormat: RawFormatSchema,
  nodes: z.array(ProxyNodeSchema),
  contentHash: z.string().min(1),
  nodeCount: z.number().int().nonnegative(),
  parseWarnings: z.array(z.string()).default([]),
  fetchedAt: z.number().int(),
});
export type BackupSnapshotRecord = z.infer<typeof BackupSnapshotRecordSchema>;

export const BackupManualNodeRecordSchema = z.object({
  id: z.string().min(1),
  sourceId: z.string().nullable().optional(),
  tags: z.array(z.string()).default([]),
  enabled: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
  config: ProxyNodeSchema,
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});
export type BackupManualNodeRecord = z.infer<typeof BackupManualNodeRecordSchema>;

export const BackupTemplateRecordSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  isBuiltin: z.boolean().default(false),
  presetKey: z.string().nullable().optional(),
  revision: z.number().int().positive().default(1),
  ir: TemplateIRv1Schema,
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});
export type BackupTemplateRecord = z.infer<typeof BackupTemplateRecordSchema>;

export const BackupProfileRecordSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  templateId: z.string().min(1),
  sourceIds: z.array(z.string()).default([]),
  includeAllManualNodes: z.boolean().default(true),
  manualNodeIds: z.array(z.string()).default([]),
  token: z.string().min(1),
  defaultTarget: ProfileTargetSchema.default('auto'),
  queryOverrides: QueryOverridesSchema.default({}),
  enabled: z.boolean().default(true),
  autoSyncOnFetch: z.boolean().default(false),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});
export type BackupProfileRecord = z.infer<typeof BackupProfileRecordSchema>;

export const BackupSettingRecordSchema = z.object({
  key: z.string().min(1),
  value: z.unknown(),
  secret: z.string().nullable().optional(),
  updatedAt: z.number().int(),
});
export type BackupSettingRecord = z.infer<typeof BackupSettingRecordSchema>;

export const SubDeckBackupPayloadV1Schema = z.object({
  formatVersion: z.literal(1),
  exportedAt: z.number().int(),
  sources: z.array(BackupSourceRecordSchema),
  snapshots: z.array(BackupSnapshotRecordSchema).optional(),
  manualNodes: z.array(BackupManualNodeRecordSchema),
  templates: z.array(BackupTemplateRecordSchema),
  profiles: z.array(BackupProfileRecordSchema),
  settings: z.array(BackupSettingRecordSchema).default([]),
});
export type SubDeckBackupPayloadV1 = z.infer<typeof SubDeckBackupPayloadV1Schema>;

export const SubDeckBackupEncryptedEnvelopeSchema = z.object({
  format: z.literal('subdeck-backup'),
  version: z.literal(1),
  encrypted: z.literal(true),
  kdf: z.object({
    alg: z.literal('PBKDF2-SHA256'),
    iterations: z.number().int().min(1).max(100_000),
    salt: z.string().min(1),
  }),
  cipher: z.object({
    alg: z.literal('AES-256-GCM'),
    iv: z.string().min(1),
  }),
  ciphertext: z.string().min(1),
});
export type SubDeckBackupEncryptedEnvelope = z.infer<typeof SubDeckBackupEncryptedEnvelopeSchema>;

export const SubDeckBackupPlainEnvelopeSchema = z.object({
  format: z.literal('subdeck-backup'),
  version: z.literal(1),
  encrypted: z.literal(false),
  payload: SubDeckBackupPayloadV1Schema,
});
export type SubDeckBackupPlainEnvelope = z.infer<typeof SubDeckBackupPlainEnvelopeSchema>;

export const SubDeckBackupEnvelopeSchema = z.discriminatedUnion('encrypted', [
  SubDeckBackupEncryptedEnvelopeSchema,
  SubDeckBackupPlainEnvelopeSchema,
]);
export type SubDeckBackupEnvelope = z.infer<typeof SubDeckBackupEnvelopeSchema>;

export const BackupExportRequestSchema = z.object({
  passphrase: z.string().min(1).max(512).optional(),
  includeSnapshots: z.boolean().default(false),
});
export type BackupExportRequest = z.infer<typeof BackupExportRequestSchema>;

export const BackupInspectRequestSchema = z.object({
  backup: z.unknown(),
  passphrase: z.string().optional(),
});
export type BackupInspectRequest = z.infer<typeof BackupInspectRequestSchema>;

export const BackupInspectResponseSchema = z.object({
  encrypted: z.boolean(),
  formatVersion: z.literal(1),
  exportedAt: z.number().int(),
  counts: z.object({
    sources: z.number().int().nonnegative(),
    snapshots: z.number().int().nonnegative(),
    manualNodes: z.number().int().nonnegative(),
    templates: z.number().int().nonnegative(),
    profiles: z.number().int().nonnegative(),
    settings: z.number().int().nonnegative(),
  }),
});
export type BackupInspectResponse = z.infer<typeof BackupInspectResponseSchema>;

export const BackupRestoreRequestSchema = z.object({
  backup: z.unknown(),
  passphrase: z.string().optional(),
  mode: z.literal('replace').default('replace'),
});
export type BackupRestoreRequest = z.infer<typeof BackupRestoreRequestSchema>;
