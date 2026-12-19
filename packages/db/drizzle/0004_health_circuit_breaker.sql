ALTER TABLE `node_health` ADD COLUMN `consecutive_failures` integer DEFAULT 0 NOT NULL;
ALTER TABLE `node_health` ADD COLUMN `circuit_open_since` integer;
ALTER TABLE `node_health` ADD COLUMN `ewma_latency_ms` integer;
ALTER TABLE `node_health` ADD COLUMN `last_latency_at` integer;
