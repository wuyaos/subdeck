import { profiles, templates } from '@subdeck/db';
import {
  decryptAesGcm,
  encryptAesGcm,
  generateRandomToken,
  generateUuid,
  sha256Hex,
} from '@subdeck/shared/crypto';
import {
  CreateProfileRequestSchema,
  TargetFormatSchema,
  UpdateProfileRequestSchema,
  type ProfileDetailDto,
  type ProfileSummaryDto,
  type ProfileTarget,
  type QueryOverrides,
} from '@subdeck/shared/models';
import { desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { ApiError, parseJsonBody } from '../middleware/error';
import { writeAuditLog } from '../services/audit';
import type { AppDeps, AppHonoEnv } from '../types';
import { getPublicBaseUrl, parseJsonArray, parseJsonObject } from '../utils/http';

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
  row: typeof profiles.$inferSelect,
  templateName?: string,
): ProfileSummaryDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    templateId: row.templateId,
    ...(templateName !== undefined ? { templateName } : {}),
    sourceIds: parseJsonArray<string>(row.sourceIdsJson),
    includeAllManualNodes: row.includeAllManualNodes === 1,
    manualNodeIds: parseJsonArray<string>(row.manualNodeIdsJson),
    tokenPrefix: row.tokenPrefix,
    defaultTarget: row.defaultTarget as ProfileTarget,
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
  row: typeof profiles.$inferSelect,
  baseUrl: string,
  templateName?: string,
): Promise<ProfileDetailDto> {
  const token = await decryptAesGcm(row.tokenEnc, deps.appSecret);
  return {
    ...toProfileSummary(row, templateName),
    token,
    urls: buildProfileUrls(token, baseUrl),
  };
}

