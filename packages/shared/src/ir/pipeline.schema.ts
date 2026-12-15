import { z } from 'zod';

import { ProxyProtocolSchema } from '../models/proxy-node';

export const BuiltinTargetSchema = z.enum(['DIRECT', 'REJECT', 'REJECT_DROP']);
export type BuiltinTarget = z.infer<typeof BuiltinTargetSchema>;

export const TargetRefSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('builtin'), target: BuiltinTargetSchema }),
  z.object({ kind: z.literal('group'), groupId: z.string().min(1) }),
]);
export type TargetRef = z.infer<typeof TargetRefSchema>;

export const NodeMatcherSchema = z.object({
  includeAll: z.boolean().default(false),
  regions: z.array(z.string()).default([]),
  excludeRegions: z.array(z.string()).default([]),
  keywords: z.array(z.string()).default([]),
  excludeKeywords: z.array(z.string()).default([]),
  sourceIds: z.array(z.string()).default([]),
  protocols: z.array(ProxyProtocolSchema).default([]),
  maxMultiplier: z.number().positive().optional(),
  rawRegex: z.string().optional(),
  rawExcludeRegex: z.string().optional(),
  // Quality-driven filters (Iteration 3)
  onlyAlive: z.boolean().optional(),
  excludeCfBlocked: z.boolean().optional(),
  excludeCnRedirect: z.boolean().optional(),
  maxFraudScore: z.number().int().min(0).max(100).optional(),
  ispTypes: z.array(z.enum(['residential', 'hosting', 'business', 'mobile'])).optional(),
  requireChecks: z.array(z.string().min(1)).optional(),
  requireAnyCheck: z.array(z.string().min(1)).optional(),
  preferActualRegion: z.boolean().optional(),
  minSurvivingNodes: z.number().int().min(1).max(50).optional(),
});
export type NodeMatcher = z.infer<typeof NodeMatcherSchema>;

export const GroupMemberRefSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('builtin'), target: BuiltinTargetSchema }),
  z.object({ kind: z.literal('group'), groupId: z.string().min(1) }),
  z.object({ kind: z.literal('node'), nodeId: z.string().min(1) }),
  z.object({ kind: z.literal('dynamic'), matcher: NodeMatcherSchema }),
]);
export type GroupMemberRef = z.infer<typeof GroupMemberRefSchema>;

export const DialerRefSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('group'), groupId: z.string().min(1) }),
  z.object({ kind: z.literal('node'), nodeId: z.string().min(1) }),
]);
export type DialerRef = z.infer<typeof DialerRefSchema>;

export const NodePipelineSchema = z.object({
  dedup: z.object({
    enabled: z.boolean().default(true),
    strategy: z
      .enum(['server_port_type', 'server_port_type_creds', 'name'])
      .default('server_port_type_creds'),
    keep: z.enum(['first', 'last']).default('first'),
  }),
  filters: z.object({
    excludeInfoNodes: z.boolean().default(true),
    excludeKeywords: z.array(z.string()).default([]),
    includeKeywords: z.array(z.string()).default([]),
    excludeRegions: z.array(z.string()).default([]),
    includeRegions: z.array(z.string()).default([]),
    multiplierFilter: z.object({
      enabled: z.boolean().default(false),
      minMultiplier: z.number().min(0).optional(),
      maxMultiplier: z.number().positive().optional(),
      includeUnknown: z.boolean().default(true),
    }),
    protocolAllowlist: z.array(ProxyProtocolSchema).optional(),
    advancedExcludeRegex: z.string().optional(),
    advancedIncludeRegex: z.string().optional(),
  }),
  rename: z.object({
    preset: z.enum(['clean_badges', 'classic', 'custom']).default('classic'),
    cleanBadges: z
      .object({
        sourceLayout: z
          .enum(['flag_first', 'prefix_bracket', 'suffix', 'hidden'])
          .default('flag_first'),
        autoHideSingleSource: z.boolean().default(true),
        preserveManualName: z.boolean().default(true),
        showMultiplier: z.boolean().default(true),
        hideOneXMultiplier: z.boolean().default(true),
        extractLineTags: z.boolean().default(true),
        maxUnlockBadges: z.number().int().min(0).max(10).default(4),
        customBlocks: z
          .array(z.enum(['flag', 'source', 'region', 'index', 'multiplier', 'line_tags', 'badges']))
          .optional(),
      })
      .optional(),
    sourcePrefix: z.object({
      enabled: z.boolean().default(false),
      format: z.enum(['bracket', 'dash', 'none']).default('bracket'),
    }),
    flagFronting: z.boolean().default(true),
    emojiTagging: z.object({
      enabled: z.boolean().default(true),
      useBuiltin364Rules: z.boolean().default(true),
      removeOldEmoji: z.boolean().default(false),
      customRules: z
        .array(
          z.object({
            id: z.string().min(1),
            pattern: z.string().min(1),
            flags: z.enum(['u', 'iu']).default('iu'),
            emoji: z.string().min(1),
          }),
        )
        .default([]),
    }),
    replacements: z
      .array(
        z.object({
          id: z.string().min(1),
          find: z.string().min(1),
          replace: z.string(),
          isRegex: z.boolean().default(false),
          caseInsensitive: z.boolean().default(true),
        }),
      )
      .default([]),
    normalizeWhitespace: z.boolean().default(true),
    dedupNodeNames: z.boolean().default(true),
  }),
});
export type NodePipeline = z.infer<typeof NodePipelineSchema>;
