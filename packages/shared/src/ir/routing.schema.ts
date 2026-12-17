import { z } from 'zod';

import { TargetRefSchema } from './pipeline.schema';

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
  excludedItems: z.array(z.string().min(1)).optional(),
  excludeTarget: TargetRefSchema.optional(),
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

export const RuleOrderEntrySchema = z.object({
  kind: z.enum(['ruleset', 'custom']),
  id: z.string().min(1),
});
export type RuleOrderEntry = z.infer<typeof RuleOrderEntrySchema>;
