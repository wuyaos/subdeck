export type McpDomain = 'nodes' | 'strategies' | 'outputs';
export type McpAccess = 'read' | 'write';

export interface McpToolSpec {
  name: string;
  domain: McpDomain;
  access: McpAccess;
  labelZh: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/**
 * Single source of truth for all 18 SubDeck V3 Global MCP tools:
 * - 7 READ tools (nodes: 2, strategies: 2, outputs: 3)
 * - 11 WRITE tools (nodes: 4, strategies: 4, outputs: 3)
 */
export const MCP_TOOL_CATALOG: readonly McpToolSpec[] = [
  // ---- Domain 1: Nodes & Pools (2 READ + 4 WRITE) ----
  {
    name: 'subdeck_list_sources',
    domain: 'nodes',
    access: 'read',
    labelZh: '列出订阅源与自建节点摘要',
    description:
      'List all subscription sources (redacted, no plaintext URLs) with sync status, quota/expiry metadata, node counts, and manual nodes summary.',
    inputSchema: {
      type: 'object',
      properties: {
        includeDisabled: { type: 'boolean', default: true },
      },
    },
  },
  {
    name: 'subdeck_inspect_nodes',
    domain: 'nodes',
    access: 'read',
    labelZh: '检视清洗后与节点池节点明细',
    description:
      'Inspect nodes after applying global in-place cleaning_config and optional virtual pool filters, including block reasons, exitIp, ISP purity, latency, and unlock badges.',
    inputSchema: {
      type: 'object',
      properties: {
        poolId: { type: 'string' },
        sourceId: { type: 'string' },
        status: { type: 'string', enum: ['available', 'blocked', 'all'], default: 'available' },
        region: { type: 'string' },
        onlyQuality: { type: 'boolean' },
        onlyAi: { type: 'boolean' },
        keyword: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 500 },
      },
    },
  },
  {
    name: 'subdeck_upsert_source',
    domain: 'nodes',
    access: 'write',
    labelZh: '导入或更新机场订阅 / 自建节点',
    description:
      'Create or update an encrypted subscription source (mode="subscription") or batch import proxy URIs as manual nodes (mode="manual_uri").',
    inputSchema: {
      type: 'object',
      required: ['mode'],
      properties: {
        mode: { type: 'string', enum: ['subscription', 'manual_uri'] },
        id: { type: 'string' },
        name: { type: 'string' },
        url: { type: 'string' },
        urisInput: { type: 'string' },
        enabled: { type: 'boolean' },
        syncIntervalMin: { type: 'integer', minimum: 5, maximum: 43200 },
        prefixTag: { type: ['string', 'null'] },
        sourceId: { type: ['string', 'null'] },
        syncNow: { type: 'boolean' },
      },
    },
  },
  {
    name: 'subdeck_sync_and_probe',
    domain: 'nodes',
    access: 'write',
    labelZh: '同步订阅源并触发异步测活',
    description:
      'Sync specified or all enabled subscription sources (preserving fallback snapshots on failure), and optionally trigger non-blocking background health probing on Node runtime.',
    inputSchema: {
      type: 'object',
      properties: {
        sourceIds: { type: 'array', items: { type: 'string' } },
        runProbe: { type: 'boolean', default: false },
        pluginIds: { type: 'array', items: { type: 'string' } },
        speedTest: { type: 'boolean', default: false },
      },
    },
  },
  {
    name: 'subdeck_update_cleaning',
    domain: 'nodes',
    access: 'write',
    labelZh: '更新全局原地节点清洗策略',
    description:
      'Merge and persist global system_settings["cleaning_config"] (optional preset: daily/ai_pro/geek merged as base before explicit stripInfoNodes, stripDeadNodes, dedupIp, maxRate, regions, renameStyle, preserveManualName overrides) and return before/after counts.',
    inputSchema: {
      type: 'object',
      properties: {
        preset: { type: 'string', enum: ['daily', 'ai_pro', 'geek'] },
        stripInfoNodes: { type: 'boolean' },
        stripDeadNodes: { type: 'boolean' },
        dedupIp: { type: 'boolean' },
        maxRate: { type: 'number', minimum: 0 },
        regions: { type: 'array', items: { type: 'string' } },
        renameStyle: {
          type: 'string',
          enum: ['standard', 'ai_focused', 'geek_full', 'raw', 'region_quality', 'minimal'],
        },
        preserveManualName: { type: 'boolean' },
      },
    },
  },
  {
    name: 'subdeck_manage_pools',
    domain: 'nodes',
    access: 'write',
    labelZh: '管理虚拟节点池（增删改查）',
    description:
      'List, create, update, or delete virtual node_pools. Deleting a pool safely detaches referencing profiles (pool_id = null).',
    inputSchema: {
      type: 'object',
      required: ['action'],
      properties: {
        action: { type: 'string', enum: ['list', 'create', 'update', 'delete'] },
        id: { type: 'string' },
        name: { type: 'string' },
        description: { type: 'string' },
        sourceIds: { type: 'array', items: { type: 'string' } },
        includeAllManualNodes: { type: 'boolean' },
        manualNodeIds: { type: 'array', items: { type: 'string' } },
        onlyQuality: { type: 'boolean' },
        regions: { type: 'array', items: { type: 'string' } },
        excludeRegions: { type: 'array', items: { type: 'string' } },
      },
    },
  },

