ALTER TABLE `sources` ADD COLUMN `chain_role` text DEFAULT 'normal' NOT NULL;
ALTER TABLE `node_pools` ADD COLUMN `chain_role` text DEFAULT 'normal' NOT NULL;
ALTER TABLE `node_pools` ADD COLUMN `auto_chain_match` integer DEFAULT 0 NOT NULL;
