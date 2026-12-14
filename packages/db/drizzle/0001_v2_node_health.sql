CREATE TABLE IF NOT EXISTS `node_health` (
  `dedup_key` text PRIMARY KEY NOT NULL,
  `alive` integer DEFAULT 0 NOT NULL,
  `latency_ms` integer,
  `uptime_score` integer DEFAULT 100 NOT NULL,
  `exit_ip` text,
  `exit_region` text,
  `cf_status` text,
  `cf_region` text,
  `cn_redirect` integer DEFAULT 0 NOT NULL,
  `isp_type` text,
  `is_native_ip` integer,
  `fraud_score` integer,
  `speed_kbps` integer,
  `checks_json` text DEFAULT '{}' NOT NULL,
  `checked_at` integer NOT NULL
);
CREATE INDEX IF NOT EXISTS `idx_node_health_checked_at` ON `node_health` (`checked_at`);

CREATE TABLE IF NOT EXISTS `ip_cache` (
  `ip` text PRIMARY KEY NOT NULL,
  `country` text,
  `asn` text,
  `org` text,
  `isp_type` text,
  `is_native` integer,
  `fraud_score` integer,
  `provider` text,
  `expires_at` integer NOT NULL
);
CREATE INDEX IF NOT EXISTS `idx_ip_cache_expires` ON `ip_cache` (`expires_at`);
