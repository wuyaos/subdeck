import type { ProfileRow } from '@subdeck/db';
import type { PlatformRole } from '@subdeck/shared';
import {
  decryptAesGcm,
  encryptAesGcm,
  generateRandomToken,
  generateUuid,
  sha256Hex,
} from '@subdeck/shared/crypto';
import {
  type CreateProfileRequest,
  type ProfileDetailDto,
  type ProfileSummaryDto,
  type ProfileTarget,
  type QueryOverrides,
  TargetFormatSchema,
  type UpdateProfileRequest,
} from '@subdeck/shared/models';
import { ApiError } from '../middleware/error';
import type { AppDeps } from '../types';
import { parseJsonArray, parseJsonObject } from '../utils/http';
import { writeAuditLog } from './audit';
import { resolveStore } from './store';

function buildProfileUrls(token: string, baseUrl: string): Record<string, string> {
  const urls: Record<string, string> = {
    auto: `${baseUrl}/sub/${token}`,
  };
  for (const target of TargetFormatSchema.options) {
    urls[target] = `${baseUrl}/sub/${token}?target=${target}`;
  }
  return urls;
}

function toProfileSummary(
  row: ProfileRow,
  templateName?: string,
  poolName?: string,
): ProfileSummaryDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    templateId: row.templateId,
    ...(templateName !== undefined ? { templateName } : {}),
    poolId: row.poolId ?? null,
    ...(poolName !== undefined ? { poolName } : {}),
    sourceIds: parseJsonArray<string>(row.sourceIdsJson),
    includeAllManualNodes: row.includeAllManualNodes === 1,
    manualNodeIds: parseJsonArray<string>(row.manualNodeIdsJson),
    tokenPrefix: row.tokenPrefix,
    defaultTarget: row.defaultTarget as ProfileTarget,
    defaultPlatform: (row.defaultPlatform as PlatformRole) ?? 'auto',
    queryOverrides: parseJsonObject<QueryOverrides>(row.queryOverridesJson, {}),
    enabled: row.enabled === 1,
    autoSyncOnFetch: row.autoSyncOnFetch === 1,
    accessCount: row.accessCount,
    lastAccessAt: row.lastAccessAt,
    lastAccessUa: row.lastAccessUa,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function toProfileDetail(
  deps: AppDeps,
  row: ProfileRow,
  baseUrl: string,
  templateName?: string,
  poolName?: string,
): Promise<ProfileDetailDto> {
  const token = await decryptAesGcm(row.tokenEnc, deps.appSecret);
  return {
    ...toProfileSummary(row, templateName, poolName),
    token,
    urls: buildProfileUrls(token, baseUrl),
  };
}

export async function listProfiles(deps: AppDeps): Promise<{ items: ProfileSummaryDto[] }> {
  const store = resolveStore(deps);
  const [profileRows, templateRows, poolRows] = await Promise.all([
    store.profiles.listProfilesByCreatedAtDesc(),
    store.templates.listTemplateIdNames(),
    store.pools.listNodePools(),
  ]);

  const tplNames = new Map(templateRows.map((t) => [t.id, t.name]));
  const poolNames = new Map(poolRows.map((p) => [p.id, p.name]));
  return {
    items: profileRows.map((row) =>
      toProfileSummary(
        row,
        tplNames.get(row.templateId),
        row.poolId ? poolNames.get(row.poolId) : undefined,
      ),
    ),
  };
}

export async function createProfile(
  deps: AppDeps,
  body: CreateProfileRequest,
  baseUrl: string,
): Promise<ProfileDetailDto> {
  const store = resolveStore(deps);
  const tpl = await store.templates.getTemplateIdNameById(body.templateId);
  if (!tpl) {
    throw new ApiError(400, 'Referenced template does not exist.', 'TEMPLATE_NOT_FOUND');
  }
  let poolName: string | undefined;
  if (body.poolId) {
    const pool = await store.pools.getNodePoolById(body.poolId);
    if (!pool) {
      throw new ApiError(400, 'Referenced node pool does not exist.', 'POOL_NOT_FOUND');
    }
    poolName = pool.name;
  }

  const now = Date.now();
  const id = generateUuid();
  const token = generateRandomToken(32);
  const tokenHash = await sha256Hex(token);
  const tokenEnc = await encryptAesGcm(token, deps.appSecret);
  const tokenPrefix = token.slice(0, 8);

  const rowValues = {
    id,
    name: body.name,
    description: body.description,
    templateId: body.templateId,
    poolId: body.poolId ?? null,
    sourceIdsJson: JSON.stringify(body.sourceIds),
    includeAllManualNodes: body.includeAllManualNodes ? 1 : 0,
    manualNodeIdsJson: JSON.stringify(body.manualNodeIds),
    tokenHash,
    tokenEnc,
    tokenPrefix,
    defaultTarget: body.defaultTarget,
    defaultPlatform: body.defaultPlatform ?? 'auto',
    queryOverridesJson: JSON.stringify(body.queryOverrides),
    enabled: body.enabled ? 1 : 0,
    autoSyncOnFetch: body.autoSyncOnFetch ? 1 : 0,
    accessCount: 0,
    lastAccessAt: null,
    lastAccessUa: null,
    createdAt: now,
    updatedAt: now,
  };

  await store.profiles.insertProfile(rowValues);
  await writeAuditLog(deps.dbRuntime, {
    category: 'profile',
    action: 'create',
    targetId: id,
    level: 'info',
    detail: { name: body.name, templateId: body.templateId },
    createdAt: now,
  });

  return toProfileDetail(deps, rowValues, baseUrl, tpl.name, poolName);
}

