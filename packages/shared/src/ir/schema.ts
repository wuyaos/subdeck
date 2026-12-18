import { z } from 'zod';

import { PlatformRoleSchema } from '../catalog/platforms';
import { DnsConfigSchema, PortBindingSchema } from './dns-ports.schema';
import {
  DialerRefSchema,
  GroupMemberRefSchema,
  NodePipelineSchema,
  TargetRefSchema,
} from './pipeline.schema';
import { CustomRuleSchema, RuleOrderEntrySchema, RuleSetBindingSchema } from './routing.schema';

export * from './dns-ports.schema';
export * from './pipeline.schema';
export * from './routing.schema';

export const GroupDefaultsSchema = z.object({
  testUrl: z.string().url().default('https://connectivitycheck.platform.hicloud.com/generate_204'),
  intervalSec: z.number().int().min(30).max(86400).default(300),
  toleranceMs: z.number().int().min(0).max(5000).default(50),
  timeoutMs: z.number().int().min(1000).max(30000).default(10000),
  lazy: z.boolean().default(true),
  maxFailedTimes: z.number().int().min(1).max(10).default(2),
  expectedStatus: z.string().default('204'),
  groupEmoji: z.boolean().default(true),
  weakRegionThreshold: z.number().int().min(0).default(0),
});
export type GroupDefaults = z.infer<typeof GroupDefaultsSchema>;

export const ProxyGroupSpecSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  plainName: z.string().optional(),
  type: z.enum(['select', 'url-test', 'fallback', 'load-balance']),
  strategy: z.enum(['consistent-hashing', 'round-robin', 'sticky-sessions']).optional(),
  icon: z.string().optional(),
  hidden: z.boolean().default(false),
  members: z.array(GroupMemberRefSchema).default([]),
  dialer: DialerRefSchema.nullable().default(null),
  foldWhenWeak: z.boolean().default(false),
  isFoldableRegionGroup: z.boolean().default(false),
  isFallbackOtherGroup: z.boolean().default(false),
  qualitySort: z
    .object({
      enabled: z.boolean().default(false),
      prioritizeResidential: z.boolean().default(true),
      preferredChecks: z.array(z.string().min(1)).default([]),
    })
    .optional(),
  healthCheck: z
    .object({
      url: z.string().url().optional(),
      intervalSec: z.number().int().min(30).max(86400).optional(),
      toleranceMs: z.number().int().min(0).max(5000).optional(),
      timeoutMs: z.number().int().min(1000).max(30000).optional(),
      lazy: z.boolean().optional(),
      maxFailedTimes: z.number().int().min(1).max(10).optional(),
      expectedStatus: z.string().optional(),
    })
    .optional(),
});
export type ProxyGroupSpec = z.infer<typeof ProxyGroupSpecSchema>;

export const PlatformFilterSchema = PlatformRoleSchema;
export type PlatformFilter = z.infer<typeof PlatformFilterSchema>;

export const ClientBaseSchema = z.object({
  fullConfig: z.boolean().default(true),
  mixedPort: z.number().int().min(1024).max(65535).default(7890),
  allowLan: z.boolean().default(true),
  unifiedDelay: z.boolean().default(true),
  tcpConcurrent: z.boolean().default(true),
  blockQuic: z.boolean().default(true),
  singboxTun: z.boolean().default(true),
  singboxClashApi: z.boolean().default(true),
});
export type ClientBase = z.infer<typeof ClientBaseSchema>;

export const AdvancedOverridesSchema = z.object({
  mihomoYaml: z.string().optional(),
  singboxJson: z.string().optional(),
  mergeMode: z.enum(['deep', 'shallow']).default('deep'),
});
export type AdvancedOverrides = z.infer<typeof AdvancedOverridesSchema>;

export const PresetOriginSchema = z.enum([
  'blank',
  'openclash-general',
  'openclash-router',
  'openclash-app-proxy',
  'openclash-multiport',
  'openclash-router-multiport',
  'youko-standard',
  'metacubex-modern',
  'dustinwin-binary',
  'sukka-minimal',
  'custom',
]);
export type PresetOrigin = z.infer<typeof PresetOriginSchema>;

export const RelayGroupSpecSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(['select', 'url-test', 'fallback', 'load-balance']).default('select'),
  strategy: z.enum(['consistent-hashing', 'round-robin', 'sticky-sessions']).optional(),
  icon: z.string().optional(),
  enabled: z.boolean().default(true),
  relayMembers: z.array(GroupMemberRefSchema).default([]),
  landingMembers: z.array(GroupMemberRefSchema).default([]),
  isolateLandingNodes: z.boolean().default(true),
});
export type RelayGroupSpec = z.infer<typeof RelayGroupSpecSchema>;

export const TemplateIRv1Schema = z.object({
  schemaVersion: z.literal(1),
  meta: z.object({
    name: z.string().min(1),
    description: z.string().default(''),
    author: z.string().optional(),
    tags: z.array(z.string()).default([]),
    presetOrigin: PresetOriginSchema.default('custom'),
  }),
  nodePipeline: NodePipelineSchema,
  groupDefaults: GroupDefaultsSchema,
  groups: z.array(ProxyGroupSpecSchema),
  relayGroups: z.array(RelayGroupSpecSchema).default([]),
  portBindings: z.array(PortBindingSchema).default([]),
  ruleSets: z.array(RuleSetBindingSchema),
  customRules: z.array(CustomRuleSchema),
  ruleOrder: z.array(RuleOrderEntrySchema).optional(),
  finalTarget: TargetRefSchema,
  dns: DnsConfigSchema,
  clientBase: ClientBaseSchema,
  advancedOverrides: AdvancedOverridesSchema.default({ mergeMode: 'deep' }),
});
export type TemplateIRv1 = z.infer<typeof TemplateIRv1Schema>;
