import { z } from 'zod';
import { PlatformRoleSchema } from '../catalog/platforms';
import { TemplateIRv1Schema } from '../ir/schema';
import { ProfileTargetSchema, QueryOverridesSchema } from '../models/dtos/profiles';

export const REDACTED_SECRET_PLACEHOLDER = '***REDACTED***' as const;

// ---------------------------------------------------------------------------
// Layer 1: In-place global cleaning configuration (`system_settings['cleaning_config']`)
// ---------------------------------------------------------------------------

export const InPlaceRenameStyleSchema = z.enum([
  'standard',
  'ai_focused',
  'geek_full',
  'raw',
  'region_quality',
  'minimal',
]);
export type InPlaceRenameStyle = z.infer<typeof InPlaceRenameStyleSchema>;

export type CanonicalRenameStyle = 'standard' | 'ai_focused' | 'geek_full' | 'raw';

export function normalizeRenameStyle(style: InPlaceRenameStyle): CanonicalRenameStyle {
  if (style === 'minimal') return 'standard';
  if (style === 'region_quality') return 'ai_focused';
  return style;
}

export const InPlaceCleaningConfigSchema = z.object({
  stripInfoNodes: z.boolean().default(true),
  stripDeadNodes: z.boolean().default(true),
  dedupIp: z.boolean().default(true),
  maxRate: z.number().min(0).default(0),
  regions: z.array(z.string()).default([]),
  renameStyle: InPlaceRenameStyleSchema.default('ai_focused'),
  preserveManualName: z.boolean().default(true),
});
export type InPlaceCleaningConfig = z.infer<typeof InPlaceCleaningConfigSchema>;

export const DEFAULT_IN_PLACE_CLEANING_CONFIG: InPlaceCleaningConfig =
  InPlaceCleaningConfigSchema.parse({});

export const UpdateInPlaceCleaningConfigSchema = InPlaceCleaningConfigSchema.partial();
export type UpdateInPlaceCleaningConfig = z.infer<typeof UpdateInPlaceCleaningConfigSchema>;

export interface BuiltinCleaningPreset {
  readonly id: 'daily' | 'ai_pro' | 'geek';
  readonly label: string;
  readonly audience: string;
  readonly description: string;
  readonly config: InPlaceCleaningConfig;
}

export const BUILTIN_CLEANING_PRESETS: readonly BuiltinCleaningPreset[] = [
  {
    id: 'daily',
    label: '省心日常',
    audience: '普通用户',
    description: '自动去除信息节点、失活节点与重复落地 IP，限制 ≤1.5x 倍率并采用清爽标准命名。',
    config: InPlaceCleaningConfigSchema.parse({
      stripInfoNodes: true,
      stripDeadNodes: true,
      dedupIp: true,
      maxRate: 1.5,
      regions: [],
      renameStyle: 'standard',
      preserveManualName: true,
    }),
  },
  {
    id: 'ai_pro',
    label: 'AI 进阶',
    audience: '推荐默认',
    description: '保留高倍家宽节点以供 AI 分流使用，自动去重与死链过滤并高亮 AI 解锁与住宅徽章。',
    config: InPlaceCleaningConfigSchema.parse({
      stripInfoNodes: true,
      stripDeadNodes: true,
      dedupIp: true,
      maxRate: 0,
      regions: [],
      renameStyle: 'ai_focused',
      preserveManualName: true,
    }),
  },
  {
    id: 'geek',
    label: '极客排障',
    audience: '全量透明',
    description: '不做失活过滤与 IP 去重，保留全量节点与倍率，命名展示完整协议、欺诈分与探测徽章。',
    config: InPlaceCleaningConfigSchema.parse({
      stripInfoNodes: true,
      stripDeadNodes: false,
      dedupIp: false,
      maxRate: 0,
      regions: [],
      renameStyle: 'geek_full',
      preserveManualName: true,
    }),
  },
];

// ---------------------------------------------------------------------------
// Layer 2: Virtual Node Pools (`node_pools`)
// ---------------------------------------------------------------------------

