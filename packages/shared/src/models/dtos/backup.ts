import { z } from 'zod';
import { PlatformRoleSchema } from '../../catalog/platforms';
import { TemplateIRv1Schema } from '../../ir/schema';
import { ProxyNodeSchema } from '../proxy-node';
import { ProfileTargetSchema, QueryOverridesSchema } from './profiles';
import {
  RawFormatSchema,
  SourceKindSchema,
  SourceStatusSchema,
  SubscriptionUserinfoSchema,
} from './sources';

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
  poolId: z.string().nullable().optional(),
  sourceIds: z.array(z.string()).default([]),
  includeAllManualNodes: z.boolean().default(true),
  manualNodeIds: z.array(z.string()).default([]),
  token: z.string().min(1),
  defaultTarget: ProfileTargetSchema.default('auto'),
  defaultPlatform: PlatformRoleSchema.default('auto'),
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

export const BackupNodePoolRecordSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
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
export type BackupNodePoolRecord = z.infer<typeof BackupNodePoolRecordSchema>;

export const SubDeckBackupPayloadV1Schema = z.object({
  formatVersion: z.literal(1),
  exportedAt: z.number().int(),
  sources: z.array(BackupSourceRecordSchema),
  snapshots: z.array(BackupSnapshotRecordSchema).optional(),
  manualNodes: z.array(BackupManualNodeRecordSchema),
  nodePools: z.array(BackupNodePoolRecordSchema).optional(),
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
