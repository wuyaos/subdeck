import { z } from 'zod';
import { PlatformRoleSchema } from '../catalog/platforms';
import { TemplateIRv1Schema } from '../ir/schema';
import { ProfileTargetSchema, QueryOverridesSchema } from '../models/dtos/profiles';

export const REDACTED_SECRET_PLACEHOLDER = '***REDACTED***' as const;

// ---------------------------------------------------------------------------
// Layer 1: In-place global cleaning configuration (`system_settings['cleaning_config']`)
// ---------------------------------------------------------------------------

export const InPlaceRenameStyleSchema = z.enum(['region_quality', 'minimal', 'raw']);
export type InPlaceRenameStyle = z.infer<typeof InPlaceRenameStyleSchema>;

export const InPlaceCleaningConfigSchema = z.object({
  stripInfoNodes: z.boolean().default(true),
  stripDeadNodes: z.boolean().default(true),
  dedupIp: z.boolean().default(true),
  maxRate: z.number().min(0).default(0),
  regions: z.array(z.string()).default([]),
  renameStyle: InPlaceRenameStyleSchema.default('region_quality'),
  preserveManualName: z.boolean().default(true),
});
export type InPlaceCleaningConfig = z.infer<typeof InPlaceCleaningConfigSchema>;

export const DEFAULT_IN_PLACE_CLEANING_CONFIG: InPlaceCleaningConfig =
  InPlaceCleaningConfigSchema.parse({});

export const UpdateInPlaceCleaningConfigSchema = InPlaceCleaningConfigSchema.partial();
export type UpdateInPlaceCleaningConfig = z.infer<typeof UpdateInPlaceCleaningConfigSchema>;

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
  sortOrder: z.number().int().default(0),
});
export type CreateNodePoolRequest = z.infer<typeof CreateNodePoolRequestSchema>;

export const UpdateNodePoolRequestSchema = CreateNodePoolRequestSchema.partial();
export type UpdateNodePoolRequest = z.infer<typeof UpdateNodePoolRequestSchema>;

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
