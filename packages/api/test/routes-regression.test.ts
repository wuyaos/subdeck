import { seedBuiltinTemplates } from '@subdeck/db';
import { createLocalDbRuntime } from '@subdeck/db/local';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src';

function extractCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0] ?? '';
}

/**
 * Route-layer regression guards for the services/routes split:
 * mount order, requireAuth attachment, guard ordering inside handlers and
 * response headers/shapes of the split public endpoints must stay intact.
 */
describe('@subdeck/api routes regression (split invariants)', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  async function setupApp() {
    const runtime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => runtime.close?.());
    await seedBuiltinTemplates(runtime);

    const mockFetch: typeof fetch = async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('BanAD.list')) {
        return new Response(
          [
            '# ACL4SSR BanAD',
            'DOMAIN-SUFFIX,doubleclick.net,REJECT',
            'DOMAIN,ads.example.com,REJECT',
          ].join('\n'),
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    };

    const app = createApp({
      dbRuntime: runtime,
      appSecret: 'routes-regression-secret-01',
      fetchFn: mockFetch,
      runtime: 'node',
    });

    const setupRes = await app.request('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'StrongPassword123!' }),
    });
    expect(setupRes.status).toBe(201);
    const loginRes = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'StrongPassword123!' }),
    });
    expect(loginRes.status).toBe(200);
    const cookie = extractCookie(loginRes.headers.get('set-cookie'));
    return { app, cookie };
  }

  it('keeps requireAuth mounts and per-path probe guards intact', async () => {
    const { app, cookie } = await setupApp();

    const templatesNoAuth = await app.request('/api/templates');
    expect(templatesNoAuth.status).toBe(401);

    const catalogNoAuth = await app.request('/api/catalog');
    expect(catalogNoAuth.status).toBe(401);

    // /api/probes only guards /plugins, /health, /run — ingest is open
    const probesHealthNoAuth = await app.request('/api/probes/health');
    expect(probesHealthNoAuth.status).toBe(401);

    const catalogAuthed = await app.request('/api/catalog/rulesets', {
      headers: { Cookie: cookie },
    });
    expect(catalogAuthed.status).toBe(200);
  });

  it('keeps 403 builtin guard on DELETE /api/templates/:id while validating PUT overrides', async () => {
    const { app, cookie } = await setupApp();

    const deleteBuiltin = await app.request('/api/templates/builtin-openclash-general', {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    expect(deleteBuiltin.status).toBe(403);

    // V3 allows in-place override on built-in presets, so invalid payloads now return 400 validation errors
    const invalidPut = await app.request('/api/templates/builtin-openclash-general', {
      method: 'PUT',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: 'not-a-number', ir: 'garbage' }),
    });
    expect(invalidPut.status).toBe(400);
  });

  it('returns 404 for unknown subscription tokens via GET and HEAD', async () => {
    const { app } = await setupApp();

    const getRes = await app.request('/sub/definitely-not-a-real-token');
    expect(getRes.status).toBe(404);
    expect(await getRes.text()).toBe('Not Found');

    const headRes = await app.request('/sub/definitely-not-a-real-token', { method: 'HEAD' });
    expect(headRes.status).toBe(404);

    const putRes = await app.request('/sub/definitely-not-a-real-token', { method: 'PUT' });
    expect(putRes.status).toBe(404);
  });

  it('keeps /ruleset/:file.json suffix check, MISS→HIT ordering and header shapes', async () => {
    const { app } = await setupApp();

    const noSuffix = await app.request('/ruleset/acl-ban-ad');
    expect(noSuffix.status).toBe(404);

    const unknownId = await app.request('/ruleset/no-such-ruleset.json');
    expect(unknownId.status).toBe(404);

    const miss = await app.request('/ruleset/acl-ban-ad.json');
    expect(miss.status).toBe(200);
    expect(miss.headers.get('x-subdeck-ruleset-cache')).toBe('MISS');
    expect(miss.headers.get('content-type')).toBe('application/json; charset=utf-8');
    const missBody = (await miss.json()) as { version?: string; rules?: unknown[] };
    expect(missBody.rules).toBeDefined();

    const hit = await app.request('/ruleset/acl-ban-ad.json');
    expect(hit.status).toBe(200);
    expect(hit.headers.get('x-subdeck-ruleset-cache')).toBe('HIT');
    expect(await hit.text()).toBe(JSON.stringify(missBody));
    expect(Number(hit.headers.get('x-subdeck-ruleset-total'))).toBeGreaterThan(0);
    JSON.parse(hit.headers.get('x-subdeck-ruleset-dropped') ?? 'invalid');
  });
});
