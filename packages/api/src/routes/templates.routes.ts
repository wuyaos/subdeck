import { validateTemplateIR } from '@subdeck/engine';
import { TemplateIRv1Schema } from '@subdeck/shared/ir';
import {
  CreateTemplateRequestSchema,
  ImportTemplateRequestSchema,
  PreviewTemplateRequestSchema,
  SimulateRouteRequestSchema,
  ValidateTemplateRequestSchema,
  type ValidateTemplateResponse,
} from '@subdeck/shared/models';
import { Hono } from 'hono';
import { parseJsonBody } from '../middleware/error';
import {
  cloneTemplate,
  createTemplate,
  deleteTemplate,
  getTemplate,
  importTemplate,
  listTemplates,
  resetBuiltinTemplate,
  updateTemplate,
} from '../services/templates/template-crud.service';
import { exportTemplate } from '../services/templates/template-export.service';
import {
  previewTemplate,
  previewTemplateRulesFlat,
  simulateTemplateRoute,
} from '../services/templates/template-preview.service';
import type { AppDeps, AppHonoEnv } from '../types';
import { getPublicBaseUrl } from '../utils/http';

export function createTemplatesRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();

  router.get('/', async (c) => c.json(await listTemplates(deps)));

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
    return c.json(await simulateTemplateRoute(deps, body));
  });

  router.post('/import', async (c) => {
    const body = ImportTemplateRequestSchema.parse(await parseJsonBody(c));
    return c.json(await importTemplate(deps, body), 201);
  });

  router.post('/', async (c) => {
    const body = CreateTemplateRequestSchema.parse(await parseJsonBody(c));
    return c.json(await createTemplate(deps, body), 201);
  });

  router.post('/:id/clone', async (c) => {
    const id = c.req.param('id');
    let nameOverride: string | undefined;
    try {
      const raw = (await c.req.json()) as { name?: unknown };
      if (raw && typeof raw.name === 'string' && raw.name.trim()) {
        nameOverride = raw.name.trim();
      }
    } catch {
      // Optional body
    }
    return c.json(await cloneTemplate(deps, id, nameOverride), 201);
  });

  router.get('/:id', async (c) => c.json(await getTemplate(deps, c.req.param('id'))));

  router.put('/:id', async (c) =>
    c.json(await updateTemplate(deps, c.req.param('id'), await parseJsonBody(c))),
  );

  router.post('/:id/reset', async (c) =>
    c.json(await resetBuiltinTemplate(deps, c.req.param('id'))),
  );

  router.delete('/:id', async (c) => c.json(await deleteTemplate(deps, c.req.param('id'))));

  router.get('/:id/export', async (c) => {
    const rawFmt = c.req.query('format');
    const format = rawFmt === 'yaml' ? 'yaml' : rawFmt === 'v3' ? 'v3' : 'json';
    const payload = await exportTemplate(deps, c.req.param('id'), format);
    return new Response(payload.body, {
      status: 200,
      headers: {
        'Content-Type': payload.contentType,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(payload.filename)}`,
      },
    });
  });

  router.post('/:id/preview', async (c) => {
    const body = PreviewTemplateRequestSchema.parse(await parseJsonBody(c));
    return c.json(await previewTemplate(deps, c.req.param('id'), body, getPublicBaseUrl(c, deps)));
  });

  router.post('/:id/rules-flat', async (c) => {
    const body = PreviewTemplateRequestSchema.parse(await parseJsonBody(c));
    return c.json(await previewTemplateRulesFlat(deps, c.req.param('id'), body));
  });

  return router;
}
