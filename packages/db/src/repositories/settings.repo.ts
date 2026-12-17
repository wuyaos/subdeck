import {
  type InPlaceCleaningConfig,
  InPlaceCleaningConfigSchema,
  type ProbeConfig,
  ProbeConfigSchema,
  type StoredMcpConfig,
  StoredMcpConfigSchema,
} from '@subdeck/shared';
import { eq, sql } from 'drizzle-orm';
import { systemSettings } from '../schema';
import type { DbRuntime, DbStatement } from '../types';

/**
 * 告警冷却状态 `{ [alertKey]: lastSentEpochMs }`（契约存储键 `alert_cooldown_state`）。
 * shared 的 probe.schema.ts 当前未导出对应 Schema（AlertEvent/Cooldown/TestWebhook 三件尚未写入），
 * 按 P2-B 任务契约在此内联等价类型；形状字段与契约一致，shared 落地后可直接替换。
 */
export type AlertCooldownState = Record<string, number>;

export type SystemSettingRow = typeof systemSettings.$inferSelect;
export type SystemSettingInsert = typeof systemSettings.$inferInsert;
/** Column subset accepted by `updateSystemSetting`; only the supplied keys are written. */
export type SystemSettingUpdate = Partial<SystemSettingInsert>;

export function getSystemSetting(
  runtime: DbRuntime,
  key: string,
): Promise<SystemSettingRow | undefined> {
  return runtime.db.select().from(systemSettings).where(eq(systemSettings.key, key)).get();
}

/** Unordered full dump (backup export). */
export function listAllSystemSettings(runtime: DbRuntime): Promise<SystemSettingRow[]> {
  return runtime.db.select().from(systemSettings);
}

export function insertSystemSetting(runtime: DbRuntime, values: SystemSettingInsert): DbStatement {
  return runtime.db.insert(systemSettings).values(values);
}

export function updateSystemSetting(
  runtime: DbRuntime,
  key: string,
  set: SystemSettingUpdate,
): DbStatement {
  return runtime.db.update(systemSettings).set(set).where(eq(systemSettings.key, key));
}

export function deleteAllSystemSettings(runtime: DbRuntime): DbStatement {
  return runtime.db.delete(systemSettings);
}

// ---------------------------------------------------------------------------
// probe & alert persisted config (Phase 2)
// ---------------------------------------------------------------------------

/** `system_settings.probe_config`：定时体检与告警阈值（`ProbeConfigSchema`）。 */
export const PROBE_CONFIG_KEY = 'probe_config';
/** `system_settings.alert_cooldown_state`：`{ [alertKey]: lastSentEpochMs }`。 */
export const ALERT_COOLDOWN_STATE_KEY = 'alert_cooldown_state';

/**
 * Read the persisted probe/alert config; missing or corrupt records fall back to the
 * schema defaults (`ProbeConfigSchema.parse({})`), so callers never need a null branch.
 */
export async function getProbeConfig(runtime: DbRuntime): Promise<ProbeConfig> {
  const row = await getSystemSetting(runtime, PROBE_CONFIG_KEY);
  if (!row) return ProbeConfigSchema.parse({});
  try {
    return ProbeConfigSchema.parse(JSON.parse(row.valueJson) as unknown);
  } catch {
    return ProbeConfigSchema.parse({});
  }
}

/** Upsert `probe_config` (value_json + updated_at); returns a statement usable in `runBatch`. */
export function saveProbeConfig(runtime: DbRuntime, config: ProbeConfig): DbStatement {
  return upsertSystemSettingJson(runtime, PROBE_CONFIG_KEY, config);
}

/**
 * Read the alert cooldown map (`{ [alertKey]: lastSentEpochMs }`); corrupt JSON degrades to `{}`.
 */
export async function getAlertCooldownState(runtime: DbRuntime): Promise<AlertCooldownState> {
  const row = await getSystemSetting(runtime, ALERT_COOLDOWN_STATE_KEY);
  if (!row) return {};
  try {
    const parsed = JSON.parse(row.valueJson) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const state: AlertCooldownState = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v)) state[k] = v;
    }
    return state;
  } catch {
    return {};
  }
}