export const NodePoolDtoSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  description: z.string().max(400).default(''),
  sourceIds: z.array(z.string()).default([]),
  includeAllManualNodes: z.boolean().default(true),
  manualNodeIds: z.array(z.string()).default([]),
  onlyQuality: z.boolean().default(false),
  regions: z.array(z.string()).default([]),
  excludeRegions: z.array(z.string()).default([]),
  chainRole: z.enum(['normal', 'relay', 'landing']).default('normal'),
  autoChainMatch: z.boolean().default(false),
  sortOrder: z.number().int().default(0),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});
export type NodePoolDto = z.infer<typeof NodePoolDtoSchema>;

export const CreateNodePoolRequestSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(400).default(''),
  sourceIds: z.array(z.string()).default([]),
  includeAllManualNodes: z.boolean().default(true),
  manualNodeIds: z.array(z.string()).default([]),
  onlyQuality: z.boolean().default(false),
  regions: z.array(z.string()).default([]),
  excludeRegions: z.array(z.string()).default([]),
  chainRole: z.enum(['normal', 'relay', 'landing']).optional(),
  autoChainMatch: z.boolean().optional(),
  sortOrder: z.number().int().default(0),
});
export type CreateNodePoolRequest = z.infer<typeof CreateNodePoolRequestSchema>;

export const UpdateNodePoolRequestSchema = CreateNodePoolRequestSchema.partial();
export type UpdateNodePoolRequest = z.infer<typeof UpdateNodePoolRequestSchema>;

export interface BuiltinPoolTemplate {
  readonly id: string;
  readonly name: string;
  readonly badge: string;
  readonly description: string;
  readonly recommendedFor: string;
  readonly spec: CreateNodePoolRequest;
}

export const BUILTIN_POOL_TEMPLATES: readonly BuiltinPoolTemplate[] = [
  {
    id: 'pool-all-main',
    name: '主力综合池',
    badge: '主力推荐',
    description: '汇聚全部已启用订阅源与自建节点，不做额外地区裁剪，适合桌面与路由器的默认主力池。',
    recommendedFor: '主力电脑 / 旁路由 / 家庭网关',
    spec: CreateNodePoolRequestSchema.parse({
      name: '主力综合池',
      description: '汇聚全部订阅源与手动节点，适合主力日常与多场景分流。',
      sourceIds: [],
      includeAllManualNodes: true,
      manualNodeIds: [],
      onlyQuality: false,
      regions: [],
      excludeRegions: [],
      sortOrder: 10,
    }),
  },
  {
    id: 'pool-mobile-lite',
    name: '轻装便携池',
    badge: '移动省电',
    description: '创建时按需勾选 1–2 个稳定主力订阅源，减少手机端健康检查开销与后台耗电。',
    recommendedFor: 'iOS / Android 手机与平板',
    spec: CreateNodePoolRequestSchema.parse({
      name: '轻装便携池',
      description: '精选 1-2 个稳定主力订阅源，轻量低耗电，适合移动设备。',
      sourceIds: [],
      includeAllManualNodes: true,
      manualNodeIds: [],
      onlyQuality: false,
      regions: [],
      excludeRegions: [],
      sortOrder: 20,
    }),
  },
  {
    id: 'pool-ai-isolated',
    name: 'AI 专用极简池',
    badge: 'AI 合规',
    description: '自动排除香港、澳门、中国大陆、俄罗斯、白俄罗斯、朝鲜、伊朗等 AI 受限地区节点。',
    recommendedFor: 'AI Agent / Cursor / 17890 独立端口',
    spec: CreateNodePoolRequestSchema.parse({
      name: 'AI 专用极简池',
      description: '排除 HK/MO/CN/RU/BY/KP/IR 等 AI 受限地区，专供 AI 与开发工具。',
      sourceIds: [],
      includeAllManualNodes: true,
      manualNodeIds: [],
      onlyQuality: false,
      regions: [],
      excludeRegions: ['HK', 'MO', 'CN', 'RU', 'BY', 'KP', 'IR'],
      sortOrder: 30,
    }),
  },
  {
    id: 'pool-quality-residential',
    name: '高净度家宽/商宽池',
    badge: '家宽纯净',
    description:
      '仅保留家宽、商宽、移动 ISP 或高净度低风控探测节点，适合高风控敏感业务与高质量解锁。',
    recommendedFor: '高质量 AI / 流媒体解锁 / 风控敏感业务',
    spec: CreateNodePoolRequestSchema.parse({
      name: '高净度家宽/商宽池',
      description: '仅纳入高净度家宽、商宽与高质量探测节点。',
      sourceIds: [],
      includeAllManualNodes: true,
      manualNodeIds: [],
      onlyQuality: true,
      regions: [],
      excludeRegions: [],
      sortOrder: 40,
    }),
  },
];

