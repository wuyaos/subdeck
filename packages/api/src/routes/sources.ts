import { profiles, sourceSnapshots, sources, type AppBatchItem } from '@subdeck/db';
import { parseSubscriptionName } from '@subdeck/engine';
import { decryptAesGcm, encryptAesGcm, generateUuid, sha256Hex } from '@subdeck/shared/crypto';
import {
  CreateSourceRequestSchema,
  ProbeSourceRequestSchema,
  UpdateSourceRequestSchema,
  type ProxyNode,
  type RawFormat,
  type SnapshotMetaDto,
  type SourceDetailDto,
  type SourceKind,
  type SourceStatus,
  type SourceSummaryDto,
} from '@subdeck/shared/models';
import { asc, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { ApiError, parseJsonBody } from '../middleware/error';
import { createAuditLogStatement, writeAuditLog } from '../services/audit';
import { probeSubscriptionSource, syncAllEnabledSources, syncSource } from '../services/fetcher';
import type { AppDeps, AppHonoEnv } from '../types';
import { parseJsonArray, redactProxyNode } from '../utils/http';

function toSourceSummary(row: typeof sources.$inferSelect): SourceSummaryDto {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as SourceKind,
    hasUrl: Boolean(row.urlEnc),
    customUserAgent: row.customUserAgent,
    useUpstreamProxy: row.useUpstreamProxy === 1,
    hasUpstreamProxyOverride: Boolean(row.upstreamProxyOverrideEnc),
    enabled: row.enabled === 1,
    sortOrder: row.sortOrder,
    prefixTag: row.prefixTag,
    syncIntervalMin: row.syncIntervalMin,
    lastSyncAt: row.lastSyncAt,
    lastSuccessAt: row.lastSuccessAt,
    lastStatus: row.lastStatus as SourceStatus,
    lastError: row.lastError,
    lastHttpStatus: row.lastHttpStatus,
    userinfo: {
      upload: row.userinfoUpload,
      download: row.userinfoDownload,
      total: row.userinfoTotal,
      expire: row.userinfoExpire,
    },
    nodeCount: row.nodeCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function toSourceDetail(
  deps: AppDeps,
  row: typeof sources.$inferSelect,
): Promise<SourceDetailDto> {
  const snapRows = await deps.dbRuntime.db
    .select()
    .from(sourceSnapshots)
    .where(eq(sourceSnapshots.sourceId, row.id))
    .orderBy(desc(sourceSnapshots.fetchedAt))
    .limit(10);

  const snapshots: SnapshotMetaDto[] = snapRows.map((snap) => ({
    id: snap.id,
    sourceId: snap.sourceId,
    isCurrent: snap.isCurrent === 1,
    rawFormat: snap.rawFormat as RawFormat,
    contentHash: snap.contentHash,
    nodeCount: snap.nodeCount,
    parseWarnings: parseJsonArray<string>(snap.parseWarningsJson),
    fetchedAt: snap.fetchedAt,
  }));

  return {
    ...toSourceSummary(row),
    url: row.urlEnc ? await decryptAesGcm(row.urlEnc, deps.appSecret) : null,
    upstreamProxyOverride: row.upstreamProxyOverrideEnc
      ? await decryptAesGcm(row.upstreamProxyOverrideEnc, deps.appSecret)
      : null,
    snapshots,
  };
}

export function createSourcesRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();

  router.get('/', async (c) => {
    const rows = await deps.dbRuntime.db
      .select()
      .from(sources)
      .orderBy(asc(sources.sortOrder), asc(sources.createdAt));

    return c.json({ items: rows.map(toSourceSummary) });
  });

  router.post('/probe', async (c) => {
    const body = ProbeSourceRequestSchema.parse(await parseJsonBody(c));
    let upstreamProxyOverride = body.upstreamProxyOverride ?? null;
    if (!upstreamProxyOverride && body.useUpstreamProxy) {
      upstreamProxyOverride = null;
    }
    try {
      const result = await probeSubscriptionSource(deps, {
        ...body,
        upstreamProxyOverride,
      });
      return c.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '探测订阅失败';
      throw new ApiError(400, msg, 'PROBE_FAILED');
    }
  });

  router.post('/', async (c) => {
    const rawBody = await parseJsonBody(c);
    const body = CreateSourceRequestSchema.parse(rawBody);
    const hasExplicitSyncInterval =
      Boolean(rawBody && typeof rawBody === 'object' && 'syncIntervalMin' in rawBody && rawBody.syncIntervalMin !== undefined);

    if (body.kind === 'subscription' && !body.url) {
      throw new ApiError(400, 'Subscription source requires a URL.', 'URL_REQUIRED');
    }

    let resolvedName = body.name.trim();
    let syncIntervalMin = body.syncIntervalMin;

    if (!resolvedName && body.kind === 'manual_collection') {
      throw new ApiError(400, 'Manual collection requires a name.', 'NAME_REQUIRED');
    }

    if (!resolvedName && body.kind === 'subscription' && body.url) {
      try {
        const probed = await probeSubscriptionSource(
          deps,
          {
            url: body.url,
            customUserAgent: body.customUserAgent ?? null,
            useUpstreamProxy: body.useUpstreamProxy,
            upstreamProxyOverride: body.upstreamProxyOverride ?? null,
          },
          10_000,
        );
        resolvedName = probed.name;
        if (!hasExplicitSyncInterval && probed.updateIntervalHours) {
          syncIntervalMin = Math.min(43200, Math.max(5, probed.updateIntervalHours * 60));
        }
      } catch {
        resolvedName = parseSubscriptionName({}, body.url).name || '新订阅';
      }
    }

    const now = Date.now();
    const id = generateUuid();
    const urlEnc = body.url ? await encryptAesGcm(body.url, deps.appSecret) : null;
    const urlHash = body.url ? await sha256Hex(body.url) : null;
    const upstreamProxyOverrideEnc = body.upstreamProxyOverride
      ? await encryptAesGcm(body.upstreamProxyOverride, deps.appSecret)
      : null;

    await deps.dbRuntime.runBatch([
      deps.dbRuntime.db.insert(sources).values({
        id,
        name: resolvedName,
        kind: body.kind,
        urlEnc,
        urlHash,
        customUserAgent: body.customUserAgent ?? null,
        useUpstreamProxy: body.useUpstreamProxy ? 1 : 0,
        upstreamProxyOverrideEnc,
        enabled: body.enabled ? 1 : 0,
        sortOrder: body.sortOrder,
        prefixTag: body.prefixTag ?? null,
        syncIntervalMin,
        lastStatus: 'never',
        nodeCount: 0,
        createdAt: now,
        updatedAt: now,
      }),
      createAuditLogStatement(deps.dbRuntime, {
        category: 'source',
        action: 'create',
        targetId: id,
        level: 'info',
        detail: { name: resolvedName, kind: body.kind },
        createdAt: now,
      }),
    ]);

    if (body.kind === 'subscription' && body.enabled) {
      await syncSource(deps, id, { timeoutMs: 12_000 });
    }

    const created = await deps.dbRuntime.db
      .select()
      .from(sources)
      .where(eq(sources.id, id))
      .get();
    if (!created) {
      throw new ApiError(500, 'Failed to read created source.');
    }
    return c.json(await toSourceDetail(deps, created), 201);
  });

  router.post('/sync-all', async (c) => {
    const results = await syncAllEnabledSources(deps);
    return c.json({ results });
  });

  router.get('/:id', async (c) => {
    const id = c.req.param('id');
    const row = await deps.dbRuntime.db.select().from(sources).where(eq(sources.id, id)).get();
    if (!row) {
      throw new ApiError(404, 'Source not found', 'NOT_FOUND');
    }
    return c.json(await toSourceDetail(deps, row));
  });

  router.patch('/:id', async (c) => {
    const id = c.req.param('id');
    const existing = await deps.dbRuntime.db.select().from(sources).where(eq(sources.id, id)).get();
    if (!existing) {
      throw new ApiError(404, 'Source not found', 'NOT_FOUND');
    }

    const body = UpdateSourceRequestSchema.parse(await parseJsonBody(c));
    const now = Date.now();

    let urlEnc = existing.urlEnc;
    let urlHash = existing.urlHash;
    if (body.url !== undefined) {
      urlEnc = body.url ? await encryptAesGcm(body.url, deps.appSecret) : null;
      urlHash = body.url ? await sha256Hex(body.url) : null;
    }

    let upstreamProxyOverrideEnc = existing.upstreamProxyOverrideEnc;
    if (body.upstreamProxyOverride !== undefined) {
      upstreamProxyOverrideEnc = body.upstreamProxyOverride
        ? await encryptAesGcm(body.upstreamProxyOverride, deps.appSecret)
        : null;
    }

    await deps.dbRuntime.db
      .update(sources)
      .set({
        name: body.name ?? existing.name,
        kind: body.kind ?? existing.kind,
        urlEnc,
        urlHash,
        customUserAgent:
          body.customUserAgent !== undefined ? body.customUserAgent : existing.customUserAgent,
        useUpstreamProxy:
          body.useUpstreamProxy !== undefined
            ? body.useUpstreamProxy
              ? 1
              : 0
            : existing.useUpstreamProxy,
        upstreamProxyOverrideEnc,
        enabled: body.enabled !== undefined ? (body.enabled ? 1 : 0) : existing.enabled,
        sortOrder: body.sortOrder ?? existing.sortOrder,
        prefixTag: body.prefixTag !== undefined ? body.prefixTag : existing.prefixTag,
        syncIntervalMin: body.syncIntervalMin ?? existing.syncIntervalMin,
        updatedAt: now,
      })
      .where(eq(sources.id, id));

    await writeAuditLog(deps.dbRuntime, {
      category: 'source',
      action: 'update',
      targetId: id,
      level: 'info',
      createdAt: now,
    });

    const updated = await deps.dbRuntime.db.select().from(sources).where(eq(sources.id, id)).get();
    if (!updated) {
      throw new ApiError(404, 'Source not found', 'NOT_FOUND');
    }
    return c.json(await toSourceDetail(deps, updated));
  });

  router.delete('/:id', async (c) => {
    const id = c.req.param('id');
    const existing = await deps.dbRuntime.db.select().from(sources).where(eq(sources.id, id)).get();
    if (!existing) {
      throw new ApiError(404, 'Source not found', 'NOT_FOUND');
    }

    const now = Date.now();
    const allProfiles = await deps.dbRuntime.db.select().from(profiles);
    const statements: AppBatchItem[] = [];

    for (const profile of allProfiles) {
      const sourceIds = parseJsonArray<string>(profile.sourceIdsJson);
      if (sourceIds.includes(id)) {
        const filtered = sourceIds.filter((sid) => sid !== id);
        statements.push(
          deps.dbRuntime.db
            .update(profiles)
            .set({
              sourceIdsJson: JSON.stringify(filtered),
              updatedAt: now,
            })
            .where(eq(profiles.id, profile.id)),
        );
      }
    }

    statements.push(
      deps.dbRuntime.db.delete(sources).where(eq(sources.id, id)),
      createAuditLogStatement(deps.dbRuntime, {
        category: 'source',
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

  router.post('/:id/sync', async (c) => {
    const id = c.req.param('id');
    const existing = await deps.dbRuntime.db.select().from(sources).where(eq(sources.id, id)).get();
    if (!existing) {
      throw new ApiError(404, 'Source not found', 'NOT_FOUND');
    }
    const result = await syncSource(deps, id);
    return c.json(result);
  });

  router.get('/:id/nodes', async (c) => {
    const id = c.req.param('id');
    const existing = await deps.dbRuntime.db.select().from(sources).where(eq(sources.id, id)).get();
    if (!existing) {
      throw new ApiError(404, 'Source not found', 'NOT_FOUND');
    }

    const snap = await deps.dbRuntime.db
      .select()
      .from(sourceSnapshots)
      .where(eq(sourceSnapshots.sourceId, id))
      .orderBy(desc(sourceSnapshots.isCurrent), desc(sourceSnapshots.fetchedAt))
      .limit(1)
      .get();

    if (!snap) {
      return c.json({ items: [], warnings: [], fetchedAt: null });
    }

    const decrypted = await decryptAesGcm(snap.payloadEnc, deps.appSecret);
    const nodes = JSON.parse(decrypted) as ProxyNode[];
    return c.json({
      items: nodes.map(redactProxyNode),
      warnings: parseJsonArray<string>(snap.parseWarningsJson),
      fetchedAt: snap.fetchedAt,
    });
  });

  return router;
}
