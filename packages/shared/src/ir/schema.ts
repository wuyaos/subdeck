import { z } from 'zod';
import { PlatformRoleSchema } from '../catalog/platforms';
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

export const RuleSetCategorySchema = z.enum([
  'adblock',
  'ai',
  'streaming',
  'social',
  'dev',
  'microsoft',
  'apple',
  'google',
  'china',
  'pt',
  'scraper',
  'custom',
]);
export type RuleSetCategory = z.infer<typeof RuleSetCategorySchema>;

export const RuleSetBindingSchema = z.object({
  id: z.string().min(1),
  catalogId: z.string().optional(),
  name: z.string().min(1),
  category: RuleSetCategorySchema.default('custom'),
  enabled: z.boolean().default(true),
  target: TargetRefSchema,
  noResolve: z.boolean().default(true),
  useLiveConverter: z.boolean().default(false),
  sources: z.object({
    mihomo: z
      .object({
        url: z.string().url(),
        behavior: z.enum(['classical', 'domain', 'ipcidr']),
        format: z.enum(['yaml', 'text', 'mrs']),
        intervalSec: z.number().int().min(300).default(86400),
      })
      .optional(),
    singbox: z
      .object({
        url: z.string().url(),
        format: z.enum(['source', 'binary']),
        updateInterval: z.string().default('24h'),
        downloadDetourGroupId: z.string().optional(),
      })
      .optional(),
    builtinGeo: z
      .object({
        kind: z.enum(['geoip', 'geosite']),
        code: z.string().min(1),
      })
      .optional(),
    inlineRules: z.array(z.string()).optional(),
  }),
});
export type RuleSetBinding = z.infer<typeof RuleSetBindingSchema>;

export const DevicePlatformSchema = z.enum(['desktop', 'router', 'mobile']);
export type DevicePlatform = z.infer<typeof DevicePlatformSchema>;

export const PlatformFilterSchema = PlatformRoleSchema;
export type PlatformFilter = z.infer<typeof PlatformFilterSchema>;

export const CustomRuleTypeSchema = z.enum([
  'DOMAIN',
  'DOMAIN-SUFFIX',
  'DOMAIN-KEYWORD',
  'DOMAIN-REGEX',
  'IP-CIDR',
  'IP-CIDR6',
  'IP-ASN',
  'SRC-IP-CIDR',
  'DST-PORT',
  'SRC-PORT',
  'PROCESS-NAME',
  'PROCESS-PATH',
  'PROCESS-PATH-REGEX',
  'GEOIP',
  'GEOSITE',
  'URL-REGEX',
]);
export type CustomRuleType = z.infer<typeof CustomRuleTypeSchema>;

export const CustomRuleSchema = z.object({
  id: z.string().min(1),
  enabled: z.boolean().default(true),
  position: z.enum(['top', 'before-final']).default('top'),
  type: CustomRuleTypeSchema,
  value: z.string().min(1),
  values: z.array(z.string().min(1)).optional(),
  groupTitle: z.string().optional(),
  ports: z.array(z.string().min(1)).optional(),
  portTargets: z.record(TargetRefSchema).optional(),
  platforms: z.array(DevicePlatformSchema).optional(),
  target: TargetRefSchema,
  noResolve: z.boolean().optional(),
  comment: z.string().optional(),
});
export type CustomRule = z.infer<typeof CustomRuleSchema>;

export const DnsConfigSchema = z.object({
  enabled: z.boolean().default(true),
  preset: z
    .enum(['anti-leak-fakeip', 'anti-leak-redir', 'compatible-domestic', 'custom'])
    .default('anti-leak-fakeip'),
  mode: z.enum(['fake-ip', 'redir-host']).default('fake-ip'),
  ipv6: z.boolean().default(false),
  respectRules: z.boolean().default(true),
  dnsProxyGroupId: z.string().nullable().default(null),
  bootstrapDns: z.array(z.string()).default(['223.5.5.5', '119.29.29.29']),
  domesticDns: z
    .array(z.string())
    .default(['https://223.5.5.5/dns-query', 'https://1.12.12.12/dns-query']),
  proxyServerDns: z
    .array(z.string())
    .default(['https://223.5.5.5/dns-query', 'https://1.12.12.12/dns-query']),
  overseasDns: z
    .array(z.string())
    .default(['https://1.1.1.1/dns-query', 'https://doh.dns.sb/dns-query']),
  windowsNcsiBypass: z.boolean().default(true),
  extraFakeIpBypass: z.array(z.string()).default([]),
  fakeIpRangeV4: z.string().default('198.18.0.1/16'),
  fakeIpRangeV6: z.string().default('fc00::/18'),
  hosts: z.record(z.union([z.string(), z.array(z.string())])).default({}),
});
export type DnsConfig = z.infer<typeof DnsConfigSchema>;

export const ClientBaseSchema = z.object({
  fullConfig: z.boolean().default(true),
  mixedPort: z.number().int().min(1024).max(65535).default(7890),
  allowLan: z.boolean().default(true),
  unifiedDelay: z.boolean().default(true),
  tcpConcurrent: z.boolean().default(true),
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

export const PortBindingProtocolSchema = z.enum(['mixed', 'http', 'socks']);
export type PortBindingProtocol = z.infer<typeof PortBindingProtocolSchema>;

export const PortBindingRoutingModeSchema = z.enum(['direct-proxy', 'sub-rules']);
export type PortBindingRoutingMode = z.infer<typeof PortBindingRoutingModeSchema>;

export const PortBindingRuleMappingSchema = z.object({
  ruleSetIds: z.array(z.string().min(1)).min(1),
  target: TargetRefSchema,
});
export type PortBindingRuleMapping = z.infer<typeof PortBindingRuleMappingSchema>;

export const PortBindingSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  enabled: z.boolean().default(true),
  protocol: PortBindingProtocolSchema.default('mixed'),
  port: z.number().int().min(1).max(65535),
  listen: z.string().min(1).optional(),
  routingMode: PortBindingRoutingModeSchema.default('direct-proxy'),
  target: TargetRefSchema,
  bypassLanAndCn: z.boolean().default(true),
  ruleMappings: z.array(PortBindingRuleMappingSchema).default([]),
});
export type PortBinding = z.infer<typeof PortBindingSchema>;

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
  finalTarget: TargetRefSchema,
  dns: DnsConfigSchema,
  clientBase: ClientBaseSchema,
  advancedOverrides: AdvancedOverridesSchema.default({ mergeMode: 'deep' }),
});
export type TemplateIRv1 = z.infer<typeof TemplateIRv1Schema>;