export async function getProfileDetail(
  deps: AppDeps,
  id: string,
  baseUrl: string,
): Promise<ProfileDetailDto> {
  const store = resolveStore(deps);
  const row = await store.profiles.getProfileById(id);
  if (!row) {
    throw new ApiError(404, 'Profile not found', 'NOT_FOUND');
  }

  const [tpl, pool] = await Promise.all([
    store.templates.getTemplateIdNameById(row.templateId),
    row.poolId ? store.pools.getNodePoolById(row.poolId) : Promise.resolve(undefined),
  ]);
  return toProfileDetail(deps, row, baseUrl, tpl?.name, pool?.name);
}

export async function updateProfile(
  deps: AppDeps,
  id: string,
  body: UpdateProfileRequest,
  baseUrl: string,
): Promise<ProfileDetailDto> {
  const store = resolveStore(deps);
  const existing = await store.profiles.getProfileById(id);
  if (!existing) {
    throw new ApiError(404, 'Profile not found', 'NOT_FOUND');
  }

  const nextTemplateId = body.templateId ?? existing.templateId;
  const tpl = await store.templates.getTemplateIdNameById(nextTemplateId);
  if (!tpl) {
    throw new ApiError(400, 'Referenced template does not exist.', 'TEMPLATE_NOT_FOUND');
  }

  if (body.poolId !== undefined && body.poolId !== null) {
    const pool = await store.pools.getNodePoolById(body.poolId);
    if (!pool) {
      throw new ApiError(400, 'Referenced node pool does not exist.', 'POOL_NOT_FOUND');
    }
  }

  const now = Date.now();
  await store.profiles.updateProfile(id, {
    ...(body.poolId !== undefined ? { poolId: body.poolId } : {}),
    name: body.name ?? existing.name,
    description: body.description ?? existing.description,
    templateId: nextTemplateId,
    sourceIdsJson:
      body.sourceIds !== undefined ? JSON.stringify(body.sourceIds) : existing.sourceIdsJson,
    includeAllManualNodes:
      body.includeAllManualNodes !== undefined
        ? body.includeAllManualNodes
          ? 1
          : 0
        : existing.includeAllManualNodes,
    manualNodeIdsJson:
      body.manualNodeIds !== undefined
        ? JSON.stringify(body.manualNodeIds)
        : existing.manualNodeIdsJson,
    defaultTarget: body.defaultTarget ?? existing.defaultTarget,
    defaultPlatform: body.defaultPlatform ?? existing.defaultPlatform,
    queryOverridesJson:
      body.queryOverrides !== undefined
        ? JSON.stringify(body.queryOverrides)
        : existing.queryOverridesJson,
    enabled: body.enabled !== undefined ? (body.enabled ? 1 : 0) : existing.enabled,
    autoSyncOnFetch:
      body.autoSyncOnFetch !== undefined
        ? body.autoSyncOnFetch
          ? 1
          : 0
        : existing.autoSyncOnFetch,
    updatedAt: now,
  });

  await writeAuditLog(deps.dbRuntime, {
    category: 'profile',
    action: 'update',
    targetId: id,
    level: 'info',
    createdAt: now,
  });

  const updated = await store.profiles.getProfileById(id);
  if (!updated) throw new ApiError(404, 'Profile not found', 'NOT_FOUND');

  const poolRow = updated.poolId ? await store.pools.getNodePoolById(updated.poolId) : undefined;
  return toProfileDetail(deps, updated, baseUrl, tpl.name, poolRow?.name);
}

export async function rotateProfileToken(
  deps: AppDeps,
  id: string,
  baseUrl: string,
): Promise<ProfileDetailDto> {
  const store = resolveStore(deps);
  const existing = await store.profiles.getProfileById(id);
  if (!existing) {
    throw new ApiError(404, 'Profile not found', 'NOT_FOUND');
  }

  const now = Date.now();
  const token = generateRandomToken(32);
  const tokenHash = await sha256Hex(token);
  const tokenEnc = await encryptAesGcm(token, deps.appSecret);
  const tokenPrefix = token.slice(0, 8);

  await store.profiles.updateProfile(id, {
    tokenHash,
    tokenEnc,
    tokenPrefix,
    updatedAt: now,
  });

  await writeAuditLog(deps.dbRuntime, {
    category: 'profile',
    action: 'rotate_token',
    targetId: id,
    level: 'warn',
    createdAt: now,
  });

  const updated = await store.profiles.getProfileById(id);
  if (!updated) throw new ApiError(404, 'Profile not found', 'NOT_FOUND');

  const [tpl, pool] = await Promise.all([
    store.templates.getTemplateIdNameById(updated.templateId),
    updated.poolId ? store.pools.getNodePoolById(updated.poolId) : Promise.resolve(undefined),
  ]);
  return toProfileDetail(deps, updated, baseUrl, tpl?.name, pool?.name);
}

export async function deleteProfile(deps: AppDeps, id: string): Promise<{ ok: true }> {
  const store = resolveStore(deps);
  const existing = await store.profiles.getProfileById(id);
  if (!existing) {
    throw new ApiError(404, 'Profile not found', 'NOT_FOUND');
  }

  await store.profiles.deleteProfile(id);
  await writeAuditLog(deps.dbRuntime, {
    category: 'profile',
    action: 'delete',
    targetId: id,
    level: 'info',
    detail: { name: existing.name },
  });

  return { ok: true };
}
