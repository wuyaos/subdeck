import { eq } from 'drizzle-orm';
import { systemSettings } from '../schema';
import type { DbRuntime, DbStatement } from '../types';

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