  // ---- Domain 2: Strategies & Rules (2 READ + 4 WRITE) ----
  {
    name: 'subdeck_list_strategies',
    domain: 'strategies',
    access: 'read',
    labelZh: '列出分流方案与规则流水线',
    description:
      'List built-in (including isModified and upstreamChanged) and custom routing schemes, or inspect a single scheme with port bindings, groups, relay groups, and rules.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        includeRules: { type: 'boolean', default: false },
      },
    },
  },
  {
    name: 'subdeck_simulate_route',
    domain: 'strategies',
    access: 'read',
    labelZh: '批量模拟域名/IP 多端口路由命中',
    description:
      'Simulate route evaluation for one or more domains/IPs across ports (main/7890, 17890, 27890) and platforms, including excludedItems bypass hits.',
    inputSchema: {
      type: 'object',
      required: ['schemeId', 'queries'],
      properties: {
        schemeId: { type: 'string' },
        queries: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['input'],
            properties: {
              input: { type: 'string' },
              portId: { type: 'string', default: 'main' },
              platform: {
                type: 'string',
                enum: ['all', 'desktop', 'router', 'mobile'],
                default: 'all',
              },
            },
          },
        },
      },
    },
  },
  {
    name: 'subdeck_upsert_policy_slot',
    domain: 'strategies',
    access: 'write',
    labelZh: '增删改代理分组与两跳链式代理组',
    description:
      'Upsert or delete a regular proxy group or two-hop relay group in a strategy (built-ins write to override_ir_json), supporting full dynamic matcher filters, qualitySort, healthCheck, and DAG acyclicity validation.',
    inputSchema: {
      type: 'object',
      required: ['schemeId', 'action', 'slotId'],
      properties: {
        schemeId: { type: 'string' },
        action: { type: 'string', enum: ['upsert', 'delete'] },
        slotId: { type: 'string' },
        kind: { type: 'string', enum: ['group', 'relay'], default: 'group' },
        name: { type: 'string' },
        groupType: { type: 'string', enum: ['select', 'url-test', 'fallback', 'load-balance'] },
        memberGroupIds: { type: 'array', items: { type: 'string' } },
        regions: { type: 'array', items: { type: 'string' } },
        excludeRegions: { type: 'array', items: { type: 'string' } },
        keywords: { type: 'array', items: { type: 'string' } },
        excludeKeywords: { type: 'array', items: { type: 'string' } },
        maxMultiplier: { type: ['number', 'null'] },
        onlyAlive: { type: 'boolean' },
        excludeCfBlocked: { type: 'boolean' },
        excludeCnRedirect: { type: 'boolean' },
        maxFraudScore: { type: ['integer', 'null'], minimum: 0, maximum: 100 },
        ispTypes: {
          type: 'array',
          items: { type: 'string', enum: ['residential', 'hosting', 'business', 'mobile'] },
        },
        requireChecks: { type: 'array', items: { type: 'string' } },
        requireAnyCheck: { type: 'array', items: { type: 'string' } },
        requireAi: { type: 'boolean' },
        requireResi: { type: 'boolean' },
        preferActualRegion: { type: 'boolean' },
        minSurvivingNodes: { type: 'integer', minimum: 1, maximum: 50 },
        qualitySort: {
          type: ['object', 'null'],
          properties: {
            enabled: { type: 'boolean' },
            prioritizeResidential: { type: 'boolean' },
            preferredChecks: { type: 'array', items: { type: 'string' } },
          },
          required: ['enabled'],
        },
        healthCheck: {
          type: ['object', 'null'],
          properties: {
            url: { type: 'string' },
            intervalSec: { type: 'integer', minimum: 30, maximum: 86400 },
            toleranceMs: { type: 'integer', minimum: 0, maximum: 5000 },
            timeoutMs: { type: 'integer', minimum: 1000, maximum: 30000 },
            lazy: { type: 'boolean' },
            maxFailedTimes: { type: 'integer', minimum: 1, maximum: 10 },
            expectedStatus: { type: 'string' },
          },
        },
        dialerGroupId: { type: 'string' },
        landingNodeIds: { type: 'array', items: { type: 'string' } },
        isolateLandingNodes: { type: 'boolean' },
      },
    },
  },
  {
    name: 'subdeck_upsert_rule_group',
    domain: 'strategies',
    access: 'write',
    labelZh: '原地增删改规则集、排除项、自定义规则与排序',
    description:
      'Upsert/delete rule-set bindings (including noResolve, excludedItems, excludeTarget), custom rules, or reorder the unified ruleOrder pipeline on any scheme.',
    inputSchema: {
      type: 'object',
      required: ['schemeId', 'action'],
      properties: {
        schemeId: { type: 'string' },
        action: {
          type: 'string',
          enum: ['upsert_ruleset', 'delete_ruleset', 'upsert_custom', 'delete_custom', 'reorder'],
        },
        itemId: { type: 'string' },
        target: { type: 'object' },
        enabled: { type: 'boolean' },
        noResolve: { type: 'boolean' },
        excludedItems: { type: 'array', items: { type: 'string' } },
        excludeTarget: { type: 'object' },
        customRule: { type: 'object' },
        orderedIds: {
          type: 'array',
          items: {
            type: 'object',
            required: ['kind', 'id'],
            properties: {
              kind: { type: 'string', enum: ['ruleset', 'custom'] },
              id: { type: 'string' },
            },
          },
        },
      },
    },
  },
  {
    name: 'subdeck_config_multi_port',
    domain: 'strategies',
    access: 'write',
    labelZh: '配置方案 7890 兜底与 17890/27890 多端口映射',
    description:
      'Configure main port finalTarget and multi-port listeners (17890, 27890, etc.) while preserving detailed ruleMappings.',
    inputSchema: {
      type: 'object',
      required: ['schemeId'],
      properties: {
        schemeId: { type: 'string' },
        finalTarget: { type: 'object' },
        ports: {
          type: 'array',
          items: {
            type: 'object',
            required: ['port'],
            properties: {
              port: { type: 'integer' },
              enabled: { type: 'boolean' },
              routingMode: { type: 'string', enum: ['direct-proxy', 'sub-rules'] },
              target: { type: 'object' },
              bypassLanAndCn: { type: 'boolean' },
            },
          },
        },
      },
    },
  },
  {
    name: 'subdeck_io_strategy',
    domain: 'strategies',
    access: 'write',
    labelZh: '导入导出方案 JSON、克隆或恢复内置默认',
    description:
      'Export a secret-free subdeck.strategy.v3 JSON, import a strategy, clone a scheme, or reset a modified built-in scheme back to official defaults.',
    inputSchema: {
      type: 'object',
      required: ['action'],
      properties: {
        action: { type: 'string', enum: ['export', 'import', 'clone', 'reset_builtin'] },
        schemeId: { type: 'string' },
        nameOverride: { type: 'string' },
        payload: {},
      },
    },
  },

  // ---- Domain 3: Outputs & Global Ops (3 READ + 3 WRITE) ----
  {
    name: 'subdeck_get_overview',
    domain: 'outputs',
    access: 'read',
    labelZh: '获取全局四维态势与预警总览',
    description:
      'Return 4-layer counts (sources, pools, strategies, outputs), operational warnings (expiring, quota >= 80%, fallback sources), MCP status, and recent 10 audit logs.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'subdeck_compile_preview',
    domain: 'outputs',
    access: 'read',
    labelZh: '无副作用多端编译与规则表预览',
    description:
      'Compile a scheme or output profile without side effects into mihomo, singbox, mihomo-js, shadowrocket, shadowrocket-conf, surge, loon, quanx, base64, or rules-flat.',
    inputSchema: {
      type: 'object',
      required: ['target'],
      properties: {
        schemeId: { type: 'string' },
        profileId: { type: 'string' },
        poolId: { type: 'string' },
        target: {
          type: 'string',
          enum: [
            'mihomo',
            'singbox',
            'mihomo-js',
            'shadowrocket',
            'shadowrocket-conf',
            'surge',
            'loon',
            'quanx',
            'base64',
            'rules-flat',
          ],
        },
        platform: { type: 'string', enum: ['all', 'desktop', 'router', 'mobile'] },
      },
    },
  },
  {
    name: 'subdeck_query_logs',
    domain: 'outputs',
    access: 'read',
    labelZh: '按分类检索审计与运行日志',
    description:
      'Query structured audit logs filtered by category (all, mcp, pull, source, probe, alert, auth, config, or legacy granular categories).',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', default: 'all' },
        limit: { type: 'integer', minimum: 1, maximum: 200, default: 30 },
        offset: { type: 'integer', minimum: 0, default: 0 },
      },
    },
  },
  {
    name: 'subdeck_upsert_output',
    domain: 'outputs',
    access: 'write',
    labelZh: '管理多端输出终端（不暴露完整订阅密钥）',
    description:
      'Create, update, delete, or rotate token on an output profile binding [poolId x schemeId] and client overrides. Never returns plaintext subscription tokens.',
    inputSchema: {
      type: 'object',
      required: ['action'],
      properties: {
        action: { type: 'string', enum: ['create', 'update', 'delete', 'rotate_token'] },
        profileId: { type: 'string' },
        name: { type: 'string' },
        poolId: { type: ['string', 'null'] },
        schemeId: { type: 'string' },
        defaultTarget: { type: 'string' },
        defaultPlatform: { type: 'string' },
        dnsMode: { type: 'string', enum: ['fake-ip', 'redir-host'] },
        ipv6: { type: 'boolean' },
        blockQuic: { type: 'boolean' },
        multiPortEnabled: { type: 'boolean' },
        multiPortPack: { type: 'string', enum: ['none', 'ai-scraper-dual', 'ai-isolated-single'] },
        enabled: { type: 'boolean' },
      },
    },
  },
  {
    name: 'subdeck_io_global_config',
    domain: 'outputs',
    access: 'write',
    labelZh: '脱敏导出或导入全局 V3 配置',
    description:
      'Export subdeck.config.v3 (ALWAYS forced maskSecrets=true via MCP — never exposes upstream URLs, node passwords, or tokens) or import config in merge/replace mode.',
    inputSchema: {
      type: 'object',
      required: ['action'],
      properties: {
        action: { type: 'string', enum: ['export', 'import'] },
        mode: { type: 'string', enum: ['merge', 'replace'], default: 'merge' },
        configPayload: {},
      },
    },
  },
  {
    name: 'subdeck_rollback_snapshot',
    domain: 'outputs',
    access: 'write',
    labelZh: '列出或回滚外部变更前配置快照',
    description:
      'List recent pre-write configuration snapshots or atomically roll back configuration state (excluding users and all tokens/credentials).',
    inputSchema: {
      type: 'object',
      required: ['action'],
      properties: {
        action: { type: 'string', enum: ['list', 'rollback'] },
        snapshotId: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 20, default: 20 },
      },
    },
  },
];

export const MCP_TOOL_BY_NAME: ReadonlyMap<string, McpToolSpec> = new Map(
  MCP_TOOL_CATALOG.map((tool) => [tool.name, tool]),
);
