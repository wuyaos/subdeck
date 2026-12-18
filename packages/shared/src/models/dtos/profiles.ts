import { z } from 'zod';

import { PlatformRoleSchema } from '../../catalog/platforms';
import { PlatformFilterSchema, TemplateIRv1Schema } from '../../ir/schema';

export const TargetFormatSchema = z.enum([
  'mihomo',
  'mihomo-js',
  'singbox',
  'surge',
  'loon',
  'shadowrocket',
  'shadowrocket-conf',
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

export const MultiPortPackIdSchema = z.enum(['none', 'ai-scraper-dual', 'ai-isolated-single']);
export type MultiPortPackId = z.infer<typeof MultiPortPackIdSchema>;

export interface BuiltinMultiPortPackMeta {
  readonly id: MultiPortPackId;
  readonly name: string;
  readonly description: string;
  readonly ports: readonly number[];
}

export const BUILTIN_MULTIPORT_PACKS: readonly BuiltinMultiPortPackMeta[] = [
  {
    id: 'none',
    name: '单端口模式（默认）',
    description: '仅使用主端口（7890），不注入额外监听端口与端口专属策略组。',
    ports: [7890],
  },
  {
    id: 'ai-scraper-dual',
    name: 'AI/开发 + 纯代理双扩展端口（17890 + 27890）',
    description:
      '在主端口基础上正交附加 17890（AI/刮削/开发独立子规则）与 27890（纯代理直通）双扩展端口，端口组置于策略面板底部。',
    ports: [7890, 17890, 27890],
  },
  {
    id: 'ai-isolated-single',
    name: 'AI 独立单扩展端口（17890）',
    description:
      '在主端口基础上正交附加 17890 纯净 AI 独立直通端口（绕过局域网与国内直连），适合 AI Agent / Cursor 等工具使用。',
    ports: [7890, 17890],
  },
];

export const QueryOverridesSchema = z.object({
  ipv6: z.boolean().optional(),
  threshold: z.number().int().min(0).optional(),
  groupEmoji: z.boolean().optional(),
  full: z.boolean().optional(),
  ruleMirror: RuleMirrorSchema.optional(),
  platform: PlatformFilterSchema.optional(),
  dnsMode: z.enum(['fake-ip', 'redir-host']).optional(),
  blockQuic: z.boolean().optional(),
  multiPortEnabled: z.boolean().optional(),
  multiPortPack: MultiPortPackIdSchema.optional(),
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
  matchSource: z.enum([
    'custom-rule',
    'ruleset',
    'ruleset-exclude',
    'port-direct-proxy',
    'port-bypass',
    'final',
  ]),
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

// 探测相关 Schema 已收敛到 src/schemas/probe.schema.ts（单一事实源），此处保持同名导出向后兼容。

export const ProfileSummaryDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  templateId: z.string(),
  templateName: z.string().optional(),
  poolId: z.string().nullable().optional(),
  poolName: z.string().optional(),
  sourceIds: z.array(z.string()),
  includeAllManualNodes: z.boolean(),
  manualNodeIds: z.array(z.string()),
  tokenPrefix: z.string(),
  defaultTarget: ProfileTargetSchema,
  defaultPlatform: PlatformRoleSchema,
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
  poolId: z.string().nullable().optional(),
  sourceIds: z.array(z.string()).default([]),
  includeAllManualNodes: z.boolean().default(true),
  manualNodeIds: z.array(z.string()).default([]),
  defaultTarget: ProfileTargetSchema.default('auto'),
  defaultPlatform: PlatformRoleSchema.optional(),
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

export const ClientViewPortRuleSchema = z.object({
  id: z.string(),
  kind: z.enum(['bypass', 'ruleset', 'custom', 'fallback']),
  label: z.string(),
  detail: z.string().optional(),
  targetName: z.string(),
  targetGroupId: z.string().nullable().optional(),
});
export type ClientViewPortRule = z.infer<typeof ClientViewPortRuleSchema>;

export const ClientViewPortSchema = z.object({
  id: z.string(),
  port: z.number().int().min(1).max(65535),
  name: z.string(),
  protocol: z.string(),
  routingMode: z.enum(['main-rules', 'sub-rules', 'direct-proxy']),
  bypassLanAndCn: z.boolean().default(false),
  defaultTargetName: z.string(),
  defaultTargetGroupId: z.string().nullable().optional(),
  rules: z.array(ClientViewPortRuleSchema),
});
export type ClientViewPort = z.infer<typeof ClientViewPortSchema>;

export const ClientViewSnapshotSchema = z.object({
  target: TargetFormatSchema,
  groups: z.array(ClientViewGroupSchema),
  prunedGroups: z.array(ClientViewPrunedGroupSchema),
  finalTargetName: z.string(),
  survivingNodeCount: z.number().int().nonnegative(),
  rejectedRuleCount: z.number().int().nonnegative().default(0),
  ports: z.array(ClientViewPortSchema).default([]),
});
export type ClientViewSnapshot = z.infer<typeof ClientViewSnapshotSchema>;
