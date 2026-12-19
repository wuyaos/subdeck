import type { NodePoolRow } from '@subdeck/db';
import type { CreateNodePoolRequest, NodePoolDto, UpdateNodePoolRequest } from '@subdeck/shared';
import { generateUuid } from '@subdeck/shared/crypto';
import { ApiError } from '../middleware/error';
import type { AppDeps } from '../types';
import { parseJsonArray } from '../utils/http';
import { writeAuditLog } from './audit';
import { resolveStore } from './store';

export function toNodePoolDto(row: NodePoolRow): NodePoolDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    sourceIds: parseJsonArray<string>(row.sourceIdsJson),
    includeAllManualNodes: row.includeAllManualNodes === 1,
    manualNodeIds: parseJsonArray<string>(row.manualNodeIdsJson),
    onlyQuality: row.onlyQuality === 1,
    regions: parseJsonArray<string>(row.regionsJson),
    excludeRegions: parseJsonArray<string>(row.excludeRegionsJson),
    chainRole: (row.chainRole as NodePoolDto['chainRole']) || 'normal',
    autoChainMatch: row.autoChainMatch === 1,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listNodePools(deps: AppDeps): Promise<{ items: NodePoolDto[] }> {
  const rows = await resolveStore(deps).pools.listNodePools();
  return { items: rows.map(toNodePoolDto) };
}

export async function getNodePool(deps: AppDeps, id: string): Promise<NodePoolDto> {
  const row = await resolveStore(deps).pools.getNodePoolById(id);
  if (!row) {
    throw new ApiError(404, 'Node pool not found', 'NOT_FOUND');
  }
  return toNodePoolDto(row);
}

export async function createNodePool(
  deps: AppDeps,
  body: CreateNodePoolRequest,
): Promise<NodePoolDto> {
  const store = resolveStore(deps);
  const now = Date.now();
  const id = generateUuid();
  const values = {
    id,
    name: body.name,
    description: body.description,
    sourceIdsJson: JSON.stringify(body.sourceIds),
    includeAllManualNodes: body.includeAllManualNodes ? 1 : 0,
    manualNodeIdsJson: JSON.stringify(body.manualNodeIds),
    onlyQuality: body.onlyQuality ? 1 : 0,
    regionsJson: JSON.stringify(body.regions),
    excludeRegionsJson: JSON.stringify(body.excludeRegions),
    chainRole: body.chainRole ?? 'normal',
    autoChainMatch: body.autoChainMatch ? 1 : 0,
    sortOrder: body.sortOrder,
    createdAt: now,
    updatedAt: now,
  };
  await store.pools.insertNodePool(values);
  await writeAuditLog(deps.dbRuntime, {
    category: 'system',
    action: 'pool.create',
    targetId: id,
    level: 'info',
    detail: { name: body.name, onlyQuality: body.onlyQuality },
    createdAt: now,
  });
  return toNodePoolDto(values);
}

export async function updateNodePool(
  deps: AppDeps,
  id: string,
  body: UpdateNodePoolRequest,
): Promise<NodePoolDto> {
  const store = resolveStore(deps);
  const existing = await store.pools.getNodePoolById(id);
  if (!existing) {
    throw new ApiError(404, 'Node pool not found', 'NOT_FOUND');
  }
  const now = Date.now();
  await store.pools.updateNodePool(id, {
    ...(body.name !== undefined ? { name: body.name } : {}),
    ...(body.description !== undefined ? { description: body.description } : {}),
    ...(body.sourceIds !== undefined ? { sourceIdsJson: JSON.stringify(body.sourceIds) } : {}),
    ...(body.includeAllManualNodes !== undefined
      ? { includeAllManualNodes: body.includeAllManualNodes ? 1 : 0 }
      : {}),
    ...(body.chainRole !== undefined ? { chainRole: body.chainRole } : {}),
    ...(body.autoChainMatch !== undefined ? { autoChainMatch: body.autoChainMatch ? 1 : 0 } : {}),
    ...(body.manualNodeIds !== undefined
      ? { manualNodeIdsJson: JSON.stringify(body.manualNodeIds) }
      : {}),
    ...(body.onlyQuality !== undefined ? { onlyQuality: body.onlyQuality ? 1 : 0 } : {}),
    ...(body.regions !== undefined ? { regionsJson: JSON.stringify(body.regions) } : {}),
    ...(body.excludeRegions !== undefined
      ? { excludeRegionsJson: JSON.stringify(body.excludeRegions) }
      : {}),
    ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
    updatedAt: now,
  });
  await writeAuditLog(deps.dbRuntime, {
    category: 'system',
    action: 'pool.update',
    targetId: id,
    level: 'info',
    detail: { name: body.name ?? existing.name },
    createdAt: now,
  });
  const updated = await store.pools.getNodePoolById(id);
  if (!updated) throw new ApiError(404, 'Node pool not found', 'NOT_FOUND');
  return toNodePoolDto(updated);
}

export async function deleteNodePool(
  deps: AppDeps,
  id: string,
): Promise<{ ok: true; detachedProfiles: number }> {
  const store = resolveStore(deps);
  const existing = await store.pools.getNodePoolById(id);
  if (!existing) {
    throw new ApiError(404, 'Node pool not found', 'NOT_FOUND');
  }
  const referencing = await store.profiles.listProfilesReferencingPool(id);
  if (referencing.length) {
    throw new ApiError(
      409,
      `请先在多端输出中重新绑定以下终端：${referencing.map((p) => p.name).join('、')}`,
      'POOL_IN_USE',
    );
  }

  const deleted = await store.pools.deleteNodePoolIfUnreferenced(id);
  if (deleted.length === 0) {
    const concurrentRefs = await store.profiles.listProfilesReferencingPool(id);
    if (concurrentRefs.length > 0) {
      throw new ApiError(
        409,
        `请先在多端输出中重新绑定以下终端：${concurrentRefs.map((p) => p.name).join('、')}`,
        'POOL_IN_USE',
      );
    }
    throw new ApiError(404, 'Node pool not found', 'NOT_FOUND');
  }

  const now = Date.now();
  await store.audit.createAuditLogStatement({
    category: 'system',
    action: 'pool.delete',
    targetId: id,
    level: 'info',
    detail: {
      name: existing.name,
      detachedProfiles: [],
    },
    createdAt: now,
  });

  return { ok: true, detachedProfiles: 0 };
}
