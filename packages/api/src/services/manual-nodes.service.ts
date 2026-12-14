import type { AppBatchItem, ManualNodeRow, SubDeckStore } from '@subdeck/db';
import { parseSubscription } from '@subdeck/engine';
import { decryptAesGcm, encryptAesGcm, generateUuid } from '@subdeck/shared/crypto';
import type {
  CreateManualNodeRequest,
  ImportManualNodesRequest,
  ManualNodeDto,
  ProxyNode,
  ProxyProtocol,
  UpdateManualNodeRequest,
} from '@subdeck/shared/models';
import { ApiError } from '../middleware/error';
import type { AppDeps } from '../types';
import { parseJsonArray } from '../utils/http';
import { createAuditLogStatement, writeAuditLog } from './audit';
import { resolveStore } from './store';

function toManualNodeDto(row: ManualNodeRow, config?: ProxyNode): ManualNodeDto {
  return {
    id: row.id,
    sourceId: row.sourceId,
    name: row.name,
    protocol: row.protocol as ProxyProtocol,
    server: row.server,
    port: row.port,
    tags: parseJsonArray<string>(row.tagsJson),
    enabled: row.enabled === 1,
    sortOrder: row.sortOrder,
    ...(config ? { config } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function normalizeManualConfig(
  rawNode: ProxyNode,
  id: string,
  sourceId: string | null | undefined,
): ProxyNode {
  return {
    ...rawNode,
    id,
    meta: {
      sourceId: sourceId ?? 'manual',
      sourceName: 'Manual',
      isManual: true,
      detectedRegion: rawNode.meta?.detectedRegion,
      detectedMultiplier: rawNode.meta?.detectedMultiplier,
    },
  };
}

export async function listManualNodes(deps: AppDeps): Promise<{ items: ManualNodeDto[] }> {
  const store = resolveStore(deps);
  const rows = await store.sources.listManualNodes();
  return { items: rows.map((row) => toManualNodeDto(row)) };
}

export async function importManualNodesFromUri(
  deps: AppDeps,
  body: ImportManualNodesRequest,
): Promise<{ items: ManualNodeDto[]; warnings: string[] }> {
  const store = resolveStore(deps);
  const parsed = parseSubscription(body.input, {
    sourceId: body.sourceId ?? 'manual',
    sourceName: 'Manual',
    isManual: true,
  });

  if (parsed.nodes.length === 0) {
    throw new ApiError(
      400,
      'No valid proxy nodes found in the provided input.',
      'NO_NODES_PARSED',
      { warnings: parsed.warnings },
    );
  }

  const now = Date.now();
  const statements: AppBatchItem[] = [];
  const createdDtos: ManualNodeDto[] = [];

  for (let i = 0; i < parsed.nodes.length; i++) {
    const rawNode = parsed.nodes[i];
    if (!rawNode) continue;
    const id = generateUuid();
    const normalizedConfig = normalizeManualConfig(rawNode, id, body.sourceId);
    const nodeConfigEnc = await encryptAesGcm(JSON.stringify(normalizedConfig), deps.appSecret);
    const rowValues = {
      id,
      sourceId: body.sourceId ?? null,
      name: normalizedConfig.name,
      protocol: normalizedConfig.protocol,
      server: normalizedConfig.server,
      port: normalizedConfig.port,
      nodeConfigEnc,
      tagsJson: JSON.stringify(body.tags),
      enabled: body.enabled ? 1 : 0,
      sortOrder: i,
      createdAt: now,
      updatedAt: now,
    };
    statements.push(store.sources.insertManualNode(rowValues));
    createdDtos.push(toManualNodeDto(rowValues, normalizedConfig));
  }

  statements.push(
    createAuditLogStatement(deps.dbRuntime, {
      category: 'manual_node',
      action: 'import_uri',
      level: 'info',
      detail: { count: createdDtos.length, format: parsed.format },
      createdAt: now,
    }),
  );

  await deps.dbRuntime.runBatch(statements);
  return { items: createdDtos, warnings: parsed.warnings };
}

export async function createManualNode(
  deps: AppDeps,
  body: CreateManualNodeRequest,
): Promise<ManualNodeDto> {
  const store = resolveStore(deps);
  const now = Date.now();
  const id = generateUuid();

  const normalizedConfig = normalizeManualConfig(body.config, id, body.sourceId);
  const nodeConfigEnc = await encryptAesGcm(JSON.stringify(normalizedConfig), deps.appSecret);

  const rowValues = {
    id,
    sourceId: body.sourceId ?? null,
    name: normalizedConfig.name,
    protocol: normalizedConfig.protocol,
    server: normalizedConfig.server,
    port: normalizedConfig.port,
    nodeConfigEnc,
    tagsJson: JSON.stringify(body.tags),
    enabled: body.enabled ? 1 : 0,
    sortOrder: body.sortOrder,
    createdAt: now,
    updatedAt: now,
  };

  await deps.dbRuntime.runBatch([
    store.sources.insertManualNode(rowValues),
    createAuditLogStatement(deps.dbRuntime, {
      category: 'manual_node',
      action: 'create',
      targetId: id,
      level: 'info',
      detail: { name: normalizedConfig.name, protocol: normalizedConfig.protocol },
      createdAt: now,
    }),
  ]);

  return toManualNodeDto(rowValues, normalizedConfig);
}

export async function getManualNode(deps: AppDeps, id: string): Promise<ManualNodeDto> {
  const store = resolveStore(deps);
  const row = await store.sources.getManualNodeById(id);

  if (!row) {
    throw new ApiError(404, 'Manual node not found', 'NOT_FOUND');
  }

  const config = JSON.parse(await decryptAesGcm(row.nodeConfigEnc, deps.appSecret)) as ProxyNode;
  return toManualNodeDto(row, config);
}

export async function updateManualNode(
  deps: AppDeps,
  id: string,
  body: UpdateManualNodeRequest,
): Promise<ManualNodeDto> {
  const store = resolveStore(deps);
  const existing = await store.sources.getManualNodeById(id);

  if (!existing) {
    throw new ApiError(404, 'Manual node not found', 'NOT_FOUND');
  }

  const now = Date.now();
  const existingConfig = JSON.parse(
    await decryptAesGcm(existing.nodeConfigEnc, deps.appSecret),
  ) as ProxyNode;

  const nextSourceId = body.sourceId !== undefined ? body.sourceId : existing.sourceId;
  const nextConfig: ProxyNode = body.config
    ? normalizeManualConfig(body.config, id, nextSourceId)
    : existingConfig;

  const nodeConfigEnc = body.config
    ? await encryptAesGcm(JSON.stringify(nextConfig), deps.appSecret)
    : existing.nodeConfigEnc;

  await store.sources.updateManualNode(id, {
    sourceId: nextSourceId,
    name: nextConfig.name,
    protocol: nextConfig.protocol,
    server: nextConfig.server,
    port: nextConfig.port,
    nodeConfigEnc,
    tagsJson: body.tags !== undefined ? JSON.stringify(body.tags) : existing.tagsJson,
    enabled: body.enabled !== undefined ? (body.enabled ? 1 : 0) : existing.enabled,
    sortOrder: body.sortOrder ?? existing.sortOrder,
    updatedAt: now,
  });

  await writeAuditLog(deps.dbRuntime, {
    category: 'manual_node',
    action: 'update',
    targetId: id,
    level: 'info',
    createdAt: now,
  });

  const updated = await store.sources.getManualNodeById(id);
  if (!updated) {
    throw new ApiError(404, 'Manual node not found', 'NOT_FOUND');
  }
  return toManualNodeDto(updated, nextConfig);
}

export async function deleteManualNode(deps: AppDeps, id: string): Promise<{ ok: true }> {
  const store: SubDeckStore = resolveStore(deps);
  const existing = await store.sources.getManualNodeById(id);

  if (!existing) {
    throw new ApiError(404, 'Manual node not found', 'NOT_FOUND');
  }

  const now = Date.now();
  const allProfiles = await store.profiles.listAllProfiles();
  const statements: AppBatchItem[] = [];

  for (const profile of allProfiles) {
    const nodeIds = parseJsonArray<string>(profile.manualNodeIdsJson);
    if (nodeIds.includes(id)) {
      statements.push(
        store.profiles.updateProfile(profile.id, {
          manualNodeIdsJson: JSON.stringify(nodeIds.filter((nid) => nid !== id)),
          updatedAt: now,
        }),
      );
    }
  }

  statements.push(
    store.sources.deleteManualNode(id),
    createAuditLogStatement(deps.dbRuntime, {
      category: 'manual_node',
      action: 'delete',
      targetId: id,
      level: 'info',
      detail: { name: existing.name },
      createdAt: now,
    }),
  );

  await deps.dbRuntime.runBatch(statements);
  return { ok: true };
}
