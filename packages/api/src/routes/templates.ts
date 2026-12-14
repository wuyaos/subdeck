import { profiles, templates } from '@subdeck/db';
import {
  compileTemplate,
  isSafePublicHttpUrl,
  rewriteRuleSourceUrl,
  simulateRoute,
  validateTemplateIR,
} from '@subdeck/engine';
import { generateUuid } from '@subdeck/shared/crypto';
import { TemplateIRv1Schema, type TemplateIRv1 } from '@subdeck/shared/ir';
import {
  CreateTemplateRequestSchema,
  ImportTemplateRequestSchema,
  PreviewTemplateRequestSchema,
  SimulateRouteRequestSchema,
  UpdateTemplateRequestSchema,
  ValidateTemplateRequestSchema,
  type PreviewTemplateResponse,
  type TemplateDetailDto,
  type TemplateSummaryDto,
  type ValidateTemplateResponse,
} from '@subdeck/shared/models';
import { asc, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import YAML from 'yaml';
import { ApiError, parseJsonBody } from '../middleware/error';
import { writeAuditLog } from '../services/audit';
import { gatherNodesForCompile } from '../services/compile';
import { loadNodeHealthMap } from '../services/probes/store';
import { loadSystemSettings } from '../services/settings';
import type { AppDeps, AppHonoEnv } from '../types';
import { getPublicBaseUrl } from '../utils/http';

function parseTemplateIr(irJson: string): TemplateIRv1 {
  return TemplateIRv1Schema.parse(JSON.parse(irJson));
}

const RULESET_TEXT_CACHE = new Map<string, { text: string; expiresAt: number }>();
const RULESET_CACHE_TTL_MS = 30 * 60_000;
const MAX_RULESET_CACHE_ENTRIES = 120;

function setRuleSetCacheEntry(url: string, text: string, now: number): void {
  if (!RULESET_TEXT_CACHE.has(url) && RULESET_TEXT_CACHE.size >= MAX_RULESET_CACHE_ENTRIES) {
    for (const [key, entry] of RULESET_TEXT_CACHE) {
      if (entry.expiresAt <= now) {
        RULESET_TEXT_CACHE.delete(key);
      }
    }
    while (RULESET_TEXT_CACHE.size >= MAX_RULESET_CACHE_ENTRIES) {
      const oldestKey = RULESET_TEXT_CACHE.keys().next().value;
      if (oldestKey === undefined) break;
      RULESET_TEXT_CACHE.delete(oldestKey);
    }
  }
  RULESET_TEXT_CACHE.set(url, { text, expiresAt: now + RULESET_CACHE_TTL_MS });
}

async function fetchRuleSetTexts(
  ir: TemplateIRv1,
  ruleMirror: Awaited<ReturnType<typeof loadSystemSettings>>['dto']['ruleMirror'],
  ruleMirrorProxyPrefix: string | null | undefined,
  fetchFn: typeof fetch = fetch,
): Promise<Record<string, string>> {
  const now = Date.now();
  const out: Record<string, string> = {};
  const toFetch: Array<{ id: string; url: string }> = [];

  for (const rs of ir.ruleSets) {
    if (!rs.enabled) continue;
    const m = rs.sources.mihomo;
    if (!m || m.format === 'mrs') continue;
    const url = rewriteRuleSourceUrl(m.url, ruleMirror, ruleMirrorProxyPrefix);
    if (!isSafePublicHttpUrl(url)) continue;
    const cached = RULESET_TEXT_CACHE.get(url);
    if (cached && cached.expiresAt > now) {
      out[rs.id] = cached.text;
    } else {
      toFetch.push({ id: rs.id, url });
    }
  }

  // Fetch uncached text rulesets in small parallel batches (max 8 concurrent, 4s timeout each)
  const batchSize = 8;
  for (let i = 0; i < toFetch.length; i += batchSize) {
    const slice = toFetch.slice(i, i + batchSize);
    await Promise.all(
      slice.map(async ({ id, url }) => {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 4000);
          try {
            const resp = await fetchFn(url, { signal: controller.signal });
            if (resp.ok) {
              const text = await resp.text();
              if (text.length <= 2_500_000) {
                setRuleSetCacheEntry(url, text, now);
                out[id] = text;
              }
            }
          } finally {
            clearTimeout(timer);
          }
        } catch {
          // Best-effort ruleset fetch for simulation
        }
      }),
    );
  }

  return out;
}

