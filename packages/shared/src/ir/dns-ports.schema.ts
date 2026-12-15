import { z } from 'zod';

import { TargetRefSchema } from './pipeline.schema';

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
