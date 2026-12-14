import {
  type AdvancedOverrides,
  type ClientBase,
  ClientBaseSchema,
  type DnsConfig,
  DnsConfigSchema,
  type GroupDefaults,
  GroupDefaultsSchema,
  type NodePipeline,
  NodePipelineSchema,
  type TemplateIRv1,
  TemplateIRv1Schema,
} from './schema';

export const DEFAULT_TEST_URL = 'https://connectivitycheck.platform.hicloud.com/generate_204';

export const DEFAULT_NODE_PIPELINE: NodePipeline = NodePipelineSchema.parse({
  dedup: {},
  filters: {
    multiplierFilter: {},
  },
  rename: {
    sourcePrefix: {},
    emojiTagging: {},
  },
});

export const DEFAULT_GROUP_DEFAULTS: GroupDefaults = GroupDefaultsSchema.parse({});

export const DEFAULT_DNS_CONFIG: DnsConfig = DnsConfigSchema.parse({});

export const DEFAULT_CLIENT_BASE: ClientBase = ClientBaseSchema.parse({});

export const DEFAULT_ADVANCED_OVERRIDES: AdvancedOverrides = {
  mergeMode: 'deep',
};

export function createDefaultTemplateIR(
  overrides: Partial<TemplateIRv1> & { meta?: Partial<TemplateIRv1['meta']> } = {},
): TemplateIRv1 {
  return TemplateIRv1Schema.parse({
    schemaVersion: 1,
    meta: {
      name: 'New Template',
      description: '',
      tags: [],
      presetOrigin: 'custom',
      ...overrides.meta,
    },
    nodePipeline: overrides.nodePipeline ?? DEFAULT_NODE_PIPELINE,
    groupDefaults: overrides.groupDefaults ?? DEFAULT_GROUP_DEFAULTS,
    groups: overrides.groups ?? [],
    relayGroups: overrides.relayGroups ?? [],
    portBindings: overrides.portBindings ?? [],
    ruleSets: overrides.ruleSets ?? [],
    customRules: overrides.customRules ?? [],
    finalTarget: overrides.finalTarget ?? { kind: 'builtin', target: 'DIRECT' },
    dns: overrides.dns ?? DEFAULT_DNS_CONFIG,
    clientBase: overrides.clientBase ?? DEFAULT_CLIENT_BASE,
    advancedOverrides: overrides.advancedOverrides ?? DEFAULT_ADVANCED_OVERRIDES,
  });
}
