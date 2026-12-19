export const INITIAL_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS \`users\` (
  \`id\` text PRIMARY KEY NOT NULL,
  \`username\` text NOT NULL,
  \`password_hash\` text NOT NULL,
  \`role\` text DEFAULT 'admin' NOT NULL,
  \`session_version\` integer DEFAULT 1 NOT NULL,
  \`created_at\` integer NOT NULL,
  \`updated_at\` integer NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS \`users_username_unique\` ON \`users\` (\`username\`);

CREATE TABLE IF NOT EXISTS \`system_settings\` (
  \`key\` text PRIMARY KEY NOT NULL,
  \`value_json\` text NOT NULL,
  \`secret_enc\` text,
  \`updated_at\` integer NOT NULL
);

CREATE TABLE IF NOT EXISTS \`sources\` (
  \`id\` text PRIMARY KEY NOT NULL,
  \`name\` text NOT NULL,
  \`kind\` text NOT NULL,
  \`url_enc\` text,
  \`url_hash\` text,
  \`custom_user_agent\` text,
  \`use_upstream_proxy\` integer DEFAULT 0 NOT NULL,
  \`upstream_proxy_override_enc\` text,
  \`enabled\` integer DEFAULT 1 NOT NULL,
  \`sort_order\` integer DEFAULT 0 NOT NULL,
  \`prefix_tag\` text,
  \`sync_interval_min\` integer DEFAULT 360 NOT NULL,
  \`last_sync_at\` integer,
  \`last_success_at\` integer,
  \`last_status\` text DEFAULT 'never' NOT NULL,
  \`last_error\` text,
  \`last_http_status\` integer,
  \`etag\` text,
  \`userinfo_upload\` integer,
  \`userinfo_download\` integer,
  \`userinfo_total\` integer,
  \`userinfo_expire\` integer,
  \`node_count\` integer DEFAULT 0 NOT NULL,
  \`chain_role\` text DEFAULT 'normal' NOT NULL,
  \`created_at\` integer NOT NULL,
  \`updated_at\` integer NOT NULL
);
CREATE INDEX IF NOT EXISTS \`idx_sources_enabled_sort\` ON \`sources\` (\`enabled\`, \`sort_order\`);

CREATE TABLE IF NOT EXISTS \`source_snapshots\` (
  \`id\` text PRIMARY KEY NOT NULL,
  \`source_id\` text NOT NULL,
  \`is_current\` integer DEFAULT 1 NOT NULL,
  \`raw_format\` text NOT NULL,
  \`payload_enc\` text NOT NULL,
  \`content_hash\` text NOT NULL,
  \`node_count\` integer NOT NULL,
  \`parse_warnings_json\` text DEFAULT '[]' NOT NULL,
  \`fetched_at\` integer NOT NULL,
  FOREIGN KEY (\`source_id\`) REFERENCES \`sources\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
CREATE INDEX IF NOT EXISTS \`idx_snapshots_source_current\` ON \`source_snapshots\` (\`source_id\`, \`is_current\`);
CREATE INDEX IF NOT EXISTS \`idx_snapshots_source_fetched\` ON \`source_snapshots\` (\`source_id\`, \`fetched_at\`);

CREATE TABLE IF NOT EXISTS \`manual_nodes\` (
  \`id\` text PRIMARY KEY NOT NULL,
  \`source_id\` text,
  \`name\` text NOT NULL,
  \`protocol\` text NOT NULL,
  \`server\` text NOT NULL,
  \`port\` integer NOT NULL,
  \`node_config_enc\` text NOT NULL,
  \`tags_json\` text DEFAULT '[]' NOT NULL,
  \`enabled\` integer DEFAULT 1 NOT NULL,
  \`sort_order\` integer DEFAULT 0 NOT NULL,
  \`created_at\` integer NOT NULL,
  \`updated_at\` integer NOT NULL,
  FOREIGN KEY (\`source_id\`) REFERENCES \`sources\`(\`id\`) ON UPDATE no action ON DELETE set null
);
CREATE INDEX IF NOT EXISTS \`idx_manual_nodes_enabled_sort\` ON \`manual_nodes\` (\`enabled\`, \`sort_order\`);
CREATE INDEX IF NOT EXISTS \`idx_manual_nodes_source\` ON \`manual_nodes\` (\`source_id\`);

CREATE TABLE IF NOT EXISTS \`templates\` (
  \`id\` text PRIMARY KEY NOT NULL,
  \`name\` text NOT NULL,
  \`description\` text DEFAULT '' NOT NULL,
  \`is_builtin\` integer DEFAULT 0 NOT NULL,
  \`preset_key\` text,
  \`schema_version\` integer DEFAULT 1 NOT NULL,
  \`ir_json\` text NOT NULL,
  \`override_ir_json\` text,
  \`override_base_hash\` text,
  \`revision\` integer DEFAULT 1 NOT NULL,
  \`created_at\` integer NOT NULL,
  \`updated_at\` integer NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS \`templates_preset_key_unique\` ON \`templates\` (\`preset_key\`);
CREATE INDEX IF NOT EXISTS \`idx_templates_builtin\` ON \`templates\` (\`is_builtin\`);

CREATE TABLE IF NOT EXISTS \`profiles\` (
  \`id\` text PRIMARY KEY NOT NULL,
  \`name\` text NOT NULL,
  \`description\` text DEFAULT '' NOT NULL,
  \`template_id\` text NOT NULL,
  \`source_ids_json\` text DEFAULT '[]' NOT NULL,
  \`include_all_manual_nodes\` integer DEFAULT 1 NOT NULL,
  \`manual_node_ids_json\` text DEFAULT '[]' NOT NULL,
  \`token_hash\` text NOT NULL,
  \`token_enc\` text NOT NULL,
  \`token_prefix\` text NOT NULL,
  \`default_target\` text DEFAULT 'auto' NOT NULL,
  \`default_platform\` text DEFAULT 'auto' NOT NULL,
  \`pool_id\` text,
  \`query_overrides_json\` text DEFAULT '{}' NOT NULL,
  \`enabled\` integer DEFAULT 1 NOT NULL,
  \`auto_sync_on_fetch\` integer DEFAULT 0 NOT NULL,
  \`access_count\` integer DEFAULT 0 NOT NULL,
  \`last_access_at\` integer,
  \`last_access_ua\` text,
  \`created_at\` integer NOT NULL,
  \`updated_at\` integer NOT NULL,
  FOREIGN KEY (\`template_id\`) REFERENCES \`templates\`(\`id\`) ON UPDATE no action ON DELETE restrict
);
CREATE UNIQUE INDEX IF NOT EXISTS \`profiles_token_hash_unique\` ON \`profiles\` (\`token_hash\`);
CREATE INDEX IF NOT EXISTS \`idx_profiles_template\` ON \`profiles\` (\`template_id\`);

CREATE TABLE IF NOT EXISTS \`audit_logs\` (
  \`id\` text PRIMARY KEY NOT NULL,
  \`category\` text NOT NULL,
  \`action\` text NOT NULL,
  \`target_id\` text,
  \`level\` text NOT NULL,
  \`detail_json\` text DEFAULT '{}' NOT NULL,
  \`created_at\` integer NOT NULL
);
CREATE INDEX IF NOT EXISTS \`idx_audit_created\` ON \`audit_logs\` (\`created_at\`);

CREATE TABLE IF NOT EXISTS \`node_health\` (
  \`dedup_key\` text PRIMARY KEY NOT NULL,
  \`alive\` integer DEFAULT 0 NOT NULL,
  \`latency_ms\` integer,
  \`uptime_score\` integer DEFAULT 100 NOT NULL,
  \`exit_ip\` text,
  \`exit_region\` text,
  \`cf_status\` text,
  \`cf_region\` text,
  \`cn_redirect\` integer DEFAULT 0 NOT NULL,
  \`isp_type\` text,
  \`is_native_ip\` integer,
  \`fraud_score\` integer,
  \`speed_kbps\` integer,
  \`checks_json\` text DEFAULT '{}' NOT NULL,
  \`checked_at\` integer NOT NULL,
  \`consecutive_failures\` integer DEFAULT 0 NOT NULL,
  \`circuit_open_since\` integer,
  \`ewma_latency_ms\` integer,
  \`last_latency_at\` integer
);
CREATE INDEX IF NOT EXISTS \`idx_node_health_checked_at\` ON \`node_health\` (\`checked_at\`);

CREATE TABLE IF NOT EXISTS \`ip_cache\` (
  \`ip\` text PRIMARY KEY NOT NULL,
  \`country\` text,
  \`asn\` text,
  \`org\` text,
  \`isp_type\` text,
  \`is_native\` integer,
  \`fraud_score\` integer,
  \`provider\` text,
  \`expires_at\` integer NOT NULL
);
CREATE INDEX IF NOT EXISTS \`idx_ip_cache_expires\` ON \`ip_cache\` (\`expires_at\`);

CREATE TABLE IF NOT EXISTS \`node_pools\` (
  \`id\` text PRIMARY KEY NOT NULL,
  \`name\` text NOT NULL,
  \`description\` text DEFAULT '' NOT NULL,
  \`source_ids_json\` text DEFAULT '[]' NOT NULL,
  \`include_all_manual_nodes\` integer DEFAULT 1 NOT NULL,
  \`manual_node_ids_json\` text DEFAULT '[]' NOT NULL,
  \`only_quality\` integer DEFAULT 0 NOT NULL,
  \`regions_json\` text DEFAULT '[]' NOT NULL,
  \`exclude_regions_json\` text DEFAULT '[]' NOT NULL,
  \`chain_role\` text DEFAULT 'normal' NOT NULL,
  \`auto_chain_match\` integer DEFAULT 0 NOT NULL,
  \`sort_order\` integer DEFAULT 0 NOT NULL,
  \`created_at\` integer NOT NULL,
  \`updated_at\` integer NOT NULL
);
CREATE INDEX IF NOT EXISTS \`idx_node_pools_sort\` ON \`node_pools\` (\`sort_order\`);

CREATE TABLE IF NOT EXISTS \`mcp_snapshots\` (
  \`id\` text PRIMARY KEY NOT NULL,
  \`tool_name\` text NOT NULL,
  \`summary\` text NOT NULL,
  \`payload_json\` text NOT NULL,
  \`created_at\` integer NOT NULL
);
CREATE INDEX IF NOT EXISTS \`idx_mcp_snapshots_created_at\` ON \`mcp_snapshots\` (\`created_at\`);
`;