// ---------------------------------------------------------------------------
// Global MCP Server config & lightweight snapshots (`system_settings['mcp_config']`, `mcp_snapshots`)
// ---------------------------------------------------------------------------

export const StoredMcpConfigSchema = z.object({
  enabled: z.boolean().default(false),
  tokenHash: z.string().nullable().default(null),
  tokenPrefix: z.string().nullable().default(null),
  writeNodesAndPools: z.boolean().default(false),
  writeStrategies: z.boolean().default(false),
  writeOutputsAndSys: z.boolean().default(false),
  autoSnapshotOnWrite: z.boolean().default(true),
});
export type StoredMcpConfig = z.infer<typeof StoredMcpConfigSchema>;

export const DEFAULT_STORED_MCP_CONFIG: StoredMcpConfig = StoredMcpConfigSchema.parse({});

export const McpSettingsDtoSchema = z.object({
  enabled: z.boolean(),
  hasToken: z.boolean(),
  tokenPrefix: z.string().nullable(),
  writeNodesAndPools: z.boolean(),
  writeStrategies: z.boolean(),
  writeOutputsAndSys: z.boolean(),
  autoSnapshotOnWrite: z.boolean(),
  updatedAt: z.number().int().nullable(),
});
export type McpSettingsDto = z.infer<typeof McpSettingsDtoSchema>;

export const UpdateMcpSettingsRequestSchema = z.object({
  enabled: z.boolean().optional(),
  writeNodesAndPools: z.boolean().optional(),
  writeStrategies: z.boolean().optional(),
  writeOutputsAndSys: z.boolean().optional(),
  autoSnapshotOnWrite: z.boolean().optional(),
});
export type UpdateMcpSettingsRequest = z.infer<typeof UpdateMcpSettingsRequestSchema>;

export const McpSnapshotSummarySchema = z.object({
  id: z.string().min(1),
  toolName: z.string().min(1),
  summary: z.string(),
  createdAt: z.number().int(),
});
export type McpSnapshotSummary = z.infer<typeof McpSnapshotSummarySchema>;

/**
 * Lightweight configuration-only snapshot payload for `mcp_snapshots.payload_json`.
 * Strictly excludes `users`, `source_snapshots`, `node_health`, `ip_cache`, and all
 * credentials/tokens (`profiles.tokenHash`/`tokenEnc`, `mcp_config` tokens, encrypted URLs).
 */
export const McpSnapshotPayloadSchema = z.object({
  version: z.literal(1),
  cleaningConfig: InPlaceCleaningConfigSchema,
  nodePools: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string(),
      sourceIdsJson: z.string(),
      includeAllManualNodes: z.number().int(),
      manualNodeIdsJson: z.string(),
      onlyQuality: z.number().int(),
      regionsJson: z.string(),
      excludeRegionsJson: z.string(),
      sortOrder: z.number().int(),
      createdAt: z.number().int(),
      updatedAt: z.number().int(),
    }),
  ),
  templates: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string(),
      isBuiltin: z.number().int(),
      presetKey: z.string().nullable(),
      schemaVersion: z.number().int(),
      irJson: z.string(),
      overrideIrJson: z.string().nullable(),
      overrideBaseHash: z.string().nullable(),
      revision: z.number().int(),
      createdAt: z.number().int(),
      updatedAt: z.number().int(),
    }),
  ),
  profiles: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string(),
      templateId: z.string(),
      poolId: z.string().nullable(),
      sourceIdsJson: z.string(),
      includeAllManualNodes: z.number().int(),
      manualNodeIdsJson: z.string(),
      defaultTarget: z.string(),
      defaultPlatform: z.string(),
      queryOverridesJson: z.string(),
      enabled: z.number().int(),
      autoSyncOnFetch: z.number().int(),
    }),
  ),
  sources: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      enabled: z.number().int(),
      sortOrder: z.number().int(),
      prefixTag: z.string().nullable(),
      syncIntervalMin: z.number().int(),
      useUpstreamProxy: z.number().int(),
      customUserAgent: z.string().nullable(),
    }),
  ),
  systemSettings: z.array(
    z.object({
      key: z.string(),
      valueJson: z.string(),
      updatedAt: z.number().int(),
    }),
  ),
});
export type McpSnapshotPayload = z.infer<typeof McpSnapshotPayloadSchema>;

