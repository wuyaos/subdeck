-- V3: 正交虚拟节点池、全局 MCP 轻量快照、内置方案增量覆盖与 Profile 节点池绑定。
-- 严格追加，绝不修改 0000 / 0001 / 0002 已发布迁移。
CREATE TABLE IF NOT EXISTS `node_pools` (
  `id` text PRIMARY KEY NOT NULL,
  `name` text NOT NULL,
  `description` text DEFAULT '' NOT NULL,
  `source_ids_json` text DEFAULT '[]' NOT NULL,
  `include_all_manual_nodes` integer DEFAULT 1 NOT NULL,
  `manual_node_ids_json` text DEFAULT '[]' NOT NULL,
  `only_quality` integer DEFAULT 0 NOT NULL,
  `regions_json` text DEFAULT '[]' NOT NULL,
  `exclude_regions_json` text DEFAULT '[]' NOT NULL,
  `sort_order` integer DEFAULT 0 NOT NULL,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
CREATE INDEX IF NOT EXISTS `idx_node_pools_sort` ON `node_pools` (`sort_order`);

CREATE TABLE IF NOT EXISTS `mcp_snapshots` (
  `id` text PRIMARY KEY NOT NULL,
  `tool_name` text NOT NULL,
  `summary` text NOT NULL,
  `payload_json` text NOT NULL,
  `created_at` integer NOT NULL
);
CREATE INDEX IF NOT EXISTS `idx_mcp_snapshots_created_at` ON `mcp_snapshots` (`created_at`);

ALTER TABLE `templates` ADD COLUMN `override_ir_json` text;
ALTER TABLE `templates` ADD COLUMN `override_base_hash` text;
ALTER TABLE `profiles` ADD COLUMN `pool_id` text;
CREATE INDEX IF NOT EXISTS `idx_profiles_pool` ON `profiles` (`pool_id`);