/** Upsert `alert_cooldown_state`; only sent-successfully timestamps are persisted by the caller. */
export function saveAlertCooldownState(runtime: DbRuntime, state: AlertCooldownState): DbStatement {
  return upsertSystemSettingJson(runtime, ALERT_COOLDOWN_STATE_KEY, state);
}

// ---------------------------------------------------------------------------
// V3 orthogonal cleaning & global MCP persisted config
// ---------------------------------------------------------------------------

/** `system_settings.cleaning_config`：全局原地清洗配置（`InPlaceCleaningConfigSchema`）。 */
export const CLEANING_CONFIG_KEY = 'cleaning_config';
/** `system_settings.mcp_config`：全局 MCP 开关、权限域与 `secret_enc` 加密 Token。 */
export const MCP_CONFIG_KEY = 'mcp_config';

export async function getCleaningConfigWithMeta(
  runtime: DbRuntime,
): Promise<{ config: InPlaceCleaningConfig; updatedAt: number | null }> {
  const row = await getSystemSetting(runtime, CLEANING_CONFIG_KEY);
  if (!row) {
    return { config: InPlaceCleaningConfigSchema.parse({}), updatedAt: null };
  }
  try {
    return {
      config: InPlaceCleaningConfigSchema.parse(JSON.parse(row.valueJson) as unknown),
      updatedAt: row.updatedAt,
    };
  } catch {
    return { config: InPlaceCleaningConfigSchema.parse({}), updatedAt: row.updatedAt };
  }
}

export async function getCleaningConfig(runtime: DbRuntime): Promise<InPlaceCleaningConfig> {
  const { config } = await getCleaningConfigWithMeta(runtime);
  return config;
}

export function saveCleaningConfig(
  runtime: DbRuntime,
  config: InPlaceCleaningConfig,
  now = Date.now(),
): DbStatement {
  const validated = InPlaceCleaningConfigSchema.parse(config);
  return upsertSystemSettingJson(runtime, CLEANING_CONFIG_KEY, validated, now);
}

export interface PersistedMcpConfig {
  config: StoredMcpConfig;
  secretEnc: string | null;
  updatedAt: number | null;
}

export async function getMcpConfig(runtime: DbRuntime): Promise<PersistedMcpConfig> {
  const row = await getSystemSetting(runtime, MCP_CONFIG_KEY);
  if (!row) {
    return {
      config: StoredMcpConfigSchema.parse({}),
      secretEnc: null,
      updatedAt: null,
    };
  }
  try {
    return {
      config: StoredMcpConfigSchema.parse(JSON.parse(row.valueJson) as unknown),
      secretEnc: row.secretEnc ?? null,
      updatedAt: row.updatedAt,
    };
  } catch {
    return {
      config: StoredMcpConfigSchema.parse({}),
      secretEnc: row.secretEnc ?? null,
      updatedAt: row.updatedAt,
    };
  }
}

/**
 * Upsert `mcp_config`. When `options.secretEnc` is omitted (`undefined`), any existing
 * `secret_enc` column is preserved on conflict; passing `string | null` overwrites it.
 */
export function saveMcpConfig(
  runtime: DbRuntime,
  config: StoredMcpConfig,
  options?: { secretEnc?: string | null; now?: number },
): DbStatement {
  const validated = StoredMcpConfigSchema.parse(config);
  const now = options?.now ?? Date.now();
  const hasSecretOverride = options !== undefined && 'secretEnc' in options;

  if (hasSecretOverride) {
    return runtime.db
      .insert(systemSettings)
      .values({
        key: MCP_CONFIG_KEY,
        valueJson: JSON.stringify(validated),
        secretEnc: options.secretEnc ?? null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: {
          valueJson: sql`excluded.value_json`,
          secretEnc: sql`excluded.secret_enc`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  }

  return upsertSystemSettingJson(runtime, MCP_CONFIG_KEY, validated, now);
}

function upsertSystemSettingJson(
  runtime: DbRuntime,
  key: string,
  value: unknown,
  now = Date.now(),
): DbStatement {
  return runtime.db
    .insert(systemSettings)
    .values({ key, valueJson: JSON.stringify(value), updatedAt: now })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: {
        valueJson: sql`excluded.value_json`,
        updatedAt: sql`excluded.updated_at`,
      },
    });
}