function toTemplateSummary(
  row: typeof templates.$inferSelect,
  refCount: number,
  ir?: TemplateIRv1,
): TemplateSummaryDto {
  const parsedIr = ir ?? parseTemplateIr(row.irJson);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    isBuiltin: row.isBuiltin === 1,
    presetKey: row.presetKey,
    schemaVersion: 1,
    revision: row.revision,
    groupCount: parsedIr.groups.length,
    ruleSetCount: parsedIr.ruleSets.length,
    referencingProfileCount: refCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toTemplateDetail(
  row: typeof templates.$inferSelect,
  refCount: number,
): TemplateDetailDto {
  const ir = parseTemplateIr(row.irJson);
  return {
    ...toTemplateSummary(row, refCount, ir),
    ir,
  };
}

export function createTemplatesRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();

  router.get('/', async (c) => {
    const [templateRows, profileRows] = await Promise.all([
      deps.dbRuntime.db
        .select()
        .from(templates)
        .orderBy(desc(templates.isBuiltin), asc(templates.createdAt)),
      deps.dbRuntime.db.select({ templateId: profiles.templateId }).from(profiles),
    ]);

    const refCounts = new Map<string, number>();
    for (const p of profileRows) {
      refCounts.set(p.templateId, (refCounts.get(p.templateId) ?? 0) + 1);
    }

    return c.json({
      items: templateRows.map((row) => toTemplateSummary(row, refCounts.get(row.id) ?? 0)),
    });
  });

  router.post('/validate', async (c) => {
    const body = ValidateTemplateRequestSchema.parse(await parseJsonBody(c));
    const parsed = TemplateIRv1Schema.safeParse(body.ir);
    if (!parsed.success) {
      const response: ValidateTemplateResponse = {
        valid: false,
        diagnostics: parsed.error.issues.map((issue) => ({
          code: 'BROKEN_GROUP_REF',
          severity: 'error',
          stage: 'graph',
          message: `${issue.path.join('.') || 'ir'}: ${issue.message}`,
        })),
      };
      return c.json(response);
    }

    const validation = validateTemplateIR(parsed.data);
    return c.json({
      valid: validation.valid,
      diagnostics: validation.diagnostics,
    } satisfies ValidateTemplateResponse);
  });

  router.post('/simulate-route', async (c) => {
    const body = SimulateRouteRequestSchema.parse(await parseJsonBody(c));
    const systemSettings = await loadSystemSettings(deps.dbRuntime, deps.appSecret);
    const ruleSetContents = await fetchRuleSetTexts(
      body.ir,
      systemSettings.dto.ruleMirror,
      systemSettings.dto.ruleMirrorProxyPrefix,
      deps.fetchFn,
    );
    const result = simulateRoute({
      ir: body.ir,
      input: body.input,
      portId: body.portId,
      platform: body.platform,
      processName: body.processName,
      srcIp: body.srcIp,
      dstPort: body.dstPort,
      ruleSetContents,
    });
    return c.json(result);
  });

  router.post('/import', async (c) => {
    const body = ImportTemplateRequestSchema.parse(await parseJsonBody(c));
    let rawObj: unknown;
    try {
      if (body.format === 'json') {
        rawObj = JSON.parse(body.content);
      } else if (body.format === 'yaml') {
        rawObj = YAML.parse(body.content);
      } else {
        const trimmed = body.content.trimStart();
        rawObj = trimmed.startsWith('{') ? JSON.parse(body.content) : YAML.parse(body.content);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to parse template content';
      throw new ApiError(400, msg, 'TEMPLATE_PARSE_ERROR');
    }

    const ir = TemplateIRv1Schema.parse(rawObj);
    const nextName = body.nameOverride ?? ir.meta.name;
    const sanitizedIr: TemplateIRv1 = {
      ...ir,
      meta: {
        ...ir.meta,
        name: nextName,
        presetOrigin: 'custom',
      },
    };

    const validation = validateTemplateIR(sanitizedIr);
    if (!validation.valid) {
      throw new ApiError(400, 'Imported template failed validation', 'TEMPLATE_INVALID', {
        diagnostics: validation.diagnostics,
      });
    }

    const now = Date.now();
    const id = generateUuid();
    await deps.dbRuntime.db.insert(templates).values({
      id,
      name: nextName,
      description: sanitizedIr.meta.description,
      isBuiltin: 0,
      presetKey: null,
      schemaVersion: 1,
      irJson: JSON.stringify(sanitizedIr),
      revision: 1,
      createdAt: now,
      updatedAt: now,
    });

    await writeAuditLog(deps.dbRuntime, {
      category: 'template',
      action: 'import',
      targetId: id,
      level: 'info',
      detail: { name: nextName },
      createdAt: now,
    });

    const created = await deps.dbRuntime.db
      .select()
      .from(templates)
      .where(eq(templates.id, id))
      .get();
    if (!created) throw new ApiError(500, 'Failed to read imported template');
    return c.json(toTemplateDetail(created, 0), 201);
  });

  router.post('/', async (c) => {
    const body = CreateTemplateRequestSchema.parse(await parseJsonBody(c));
    const validation = validateTemplateIR(body.ir);
    if (!validation.valid) {
      throw new ApiError(400, 'Template validation failed', 'TEMPLATE_INVALID', {
        diagnostics: validation.diagnostics,
      });
    }

    const now = Date.now();
    const id = generateUuid();
    const sanitizedIr: TemplateIRv1 = {
      ...body.ir,
      meta: {
        ...body.ir.meta,
        name: body.name,
        description: body.description,
      },
    };

    await deps.dbRuntime.db.insert(templates).values({
      id,
      name: body.name,
      description: body.description,
      isBuiltin: 0,
      presetKey: null,
      schemaVersion: 1,
      irJson: JSON.stringify(sanitizedIr),
      revision: 1,
      createdAt: now,
      updatedAt: now,
    });

    await writeAuditLog(deps.dbRuntime, {
      category: 'template',
      action: 'create',
      targetId: id,
      level: 'info',
      detail: { name: body.name },
      createdAt: now,
    });

    const created = await deps.dbRuntime.db
      .select()
      .from(templates)
      .where(eq(templates.id, id))
      .get();
    if (!created) throw new ApiError(500, 'Failed to read created template');
    return c.json(toTemplateDetail(created, 0), 201);
  });

  router.post('/:id/clone', async (c) => {
    const id = c.req.param('id');
    const source = await deps.dbRuntime.db
      .select()
      .from(templates)
      .where(eq(templates.id, id))
      .get();
    if (!source) {
      throw new ApiError(404, 'Template not found', 'NOT_FOUND');
    }

    let nameOverride: string | undefined;
    try {
      const raw = (await c.req.json()) as { name?: unknown };
      if (raw && typeof raw.name === 'string' && raw.name.trim()) {
        nameOverride = raw.name.trim();
      }
    } catch {
      // Optional body
    }

    const sourceIr = parseTemplateIr(source.irJson);
    const clonedName = nameOverride ?? `${source.name} (副本)`;
    const clonedIr: TemplateIRv1 = {
      ...sourceIr,
      meta: {
        ...sourceIr.meta,
        name: clonedName,
        presetOrigin: sourceIr.meta.presetOrigin,
      },
    };

    const now = Date.now();
    const newId = generateUuid();
    await deps.dbRuntime.db.insert(templates).values({
      id: newId,
      name: clonedName,
      description: source.description,
      isBuiltin: 0,
      presetKey: null,
      schemaVersion: 1,
      irJson: JSON.stringify(clonedIr),
      revision: 1,
      createdAt: now,
      updatedAt: now,
    });

    await writeAuditLog(deps.dbRuntime, {
      category: 'template',
      action: 'clone',
      targetId: newId,
      level: 'info',
      detail: { fromTemplateId: id, name: clonedName },
      createdAt: now,
    });

    const created = await deps.dbRuntime.db
      .select()
      .from(templates)
      .where(eq(templates.id, newId))
      .get();
    if (!created) throw new ApiError(500, 'Failed to read cloned template');
    return c.json(toTemplateDetail(created, 0), 201);
  });

  router.get('/:id', async (c) => {
    const id = c.req.param('id');
    const row = await deps.dbRuntime.db.select().from(templates).where(eq(templates.id, id)).get();
    if (!row) {
      throw new ApiError(404, 'Template not found', 'NOT_FOUND');
    }

    const refProfiles = await deps.dbRuntime.db
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.templateId, id));

    return c.json(toTemplateDetail(row, refProfiles.length));
  });

  router.put('/:id', async (c) => {
    const id = c.req.param('id');
    const existing = await deps.dbRuntime.db
      .select()
      .from(templates)
      .where(eq(templates.id, id))
      .get();
    if (!existing) {
      throw new ApiError(404, 'Template not found', 'NOT_FOUND');
    }
    if (existing.isBuiltin === 1) {
      throw new ApiError(403, 'Built-in preset templates cannot be modified; clone it first.', 'BUILTIN_READONLY');
    }

    const body = UpdateTemplateRequestSchema.parse(await parseJsonBody(c));
    if (body.revision !== existing.revision) {
      throw new ApiError(409, 'Template revision conflict; reload the latest version.', 'REVISION_CONFLICT', {
        currentRevision: existing.revision,
      });
    }

    const nextName = body.name ?? existing.name;
    const nextDesc = body.description ?? existing.description;
    const nextIr: TemplateIRv1 = {
      ...body.ir,
      meta: {
        ...body.ir.meta,
        name: nextName,
        description: nextDesc,
      },
    };

    const validation = validateTemplateIR(nextIr);
    if (!validation.valid) {
      throw new ApiError(400, 'Template validation failed', 'TEMPLATE_INVALID', {
        diagnostics: validation.diagnostics,
      });
    }

    const now = Date.now();
    await deps.dbRuntime.db
      .update(templates)
      .set({
        name: nextName,
        description: nextDesc,
        irJson: JSON.stringify(nextIr),
        revision: existing.revision + 1,
        updatedAt: now,
      })
      .where(eq(templates.id, id));

    await writeAuditLog(deps.dbRuntime, {
      category: 'template',
      action: 'update',
      targetId: id,
      level: 'info',
      detail: { revision: existing.revision + 1 },
      createdAt: now,
    });

    const updated = await deps.dbRuntime.db
      .select()
      .from(templates)
      .where(eq(templates.id, id))
      .get();
    if (!updated) throw new ApiError(404, 'Template not found', 'NOT_FOUND');

    const refProfiles = await deps.dbRuntime.db
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.templateId, id));

    return c.json(toTemplateDetail(updated, refProfiles.length));
  });

  router.delete('/:id', async (c) => {
    const id = c.req.param('id');
    const existing = await deps.dbRuntime.db
      .select()
      .from(templates)
      .where(eq(templates.id, id))
      .get();
    if (!existing) {
      throw new ApiError(404, 'Template not found', 'NOT_FOUND');
    }
    if (existing.isBuiltin === 1) {
      throw new ApiError(403, 'Built-in preset templates cannot be deleted.', 'BUILTIN_READONLY');
    }

    const referencing = await deps.dbRuntime.db
      .select({ id: profiles.id, name: profiles.name })
      .from(profiles)
      .where(eq(profiles.templateId, id));

    if (referencing.length > 0) {
      throw new ApiError(
        409,
        `Template is referenced by ${referencing.length} profile(s). Reassign or delete those profiles first.`,
        'TEMPLATE_IN_USE',
        { referencingProfiles: referencing },
      );
    }

    await deps.dbRuntime.db.delete(templates).where(eq(templates.id, id));
    await writeAuditLog(deps.dbRuntime, {
      category: 'template',
      action: 'delete',
      targetId: id,
      level: 'info',
      detail: { name: existing.name },
    });

    return c.json({ ok: true });
  });

  router.get('/:id/export', async (c) => {
    const id = c.req.param('id');
    const row = await deps.dbRuntime.db.select().from(templates).where(eq(templates.id, id)).get();
    if (!row) {
      throw new ApiError(404, 'Template not found', 'NOT_FOUND');
    }

    const format = c.req.query('format') === 'yaml' ? 'yaml' : 'json';
    const sanitizedIr = parseTemplateIr(row.irJson);
    const filename = `${row.name.replace(/[^\w\u4e00-\u9fa5.-]+/g, '_')}.subdeck-template.${format}`;

    if (format === 'yaml') {
      const yamlText = YAML.stringify(sanitizedIr, { lineWidth: 0 });
      return new Response(yamlText, {
        status: 200,
        headers: {
          'Content-Type': 'text/yaml; charset=utf-8',
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
        },
      });
    }

    return new Response(JSON.stringify(sanitizedIr, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      },
    });
  });

  router.post('/:id/preview', async (c) => {
    const id = c.req.param('id');
    const body = PreviewTemplateRequestSchema.parse(await parseJsonBody(c));

    let ir = body.ir;
    if (!ir) {
      const row = await deps.dbRuntime.db
        .select()
        .from(templates)
        .where(eq(templates.id, id))
        .get();
      if (!row) {
        throw new ApiError(404, 'Template not found', 'NOT_FOUND');
      }
      ir = parseTemplateIr(row.irJson);
    }

    const [gathered, systemSettings, nodeHealthMap] = await Promise.all([
      gatherNodesForCompile(deps, {
        sourceIds: body.sourceIds,
        includeAllManualNodes: body.includeAllManualNodes,
        manualNodeIds: body.manualNodeIds,
      }),
      loadSystemSettings(deps.dbRuntime, deps.appSecret),
      loadNodeHealthMap(deps.dbRuntime),
    ]);

    const compiled = compileTemplate({
      ir,
      nodes: gathered.nodes,
      target: body.target,
      mode: 'preview',
      queryOverrides: body.queryOverrides,
      publicBaseUrl: getPublicBaseUrl(c, deps),
      ruleMirror: body.queryOverrides.ruleMirror ?? systemSettings.dto.ruleMirror,
      ruleMirrorProxyPrefix: systemSettings.dto.ruleMirrorProxyPrefix,
      nodeHealthMap,
    });

    const response: PreviewTemplateResponse = {
      target: compiled.target,
      content: compiled.content,
      contentType: compiled.contentType,
      diagnostics: [...gathered.diagnostics, ...compiled.diagnostics],
      topology: compiled.topology,
      stats: compiled.stats,
      clientView: compiled.clientView,
    };
    return c.json(response);
  });

  return router;
}
