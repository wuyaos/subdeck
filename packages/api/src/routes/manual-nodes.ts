import { manualNodes, profiles, type AppBatchItem } from '@subdeck/db';
import { parseSubscription } from '@subdeck/engine';
import { decryptAesGcm, encryptAesGcm, generateUuid } from '@subdeck/shared/crypto';
import {
  CreateManualNodeRequestSchema,
  ImportManualNodesRequestSchema,
  UpdateManualNodeRequestSchema,
  type ManualNodeDto,
  type ProxyNode,
  type ProxyProtocol,
} from '@subdeck/shared/models';
import { asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { ApiError, parseJsonBody } from '../middleware/error';
import { createAuditLogStatement, writeAuditLog } from '../services/audit';
import type { AppDeps, AppHonoEnv } from '../types';
import { parseJsonArray } from '../utils/http';

function toManualNodeDto(row: typeof manualNodes.$inferSelect, config?: ProxyNode): ManualNodeDto {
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

export function createManualNodesRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();

  router.get('/', async (c) => {
    const rows = await deps.dbRuntime.db
      .select()
      .from(manualNodes)
      .orderBy(asc(manualNodes.sortOrder), asc(manualNodes.createdAt));

    return c.json({ items: rows.map((row) => toManualNodeDto(row)) });
  });

  router.post('/import-uri', async (c) => {
    const body = ImportManualNodesRequestSchema.parse(await parseJsonBody(c));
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
      const normalizedConfig: ProxyNode = {
        ...rawNode,
        id,
        meta: {
          sourceId: body.sourceId ?? 'manual',
          sourceName: 'Manual',
          isManual: true,
          detectedRegion: rawNode.meta?.detectedRegion,
          detectedMultiplier: rawNode.meta?.detectedMultiplier,
        },
      };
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
      statements.push(deps.dbRuntime.db.insert(manualNodes).values(rowValues));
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
    return c.json({ items: createdDtos, warnings: parsed.warnings }, 201);
  });

  router.post('/', async (c) => {
    const rawBody = await parseJsonBody(c);
    const body = CreateManualNodeRequestSchema.parse(rawBody);
    const now = Date.now();
    const id = generateUuid();

    const normalizedConfig: ProxyNode = {
      ...body.config,
      id,
      meta: {
        sourceId: body.sourceId ?? 'manual',
        sourceName: 'Manual',
        isManual: true,
        detectedRegion: body.config.meta?.detectedRegion,
        detectedMultiplier: body.config.meta?.detectedMultiplier,
      },
    };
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
      deps.dbRuntime.db.insert(manualNodes).values(rowValues),
      createAuditLogStatement(deps.dbRuntime, {
        category: 'manual_node',
        action: 'create',
        targetId: id,
        level: 'info',
        detail: { name: normalizedConfig.name, protocol: normalizedConfig.protocol },
        createdAt: now,
      }),
    ]);

    return c.json(toManualNodeDto(rowValues, normalizedConfig), 201);
  });

  router.get('/:id', async (c) => {
    const id = c.req.param('id');
    const row = await deps.dbRuntime.db
      .select()
      .from(manualNodes)
      .where(eq(manualNodes.id, id))
      .get();

    if (!row) {
      throw new ApiError(404, 'Manual node not found', 'NOT_FOUND');
    }

    const config = JSON.parse(await decryptAesGcm(row.nodeConfigEnc, deps.appSecret)) as ProxyNode;
    return c.json(toManualNodeDto(row, config));
  });

  router.patch('/:id', async (c) => {
    const id = c.req.param('id');
    const existing = await deps.dbRuntime.db
      .select()
      .from(manualNodes)
      .where(eq(manualNodes.id, id))
      .get();

    if (!existing) {
      throw new ApiError(404, 'Manual node not found', 'NOT_FOUND');
    }

    const body = UpdateManualNodeRequestSchema.parse(await parseJsonBody(c));
    const now = Date.now();
    const existingConfig = JSON.parse(
      await decryptAesGcm(existing.nodeConfigEnc, deps.appSecret),
    ) as ProxyNode;

    const nextSourceId = body.sourceId !== undefined ? body.sourceId : existing.sourceId;
    const nextConfig: ProxyNode = body.config
      ? {
          ...body.config,
          id,
          meta: {
            sourceId: nextSourceId ?? 'manual',
            sourceName: 'Manual',
            isManual: true,
            detectedRegion: body.config.meta?.detectedRegion,
            detectedMultiplier: body.config.meta?.detectedMultiplier,
          },
        }
      : existingConfig;

    const nodeConfigEnc = body.config
      ? await encryptAesGcm(JSON.stringify(nextConfig), deps.appSecret)
      : existing.nodeConfigEnc;

    await deps.dbRuntime.db
      .update(manualNodes)
      .set({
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
      })
      .where(eq(manualNodes.id, id));

    await writeAuditLog(deps.dbRuntime, {
      category: 'manual_node',
      action: 'update',
      targetId: id,
      level: 'info',
      createdAt: now,
    });

    const updated = await deps.dbRuntime.db
      .select()
      .from(manualNodes)
      .where(eq(manualNodes.id, id))
      .get();
    if (!updated) {
      throw new ApiError(404, 'Manual node not found', 'NOT_FOUND');
    }
    return c.json(toManualNodeDto(updated, nextConfig));
  });

  router.delete('/:id', async (c) => {
    const id = c.req.param('id');
    const existing = await deps.dbRuntime.db
      .select()
      .from(manualNodes)
      .where(eq(manualNodes.id, id))
      .get();

    if (!existing) {
      throw new ApiError(404, 'Manual node not found', 'NOT_FOUND');
    }

    const now = Date.now();
    const allProfiles = await deps.dbRuntime.db.select().from(profiles);
    const statements: AppBatchItem[] = [];

    for (const profile of allProfiles) {
      const nodeIds = parseJsonArray<string>(profile.manualNodeIdsJson);
      if (nodeIds.includes(id)) {
        statements.push(
          deps.dbRuntime.db
            .update(profiles)
            .set({
              manualNodeIdsJson: JSON.stringify(nodeIds.filter((nid) => nid !== id)),
              updatedAt: now,
            })
            .where(eq(profiles.id, profile.id)),
        );
      }
    }

    statements.push(
      deps.dbRuntime.db.delete(manualNodes).where(eq(manualNodes.id, id)),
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
    return c.json({ ok: true });
  });

  return router;
}
