import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('admin'),
  sessionVersion: integer('session_version').notNull().default(1),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const systemSettings = sqliteTable('system_settings', {
  key: text('key').primaryKey(),
  valueJson: text('value_json').notNull(),
  secretEnc: text('secret_enc'),
  updatedAt: integer('updated_at').notNull(),
});

export const sources = sqliteTable(
  'sources',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    urlEnc: text('url_enc'),
    urlHash: text('url_hash'),
    customUserAgent: text('custom_user_agent'),
    useUpstreamProxy: integer('use_upstream_proxy').notNull().default(0),
    upstreamProxyOverrideEnc: text('upstream_proxy_override_enc'),
    enabled: integer('enabled').notNull().default(1),
    sortOrder: integer('sort_order').notNull().default(0),
    prefixTag: text('prefix_tag'),
    syncIntervalMin: integer('sync_interval_min').notNull().default(360),
    lastSyncAt: integer('last_sync_at'),
    lastSuccessAt: integer('last_success_at'),
    lastStatus: text('last_status').notNull().default('never'),
    lastError: text('last_error'),
    lastHttpStatus: integer('last_http_status'),
    etag: text('etag'),
    userinfoUpload: integer('userinfo_upload'),
    userinfoDownload: integer('userinfo_download'),
    userinfoTotal: integer('userinfo_total'),
    userinfoExpire: integer('userinfo_expire'),
    nodeCount: integer('node_count').notNull().default(0),
    chainRole: text('chain_role').notNull().default('normal'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [index('idx_sources_enabled_sort').on(table.enabled, table.sortOrder)],
);

export const sourceSnapshots = sqliteTable(
  'source_snapshots',
  {
    id: text('id').primaryKey(),
    sourceId: text('source_id')
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    isCurrent: integer('is_current').notNull().default(1),
    rawFormat: text('raw_format').notNull(),
    payloadEnc: text('payload_enc').notNull(),
    contentHash: text('content_hash').notNull(),
    nodeCount: integer('node_count').notNull(),
    parseWarningsJson: text('parse_warnings_json').notNull().default('[]'),
    fetchedAt: integer('fetched_at').notNull(),
  },
  (table) => [
    index('idx_snapshots_source_current').on(table.sourceId, table.isCurrent),
    index('idx_snapshots_source_fetched').on(table.sourceId, table.fetchedAt),
  ],
);

export const manualNodes = sqliteTable(
  'manual_nodes',
  {
    id: text('id').primaryKey(),
    sourceId: text('source_id').references(() => sources.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    protocol: text('protocol').notNull(),
    server: text('server').notNull(),
    port: integer('port').notNull(),
    nodeConfigEnc: text('node_config_enc').notNull(),
    tagsJson: text('tags_json').notNull().default('[]'),
    enabled: integer('enabled').notNull().default(1),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_manual_nodes_enabled_sort').on(table.enabled, table.sortOrder),
    index('idx_manual_nodes_source').on(table.sourceId),
  ],
);

export const templates = sqliteTable(
  'templates',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    isBuiltin: integer('is_builtin').notNull().default(0),
    presetKey: text('preset_key').unique(),
    schemaVersion: integer('schema_version').notNull().default(1),
    irJson: text('ir_json').notNull(),
    overrideIrJson: text('override_ir_json'),
    overrideBaseHash: text('override_base_hash'),
    revision: integer('revision').notNull().default(1),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [index('idx_templates_builtin').on(table.isBuiltin)],
);

export const profiles = sqliteTable(
  'profiles',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    templateId: text('template_id')
      .notNull()
      .references(() => templates.id, { onDelete: 'restrict' }),
    poolId: text('pool_id'),
    sourceIdsJson: text('source_ids_json').notNull().default('[]'),
    includeAllManualNodes: integer('include_all_manual_nodes').notNull().default(1),
    manualNodeIdsJson: text('manual_node_ids_json').notNull().default('[]'),
    tokenHash: text('token_hash').notNull().unique(),
    tokenEnc: text('token_enc').notNull(),
    tokenPrefix: text('token_prefix').notNull(),
    defaultTarget: text('default_target').notNull().default('auto'),
    defaultPlatform: text('default_platform').notNull().default('auto'),
    queryOverridesJson: text('query_overrides_json').notNull().default('{}'),
    enabled: integer('enabled').notNull().default(1),
    autoSyncOnFetch: integer('auto_sync_on_fetch').notNull().default(0),
    accessCount: integer('access_count').notNull().default(0),
    lastAccessAt: integer('last_access_at'),
    lastAccessUa: text('last_access_ua'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_profiles_template').on(table.templateId),
    index('idx_profiles_pool').on(table.poolId),
  ],
);

export const auditLogs = sqliteTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    category: text('category').notNull(),
    action: text('action').notNull(),
    targetId: text('target_id'),
    level: text('level').notNull(),
    detailJson: text('detail_json').notNull().default('{}'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('idx_audit_created').on(table.createdAt)],
);

export const nodeHealth = sqliteTable(
  'node_health',
  {
    dedupKey: text('dedup_key').primaryKey(),
    alive: integer('alive').notNull().default(0),
    latencyMs: integer('latency_ms'),
    uptimeScore: integer('uptime_score').notNull().default(100),
    exitIp: text('exit_ip'),
    exitRegion: text('exit_region'),
    cfStatus: text('cf_status'),
    cfRegion: text('cf_region'),
    cnRedirect: integer('cn_redirect').notNull().default(0),
    ispType: text('isp_type'),
    isNativeIp: integer('is_native_ip'),
    fraudScore: integer('fraud_score'),
    speedKbps: integer('speed_kbps'),
    checksJson: text('checks_json').notNull().default('{}'),
    checkedAt: integer('checked_at').notNull(),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    circuitOpenSince: integer('circuit_open_since'),
    ewmaLatencyMs: integer('ewma_latency_ms'),
    lastLatencyAt: integer('last_latency_at'),
  },
  (table) => [index('idx_node_health_checked_at').on(table.checkedAt)],
);

export const ipCache = sqliteTable(
  'ip_cache',
  {
    ip: text('ip').primaryKey(),
    country: text('country'),
    asn: text('asn'),
    org: text('org'),
    ispType: text('isp_type'),
    isNative: integer('is_native'),
    fraudScore: integer('fraud_score'),
    provider: text('provider'),
    expiresAt: integer('expires_at').notNull(),
  },
  (table) => [index('idx_ip_cache_expires').on(table.expiresAt)],
);

export const nodePools = sqliteTable(
  'node_pools',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    sourceIdsJson: text('source_ids_json').notNull().default('[]'),
    includeAllManualNodes: integer('include_all_manual_nodes').notNull().default(1),
    manualNodeIdsJson: text('manual_node_ids_json').notNull().default('[]'),
    onlyQuality: integer('only_quality').notNull().default(0),
    regionsJson: text('regions_json').notNull().default('[]'),
    excludeRegionsJson: text('exclude_regions_json').notNull().default('[]'),
    chainRole: text('chain_role').notNull().default('normal'),
    autoChainMatch: integer('auto_chain_match').notNull().default(0),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [index('idx_node_pools_sort').on(table.sortOrder)],
);

export const mcpSnapshots = sqliteTable(
  'mcp_snapshots',
  {
    id: text('id').primaryKey(),
    toolName: text('tool_name').notNull(),
    summary: text('summary').notNull(),
    payloadJson: text('payload_json').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('idx_mcp_snapshots_created_at').on(table.createdAt)],
);

export const schema = {
  users,
  systemSettings,
  sources,
  sourceSnapshots,
  manualNodes,
  templates,
  profiles,
  auditLogs,
  nodeHealth,
  ipCache,
  nodePools,
  mcpSnapshots,
};

export type SubDeckSchema = typeof schema;
