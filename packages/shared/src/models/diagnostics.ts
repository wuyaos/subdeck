import { z } from 'zod';

export const DiagnosticCodeSchema = z.enum([
  'SNAPSHOT_FALLBACK',
  'PARSE_NODE_SKIPPED',
  'PIPELINE_ALL_NODES_FILTERED',
  'BROKEN_GROUP_REF',
  'CHAIN_CYCLE_DETECTED',
  'CHAIN_CYCLE_BROKEN',
  'WEAK_GROUP_FOLDED',
  'EMPTY_GROUP_PRUNED',
  'EMPTY_GROUP_FALLBACK_DIRECT',
  'NODE_PROTOCOL_UNSUPPORTED',
  'DIALER_PROTOCOL_CAVEAT',
  'SINGBOX_GROUP_TYPE_DEGRADED',
  'SINGBOX_RULE_UNSUPPORTED',
  'SINGBOX_RULESET_MISSING',
  'CAPABILITY_DOWNGRADE',
  'OVERRIDE_PARSE_ERROR',
  'PORT_BINDING_CONFLICT',
  'PORT_BINDINGS_UNSUPPORTED',
  'QUALITY_FILTER_DEGRADED',
  'POOL_QUALITY_MISSING_HEALTH',
]);
export type DiagnosticCode = z.infer<typeof DiagnosticCodeSchema>;

export const DiagnosticSeveritySchema = z.enum(['error', 'warn', 'info']);
export type DiagnosticSeverity = z.infer<typeof DiagnosticSeveritySchema>;

export const DiagnosticStageSchema = z.enum(['parse', 'pipeline', 'graph', 'compile', 'override']);
export type DiagnosticStage = z.infer<typeof DiagnosticStageSchema>;

export const DiagnosticEntityTypeSchema = z.enum([
  'source',
  'node',
  'group',
  'ruleset',
  'rule',
  'dns',
  'override',
]);
export type DiagnosticEntityType = z.infer<typeof DiagnosticEntityTypeSchema>;

export const DiagnosticSchema = z.object({
  code: DiagnosticCodeSchema,
  severity: DiagnosticSeveritySchema,
  stage: DiagnosticStageSchema,
  message: z.string(),
  entityType: DiagnosticEntityTypeSchema.optional(),
  entityId: z.string().optional(),
  hint: z.string().optional(),
});
export type Diagnostic = z.infer<typeof DiagnosticSchema>;