// ---------------------------------------------------------------------------
// Audit log categories (V2 compatible + V3 additions + virtual `config` group)
// ---------------------------------------------------------------------------

export const AuditLogCategorySchema = z.enum([
  'auth',
  'source',
  'template',
  'profile',
  'manual_node',
  'backup',
  'system',
  'mcp',
  'pull',
  'probe',
  'alert',
]);
export type AuditLogCategory = z.infer<typeof AuditLogCategorySchema>;

export const CONFIG_AUDIT_LOG_CATEGORIES = [
  'template',
  'profile',
  'manual_node',
  'backup',
  'system',
] as const;

export const AuditLogFilterCategorySchema = z.union([
  z.literal('all'),
  z.literal('config'),
  AuditLogCategorySchema,
]);
export type AuditLogFilterCategory = z.infer<typeof AuditLogFilterCategorySchema>;

// ---------------------------------------------------------------------------
// V3 Portable Export Envelopes (`subdeck.strategy.v3` & `subdeck.config.v3`)
// ---------------------------------------------------------------------------

export const StrategyExportV3Schema = z.object({
  schema: z.literal('subdeck.strategy.v3'),
  exportedAt: z.string(),
  strategy: z.object({
    name: z.string().trim().min(1).max(120),
    description: z.string().max(1000).default(''),
    ir: TemplateIRv1Schema,
  }),
});
export type StrategyExportV3 = z.infer<typeof StrategyExportV3Schema>;

export const GlobalConfigV3Schema = z.object({
  schema: z.literal('subdeck.config.v3'),
  exportedAt: z.string(),
  masked: z.boolean(),
  cleaningConfig: InPlaceCleaningConfigSchema,
  nodePools: z.array(NodePoolDtoSchema).default([]),
  sources: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        kind: z.string(),
        url: z.string().nullable(),
        customUserAgent: z.string().nullable().default(null),
        useUpstreamProxy: z.boolean().default(false),
        upstreamProxyOverride: z.string().nullable().default(null),
        enabled: z.boolean().default(true),
        sortOrder: z.number().int().default(0),
        prefixTag: z.string().nullable().default(null),
        syncIntervalMin: z.number().int().default(360),
      }),
    )
    .default([]),
  manualNodes: z
    .array(
      z.object({
        id: z.string(),
        sourceId: z.string().nullable().default(null),
        name: z.string(),
        protocol: z.string(),
        server: z.string(),
        port: z.number().int(),
        config: z.record(z.unknown()),
        tags: z.array(z.string()).default([]),
        enabled: z.boolean().default(true),
        sortOrder: z.number().int().default(0),
      }),
    )
    .default([]),
  templates: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        description: z.string().default(''),
        isBuiltin: z.boolean(),
        presetKey: z.string().nullable().default(null),
        ir: TemplateIRv1Schema,
        overrideIr: TemplateIRv1Schema.nullable().default(null),
      }),
    )
    .default([]),
  profiles: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        description: z.string().default(''),
        templateId: z.string(),
        poolId: z.string().nullable().default(null),
        sourceIds: z.array(z.string()).default([]),
        includeAllManualNodes: z.boolean().default(true),
        manualNodeIds: z.array(z.string()).default([]),
        token: z.string().nullable().default(null),
        defaultTarget: ProfileTargetSchema.default('auto'),
        defaultPlatform: PlatformRoleSchema.default('auto'),
        queryOverrides: QueryOverridesSchema.default({}),
        enabled: z.boolean().default(true),
        autoSyncOnFetch: z.boolean().default(false),
      }),
    )
    .default([]),
  mcpConfig: z
    .object({
      enabled: z.boolean(),
      token: z.string().nullable().default(null),
      writeNodesAndPools: z.boolean(),
      writeStrategies: z.boolean(),
      writeOutputsAndSys: z.boolean(),
      autoSnapshotOnWrite: z.boolean(),
    })
    .optional(),
  systemSettings: z.record(z.unknown()).default({}),
});
export type GlobalConfigV3 = z.infer<typeof GlobalConfigV3Schema>;
