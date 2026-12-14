-- Phase 3: Profile 可持久化下发平台 defaultPlatform（'auto'|'all'|'router'|'desktop'|'mobile'）。
-- 全新库与已有库都靠本迁移获得该列：0000_initial.sql 是已发布的迁移，保持原样不再修改
-- （否则全新 D1 库顺序执行到这里会撞 duplicate column，见 test/d1-migration-chain.test.ts）。
ALTER TABLE `profiles` ADD COLUMN `default_platform` text DEFAULT 'auto' NOT NULL;
