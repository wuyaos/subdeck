import { z } from 'zod';
import { TemplateIRv1Schema } from '../../ir/schema';
import { DiagnosticSchema } from '../diagnostics';
import {
  ClientViewSnapshotSchema,
  CompileStatsSchema,
  QueryOverridesSchema,
  TargetFormatSchema,
  TopologyGraphSchema,
} from './profiles';

export const TemplateSummaryDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  isBuiltin: z.boolean(),
  isModified: z.boolean().optional(),
  upstreamChanged: z.boolean().optional(),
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
  /** Official built-in baseline IR, included when `isBuiltin && isModified` for diff views. */
  officialIr: TemplateIRv1Schema.optional(),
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

export const PreviewTemplateRequestSchema = z.object({
  ir: TemplateIRv1Schema.optional(),
  poolId: z.string().nullable().optional(),
  /** Explicitly use global `cleaning_config` over all enabled sources even without a named `poolId`. */
  useGlobalCleaning: z.boolean().optional(),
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
  previewNodes: z
    .array(z.object({ key: z.string(), name: z.string(), source: z.string() }))
    .optional(),
  cleaningSource: z.enum(['global', 'template']).optional(),
});
export type PreviewTemplateResponse = z.infer<typeof PreviewTemplateResponseSchema>;
