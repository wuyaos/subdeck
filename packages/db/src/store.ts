import {
  countAuditLogs,
  createAuditLogStatement,
  listAuditLogs,
  writeAuditLog,
} from './repositories/audit.repo';
import {
  getIpCacheEntry,
  listNodeHealth,
  loadNodeHealthMap,
  upsertIpCache,
  upsertNodeHealth,
  upsertNodeHealthBatch,
} from './repositories/health.repo';
import {
  deleteAllProfiles,
  deleteProfile,
  getProfileById,
  getProfileByTokenHash,
  insertProfile,
  listAllProfiles,
  listProfileIdsByTemplate,
  listProfilesByCreatedAtDesc,
  listProfilesReferencingTemplate,
  listProfileTemplateIds,
  updateProfile,
} from './repositories/profiles.repo';
import {
  deleteAllSystemSettings,
  getAlertCooldownState,
  getProbeConfig,
  getSystemSetting,
  insertSystemSetting,
  listAllSystemSettings,
  saveAlertCooldownState,
  saveProbeConfig,
  updateSystemSetting,
} from './repositories/settings.repo';
import {
  clearCurrentSourceSnapshot,
  deleteAllManualNodes,
  deleteAllSourceSnapshots,
  deleteAllSources,
  deleteManualNode,
  deleteSource,
  getCurrentSourceSnapshot,
  getCurrentSourceSnapshots,
  getEnabledManualNodesByIds,
  getEnabledSourcesByIds,
  getLatestSourceSnapshot,
  getManualNodeById,
  getSourceById,
  getSourcesByIds,
  insertManualNode,
  insertSource,
  insertSourceSnapshot,
  listAllManualNodes,
  listAllSourceSnapshots,
  listAllSources,
  listEnabledManualNodes,
  listEnabledSourceIds,
  listEnabledSubscriptionSourceIds,
  listManualNodes,
  listRecentSourceSnapshots,
  listSources,
  updateManualNode,
  updateSource,
} from './repositories/sources.repo';
import {
  deleteNonBuiltinTemplates,
  deleteTemplate,
  getTemplateById,
  getTemplateIdNameById,
  insertTemplate,
  insertTemplateIfAbsent,
  listAllTemplates,
  listBuiltinTemplates,
  listTemplateIdNames,
  listTemplatesBuiltinFirst,
  updateTemplate,
} from './repositories/templates.repo';
import {
  getSessionUserById,
  getUserById,
  getUserByUsername,
  hasAnyUser,
  insertUser,
  updateUser,
} from './repositories/users.repo';
import type { DbRuntime } from './types';

/** Every repository function takes the runtime first, then its own arguments. */
type RepoFn = (runtime: DbRuntime, ...args: never[]) => unknown;

type Bound<F> = F extends (runtime: DbRuntime, ...args: infer A) => infer R
  ? (...args: A) => R
  : never;

/** A repository with `runtime` pre-applied: `store.sources.listSources()`. */
export type BoundRepo<T extends Record<string, RepoFn>> = {
  readonly [K in keyof T]: Bound<T[K]>;
};

type UnboundFn = (runtime: DbRuntime, ...args: unknown[]) => unknown;

/**
 * Binds every `(runtime, ...args)` function in `repo` to `runtime`. Pure helpers (no
 * `runtime` parameter) must stay out of `repo` or they would receive the runtime as their first argument.
 */
export function bindRepo<T extends Record<string, RepoFn>>(
  runtime: DbRuntime,
  repo: T,
): BoundRepo<T> {
  const bound: Record<string, (...args: unknown[]) => unknown> = {};
  for (const [key, fn] of Object.entries(repo) as Array<[string, UnboundFn]>) {
    bound[key] = (...args) => fn(runtime, ...args);
  }
  return bound as BoundRepo<T>;
}

export const auditRepo = { countAuditLogs, createAuditLogStatement, listAuditLogs, writeAuditLog };
export const healthRepo = {
  getIpCacheEntry,
  listNodeHealth,
  loadNodeHealthMap,
  upsertIpCache,
  upsertNodeHealth,
  upsertNodeHealthBatch,
};
export const profilesRepo = {
  deleteAllProfiles,
  deleteProfile,
  getProfileByTokenHash,
  getProfileById,
  insertProfile,
  listAllProfiles,
  listProfileTemplateIds,
  listProfileIdsByTemplate,
  listProfilesByCreatedAtDesc,
  listProfilesReferencingTemplate,
  updateProfile,
};
export const settingsRepo = {
  deleteAllSystemSettings,
  getAlertCooldownState,
  getProbeConfig,
  getSystemSetting,
  insertSystemSetting,
  listAllSystemSettings,
  saveAlertCooldownState,
  saveProbeConfig,
  updateSystemSetting,
};
export const sourcesRepo = {
  clearCurrentSourceSnapshot,
  deleteAllManualNodes,
  deleteAllSourceSnapshots,
  deleteAllSources,
  deleteManualNode,
  deleteSource,
  getCurrentSourceSnapshot,
  getCurrentSourceSnapshots,
  getEnabledManualNodesByIds,
  getEnabledSourcesByIds,
  getLatestSourceSnapshot,
  getManualNodeById,
  getSourceById,
  getSourcesByIds,
  insertManualNode,
  insertSource,
  insertSourceSnapshot,
  listAllManualNodes,
  listAllSourceSnapshots,
  listAllSources,
  listEnabledManualNodes,
  listEnabledSourceIds,
  listEnabledSubscriptionSourceIds,
  listManualNodes,
  listRecentSourceSnapshots,
  listSources,
  updateManualNode,
  updateSource,
};
export const templatesRepo = {
  deleteNonBuiltinTemplates,
  deleteTemplate,
  getTemplateById,
  getTemplateIdNameById,
  insertTemplate,
  insertTemplateIfAbsent,
  listAllTemplates,
  listBuiltinTemplates,
  listTemplateIdNames,
  listTemplatesBuiltinFirst,
  updateTemplate,
};
export const usersRepo = {
  getSessionUserById,
  getUserById,
  getUserByUsername,
  hasAnyUser,
  insertUser,
  updateUser,
};

/**
 * Aggregate-grouped facade over the repositories. Upper layers depend on this single
 * object instead of reaching into `runtime.db` directly, while every write stays usable
 * both `await`ed and inside `runtime.runBatch()`.
 */
export class SubDeckStore {
  readonly runtime: DbRuntime;
  readonly audit: BoundRepo<typeof auditRepo>;
  readonly health: BoundRepo<typeof healthRepo>;
  readonly profiles: BoundRepo<typeof profilesRepo>;
  readonly settings: BoundRepo<typeof settingsRepo>;
  readonly sources: BoundRepo<typeof sourcesRepo>;
  readonly templates: BoundRepo<typeof templatesRepo>;
  readonly users: BoundRepo<typeof usersRepo>;

  constructor(runtime: DbRuntime) {
    this.runtime = runtime;
    this.audit = bindRepo(runtime, auditRepo);
    this.health = bindRepo(runtime, healthRepo);
    this.profiles = bindRepo(runtime, profilesRepo);
    this.settings = bindRepo(runtime, settingsRepo);
    this.sources = bindRepo(runtime, sourcesRepo);
    this.templates = bindRepo(runtime, templatesRepo);
    this.users = bindRepo(runtime, usersRepo);
  }
}

export function createSubDeckStore(runtime: DbRuntime): SubDeckStore {
  return new SubDeckStore(runtime);
}