export function createProfilesRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();

  router.get('/', async (c) => {
    const [profileRows, templateRows] = await Promise.all([
      deps.dbRuntime.db.select().from(profiles).orderBy(desc(profiles.createdAt)),
      deps.dbRuntime.db.select({ id: templates.id, name: templates.name }).from(templates),
    ]);

    const tplNames = new Map(templateRows.map((t) => [t.id, t.name]));
    return c.json({
      items: profileRows.map((row) => toProfileSummary(row, tplNames.get(row.templateId))),
    });
  });

  router.post('/', async (c) => {
    const body = CreateProfileRequestSchema.parse(await parseJsonBody(c));
    const tpl = await deps.dbRuntime.db
      .select({ id: templates.id, name: templates.name })
      .from(templates)
      .where(eq(templates.id, body.templateId))
      .get();

    if (!tpl) {
      throw new ApiError(400, 'Referenced template does not exist.', 'TEMPLATE_NOT_FOUND');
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
      sourceIdsJson: JSON.stringify(body.sourceIds),
      includeAllManualNodes: body.includeAllManualNodes ? 1 : 0,
      manualNodeIdsJson: JSON.stringify(body.manualNodeIds),
      tokenHash,
      tokenEnc,
      tokenPrefix,
      defaultTarget: body.defaultTarget,
      queryOverridesJson: JSON.stringify(body.queryOverrides),
      enabled: body.enabled ? 1 : 0,
      autoSyncOnFetch: body.autoSyncOnFetch ? 1 : 0,
      accessCount: 0,
      lastAccessAt: null,
      lastAccessUa: null,
      createdAt: now,
      updatedAt: now,
    };

    await deps.dbRuntime.db.insert(profiles).values(rowValues);
    await writeAuditLog(deps.dbRuntime, {
      category: 'profile',
      action: 'create',
      targetId: id,
      level: 'info',
      detail: { name: body.name, templateId: body.templateId },
      createdAt: now,
    });

    return c.json(
      await toProfileDetail(deps, rowValues, getPublicBaseUrl(c, deps), tpl.name),
      201,
    );
  });

  router.get('/:id', async (c) => {
    const id = c.req.param('id');
    const row = await deps.dbRuntime.db.select().from(profiles).where(eq(profiles.id, id)).get();
    if (!row) {
      throw new ApiError(404, 'Profile not found', 'NOT_FOUND');
    }

    const tpl = await deps.dbRuntime.db
      .select({ name: templates.name })
      .from(templates)
      .where(eq(templates.id, row.templateId))
      .get();

    return c.json(await toProfileDetail(deps, row, getPublicBaseUrl(c, deps), tpl?.name));
  });

  router.patch('/:id', async (c) => {
    const id = c.req.param('id');
    const existing = await deps.dbRuntime.db
      .select()
      .from(profiles)
      .where(eq(profiles.id, id))
      .get();
    if (!existing) {
      throw new ApiError(404, 'Profile not found', 'NOT_FOUND');
    }

    const body = UpdateProfileRequestSchema.parse(await parseJsonBody(c));
    const nextTemplateId = body.templateId ?? existing.templateId;
    const tpl = await deps.dbRuntime.db
      .select({ id: templates.id, name: templates.name })
      .from(templates)
      .where(eq(templates.id, nextTemplateId))
      .get();
    if (!tpl) {
      throw new ApiError(400, 'Referenced template does not exist.', 'TEMPLATE_NOT_FOUND');
    }

    const now = Date.now();
    await deps.dbRuntime.db
      .update(profiles)
      .set({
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
      })
      .where(eq(profiles.id, id));

    await writeAuditLog(deps.dbRuntime, {
      category: 'profile',
      action: 'update',
      targetId: id,
      level: 'info',
      createdAt: now,
    });

    const updated = await deps.dbRuntime.db
      .select()
      .from(profiles)
      .where(eq(profiles.id, id))
      .get();
    if (!updated) throw new ApiError(404, 'Profile not found', 'NOT_FOUND');

    return c.json(await toProfileDetail(deps, updated, getPublicBaseUrl(c, deps), tpl.name));
  });

  router.post('/:id/rotate-token', async (c) => {
    const id = c.req.param('id');
    const existing = await deps.dbRuntime.db
      .select()
      .from(profiles)
      .where(eq(profiles.id, id))
      .get();
    if (!existing) {
      throw new ApiError(404, 'Profile not found', 'NOT_FOUND');
    }

    const now = Date.now();
    const token = generateRandomToken(32);
    const tokenHash = await sha256Hex(token);
    const tokenEnc = await encryptAesGcm(token, deps.appSecret);
    const tokenPrefix = token.slice(0, 8);

    await deps.dbRuntime.db
      .update(profiles)
      .set({
        tokenHash,
        tokenEnc,
        tokenPrefix,
        updatedAt: now,
      })
      .where(eq(profiles.id, id));

    await writeAuditLog(deps.dbRuntime, {
      category: 'profile',
      action: 'rotate_token',
      targetId: id,
      level: 'warn',
      createdAt: now,
    });

    const updated = await deps.dbRuntime.db
      .select()
      .from(profiles)
      .where(eq(profiles.id, id))
      .get();
    if (!updated) throw new ApiError(404, 'Profile not found', 'NOT_FOUND');

    const tpl = await deps.dbRuntime.db
      .select({ name: templates.name })
      .from(templates)
      .where(eq(templates.id, updated.templateId))
      .get();

    return c.json(await toProfileDetail(deps, updated, getPublicBaseUrl(c, deps), tpl?.name));
  });

  router.delete('/:id', async (c) => {
    const id = c.req.param('id');
    const existing = await deps.dbRuntime.db
      .select()
      .from(profiles)
      .where(eq(profiles.id, id))
      .get();
    if (!existing) {
      throw new ApiError(404, 'Profile not found', 'NOT_FOUND');
    }

    await deps.dbRuntime.db.delete(profiles).where(eq(profiles.id, id));
    await writeAuditLog(deps.dbRuntime, {
      category: 'profile',
      action: 'delete',
      targetId: id,
      level: 'info',
      detail: { name: existing.name },
    });

    return c.json({ ok: true });
  });

  return router;
}
