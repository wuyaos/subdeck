import { seedBuiltinTemplates } from '@subdeck/db';
import { createLocalDbRuntime } from '@subdeck/db/local';
import type { ProfileDetailDto, SourceDetailDto, TemplateDetailDto } from '@subdeck/shared/models';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src';

function extractCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0] ?? '';
}

describe('@subdeck/api full integration flow', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it('runs end-to-end auth, sources sync+fallback, manual nodes, templates, /sub/:token, /ruleset/:id.json, and cross-secret backup restore', async () => {
    const runtime1 = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => runtime1.close?.());
    await seedBuiltinTemplates(runtime1);

    let failUpstream = false;
    const pendingTasks: Promise<unknown>[] = [];

    const mockFetch: typeof fetch = async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

      if (url.includes('BanAD.list')) {
        return new Response(
          [
            '# ACL4SSR BanAD',
            'DOMAIN-SUFFIX,doubleclick.net,REJECT',
            'DOMAIN,ads.example.com,REJECT',
            'DOMAIN-KEYWORD,adservice,REJECT',
            'IP-CIDR,192.0.2.0/24,REJECT,no-resolve',
          ].join('\n'),
          { status: 200 },
        );
      }

      if (failUpstream) {
        return new Response('Upstream Unavailable', {
          status: 503,
          statusText: 'Service Unavailable',
        });
      }

      const subPayload = Buffer.from(
        [
          'ss://YWVzLTI1Ni1nY206cGFzc3dvcmQ=@1.2.3.4:8388#%E9%A6%99%E6%B8%AF%20HK%2001',
          'trojan://secret123@us.example.com:443?sni=us.example.com#%E7%BE%8E%E5%9B%BD%20US%2001',
          'vless://11111111-1111-1111-1111-111111111111@jp.example.com:443?security=tls&sni=jp.example.com#%E6%97%A5%E6%9C%AC%20JP%2001',
        ].join('\n'),
        'utf8',
      ).toString('base64');

      return new Response(subPayload, {
        status: 200,
        headers: {
          'Content-Disposition': "attachment;filename*=UTF-8''%E8%B5%94%E9%92%B1%E6%9C%BA%E5%9C%BA",
          'Profile-Update-Interval': '24',
          'Subscription-Userinfo':
            'upload=1073741824; download=2147483648; total=107374182400; expire=1893456000',
          ETag: '"v1-sub"',
        },
      });
    };

    const appSecret1 = 'server-1-super-secret-key-0001';
    const app1 = createApp({
      dbRuntime: runtime1,
      appSecret: appSecret1,
      runtime: 'node',
      version: '0.1.0-test',
      fetchFn: mockFetch,
      publicBaseUrl: 'https://sub.example.com',
      waitUntil: (p) => {
        pendingTasks.push(p);
      },
    });

    // 1. Health
    const healthRes = await app1.request('/api/system/health');
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as { ok: boolean; runtime: string };
    expect(healthJson).toMatchObject({ ok: true, runtime: 'node' });

    // 2. Auth status + Setup + Duplicate setup 403 + Login
    const statusBefore = (await (await app1.request('/api/auth/status')).json()) as {
      initialized: boolean;
      authenticated: boolean;
    };
    expect(statusBefore).toEqual({ initialized: false, authenticated: false });

    const unauthRes = await app1.request('/api/sources');
    expect(unauthRes.status).toBe(401);

    const setupRes = await app1.request('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'StrongPassword123!' }),
    });
    expect(setupRes.status).toBe(201);
    const cookie1 = extractCookie(setupRes.headers.get('set-cookie'));
    expect(cookie1).toContain('subdeck_session=');

    const setupAgain = await app1.request('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin2', password: 'StrongPassword123!' }),
    });
    expect(setupAgain.status).toBe(403);

    const loginRes = await app1.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'StrongPassword123!' }),
    });
    expect(loginRes.status).toBe(200);
    const cookie = extractCookie(loginRes.headers.get('set-cookie'));

    const authedHeaders = {
      Cookie: cookie,
      'Content-Type': 'application/json',
    };

    // 3. Probe subscription name + Create subscription source + sync + fallback
    const probeRes = await app1.request('/api/sources/probe', {
      method: 'POST',
      headers: authedHeaders,
      body: JSON.stringify({
        url: 'https://airport.example.com/sub?token=secret',
      }),
    });
    expect(probeRes.status).toBe(200);
    const probed = (await probeRes.json()) as {
      name: string;
      nameSource: string;
      updateIntervalHours: number;
      nodeCount: number;
    };
    expect(probed).toMatchObject({
      name: '赔钱机场',
      nameSource: 'content-disposition',
      updateIntervalHours: 24,
      nodeCount: 3,
    });

    const autoNamedCreateRes = await app1.request('/api/sources', {
      method: 'POST',
      headers: authedHeaders,
      body: JSON.stringify({
        name: '',
        kind: 'subscription',
        url: 'https://airport.example.com/sub?token=autoname',
      }),
    });
    expect(autoNamedCreateRes.status).toBe(201);
    const autoNamed = (await autoNamedCreateRes.json()) as SourceDetailDto;
    expect(autoNamed.name).toBe('赔钱机场');
    expect(autoNamed.syncIntervalMin).toBe(1440);
    expect(autoNamed.nodeCount).toBe(3);
    await app1.request(`/api/sources/${autoNamed.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });

    const srcCreateRes = await app1.request('/api/sources', {
      method: 'POST',
      headers: authedHeaders,
      body: JSON.stringify({
        name: 'AirportOne',
        kind: 'subscription',
        url: 'https://airport.example.com/sub?token=secret',
        syncIntervalMin: 360,
      }),
    });
    expect(srcCreateRes.status).toBe(201);
    const src = (await srcCreateRes.json()) as SourceDetailDto;
    expect(src.url).toBe('https://airport.example.com/sub?token=secret');
    expect(src.nodeCount).toBe(3);

    const syncRes = await app1.request(`/api/sources/${src.id}/sync`, {
      method: 'POST',
      headers: authedHeaders,
    });
    expect(syncRes.status).toBe(200);
    const syncJson = (await syncRes.json()) as {
      status: string;
      nodeCount: number;
      changed: boolean;
    };
    expect(syncJson).toMatchObject({ status: 'ok', nodeCount: 3, changed: false });

    // Mock upstream outage -> fallback keeps 3 cached nodes
    failUpstream = true;
    const fallbackRes = await app1.request(`/api/sources/${src.id}/sync`, {
      method: 'POST',
      headers: authedHeaders,
    });
    expect(fallbackRes.status).toBe(200);
    const fallbackJson = (await fallbackRes.json()) as { status: string; nodeCount: number };
    expect(fallbackJson).toMatchObject({ status: 'fallback', nodeCount: 3 });

    const srcNodesRes = await app1.request(`/api/sources/${src.id}/nodes`, {
      headers: { Cookie: cookie },
    });
    expect(srcNodesRes.status).toBe(200);
    const srcNodesJson = (await srcNodesRes.json()) as {
      items: Array<{ hasCredentials: boolean; password?: string }>;
    };
    expect(srcNodesJson.items).toHaveLength(3);
    expect(srcNodesJson.items[0]?.password).toBeUndefined();
    expect(srcNodesJson.items[0]?.hasCredentials).toBe(true);

    // 4. Manual node URI import
    const importRes = await app1.request('/api/manual-nodes/import-uri', {
      method: 'POST',
      headers: authedHeaders,
      body: JSON.stringify({
        input:
          'ss://YWVzLTEyOC1nY206bXlwYXNz@sg.example.com:8443#%E6%96%B0%E5%8A%A0%E5%9D%A1%20SG%2001',
        tags: ['home'],
      }),
    });
    expect(importRes.status).toBe(201);
    const imported = (await importRes.json()) as { items: Array<{ id: string; name: string }> };
    expect(imported.items).toHaveLength(1);

    // 5. Template clone, built-in guard, revision conflict, edit, export, import
    const builtinEditRes = await app1.request('/api/templates/builtin-openclash-general', {
      method: 'PUT',
      headers: authedHeaders,
      body: JSON.stringify({ revision: 1, ir: {} }),
    });
    expect(builtinEditRes.status).toBe(403);

    const cloneRes = await app1.request('/api/templates/builtin-openclash-general/clone', {
      method: 'POST',
      headers: authedHeaders,
      body: JSON.stringify({ name: 'My Custom General' }),
    });
    expect(cloneRes.status).toBe(201);
    const cloned = (await cloneRes.json()) as TemplateDetailDto;
    expect(cloned.revision).toBe(1);
    expect(cloned.isBuiltin).toBe(false);

    // Stale revision -> 409
    const staleUpdate = await app1.request(`/api/templates/${cloned.id}`, {
      method: 'PUT',
      headers: authedHeaders,
      body: JSON.stringify({
        name: 'My Custom General v2',
        description: 'Updated',
        revision: 99,
        ir: cloned.ir,
      }),
    });
    expect(staleUpdate.status).toBe(409);

    const validUpdate = await app1.request(`/api/templates/${cloned.id}`, {
      method: 'PUT',
      headers: authedHeaders,
      body: JSON.stringify({
        name: 'My Custom General v2',
        description: 'Updated',
        revision: 1,
        ir: cloned.ir,
      }),
    });
    expect(validUpdate.status).toBe(200);
    const updatedTpl = (await validUpdate.json()) as TemplateDetailDto;
    expect(updatedTpl.revision).toBe(2);

    const exportYamlRes = await app1.request(`/api/templates/${cloned.id}/export?format=yaml`, {
      headers: { Cookie: cookie },
    });
    expect(exportYamlRes.status).toBe(200);
    const yamlContent = await exportYamlRes.text();

    const importTplRes = await app1.request('/api/templates/import', {
      method: 'POST',
      headers: authedHeaders,
      body: JSON.stringify({ content: yamlContent, format: 'yaml', nameOverride: 'Imported YAML' }),
    });
    expect(importTplRes.status).toBe(201);

    // 6. Profile creation + template in-use delete protection
    const profileRes = await app1.request('/api/profiles', {
      method: 'POST',
      headers: authedHeaders,
      body: JSON.stringify({
        name: 'MacBook Pro',
        templateId: cloned.id,
        sourceIds: [src.id],
        includeAllManualNodes: true,
      }),
    });
    expect(profileRes.status).toBe(201);
    const profile = (await profileRes.json()) as ProfileDetailDto;
    expect(profile.token.length).toBeGreaterThan(20);
    expect(profile.urls.mihomo).toContain(`/sub/${profile.token}?target=mihomo`);

    const deleteInUseRes = await app1.request(`/api/templates/${cloned.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    expect(deleteInUseRes.status).toBe(409);

    // 7. /sub/:token (Mihomo, Sing-box via UA, Base64, ETag 304, headers)
    const mihomoRes = await app1.request(`/sub/${profile.token}`, {
      headers: { 'User-Agent': 'clash-verge/v2.2.3' },
    });
    expect(mihomoRes.status).toBe(200);
    expect(mihomoRes.headers.get('content-type')).toContain('text/yaml');
    expect(mihomoRes.headers.get('profile-title')).toMatch(/^base64:/);
    expect(mihomoRes.headers.get('x-subdeck-target')).toBe('mihomo');
    expect(mihomoRes.headers.get('x-subdeck-nodes')).toBe('4');
    expect(mihomoRes.headers.get('subscription-userinfo')).toContain('upload=1073741824');
    expect(mihomoRes.headers.get('profile-update-interval')).toBe('6');
    const etag = mihomoRes.headers.get('etag');
    expect(etag).toBeTruthy();

    const notModifiedRes = await app1.request(`/sub/${profile.token}`, {
      headers: {
        'User-Agent': 'clash-verge/v2.2.3',
        'If-None-Match': etag!,
      },
    });
    expect(notModifiedRes.status).toBe(304);

    const singboxRes = await app1.request(`/sub/${profile.token}?download=1`, {
      headers: { 'User-Agent': 'SFA/1.12.0' },
    });
    expect(singboxRes.status).toBe(200);
    expect(singboxRes.headers.get('x-subdeck-target')).toBe('singbox');
    expect(singboxRes.headers.get('content-disposition')).toContain('attachment;');
    const singboxJson = (await singboxRes.json()) as {
      route: { rule_set: Array<{ url?: string }> };
    };
    expect(
      singboxJson.route.rule_set.some(
        (rs) => rs.url === 'https://sub.example.com/ruleset/acl-ban-ad.json',
      ),
    ).toBe(true);

    const base64Res = await app1.request(`/sub/${profile.token}?target=base64`);
    expect(base64Res.status).toBe(200);
    expect(base64Res.headers.get('x-subdeck-target')).toBe('base64');

    // Wait for non-blocking telemetry updates to flush before verifying accessCount
    await Promise.all(pendingTasks);
    const profileAfterRes = await app1.request(`/api/profiles/${profile.id}`, {
      headers: { Cookie: cookie },
    });
    const profileAfter = (await profileAfterRes.json()) as ProfileDetailDto;
    expect(profileAfter.accessCount).toBe(4);

    // 8. /ruleset/acl-ban-ad.json live converter + cache
    const rsMiss = await app1.request('/ruleset/acl-ban-ad.json');
    expect(rsMiss.status).toBe(200);
    expect(rsMiss.headers.get('x-subdeck-ruleset-cache')).toBe('MISS');
    const rsJson = (await rsMiss.json()) as {
      version: number;
      rules: Array<Record<string, unknown>>;
    };
    expect(rsJson.version).toBe(3);
    expect(rsJson.rules.length).toBeGreaterThan(0);

    const rsHit = await app1.request('/ruleset/acl-ban-ad.json');
    expect(rsHit.status).toBe(200);
    expect(rsHit.headers.get('x-subdeck-ruleset-cache')).toBe('HIT');

    // 9. Passphrase backup export -> inspect -> restore into a fresh DB with a DIFFERENT APP_SECRET
    const backupRes = await app1.request('/api/backup/export', {
      method: 'POST',
      headers: authedHeaders,
      body: JSON.stringify({ passphrase: 'MyBackupPassword#99', includeSnapshots: true }),
    });
    expect(backupRes.status).toBe(200);
    const backupEnvelope = (await backupRes.json()) as unknown;

    const runtime2 = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => runtime2.close?.());
    await seedBuiltinTemplates(runtime2);

    const app2 = createApp({
      dbRuntime: runtime2,
      appSecret: 'completely-different-server-2-secret-key',
      runtime: 'node',
      fetchFn: mockFetch,
      publicBaseUrl: 'https://sub2.example.com',
    });

    await app2.request('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'NewServerPassword123!' }),
    });
    const login2 = await app2.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'NewServerPassword123!' }),
    });
    const cookie2 = extractCookie(login2.headers.get('set-cookie'));

    const badInspect = await app2.request('/api/backup/inspect', {
      method: 'POST',
      headers: { Cookie: cookie2, 'Content-Type': 'application/json' },
      body: JSON.stringify({ backup: backupEnvelope, passphrase: 'wrong-password' }),
    });
    expect(badInspect.status).toBe(400);

    const goodInspect = await app2.request('/api/backup/inspect', {
      method: 'POST',
      headers: { Cookie: cookie2, 'Content-Type': 'application/json' },
      body: JSON.stringify({ backup: backupEnvelope, passphrase: 'MyBackupPassword#99' }),
    });
    expect(goodInspect.status).toBe(200);
    const inspectData = (await goodInspect.json()) as {
      encrypted: boolean;
      counts: { sources: number; snapshots: number; manualNodes: number; profiles: number };
    };
    expect(inspectData.encrypted).toBe(true);
    expect(inspectData.counts).toMatchObject({
      sources: 1,
      snapshots: 1,
      manualNodes: 1,
      profiles: 1,
    });

    const restoreRes = await app2.request('/api/backup/restore', {
      method: 'POST',
      headers: { Cookie: cookie2, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        backup: backupEnvelope,
        passphrase: 'MyBackupPassword#99',
        mode: 'replace',
      }),
    });
    expect(restoreRes.status).toBe(200);

    // Verify restored profile token works immediately on server 2 (re-encrypted under server 2 APP_SECRET)
    const restoredSubRes = await app2.request(`/sub/${profile.token}?target=mihomo`);
    expect(restoredSubRes.status).toBe(200);
    expect(restoredSubRes.headers.get('x-subdeck-nodes')).toBe('4');

    const restoredSourceRes = await app2.request(`/api/sources/${src.id}`, {
      headers: { Cookie: cookie2 },
    });
    expect(restoredSourceRes.status).toBe(200);
    const restoredSource = (await restoredSourceRes.json()) as SourceDetailDto;
    expect(restoredSource.url).toBe('https://airport.example.com/sub?token=secret');
  });

  it('exposes ruleMirror settings, applies default mirror on /sub/:token & preview, supports ?mirror= override, and updates ETag', async () => {
    const runtime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => runtime.close?.());
    await seedBuiltinTemplates(runtime);

    const app = createApp({
      dbRuntime: runtime,
      appSecret: 'mirror-test-secret-key-0001',
      runtime: 'node',
      publicBaseUrl: 'https://sub.example.com',
    });

    const setupRes = await app.request('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'StrongPassword123!' }),
    });
    expect(setupRes.status).toBe(201);
    const cookie = extractCookie(setupRes.headers.get('set-cookie'));
    const authedHeaders = { Cookie: cookie, 'Content-Type': 'application/json' };

    // Default settings should enable jsdelivr-testingcf
    const getSettingsRes = await app.request('/api/system/settings', {
      headers: { Cookie: cookie },
    });
    expect(getSettingsRes.status).toBe(200);
    const defaultSettings = (await getSettingsRes.json()) as {
      ruleMirror: string;
      ruleMirrorProxyPrefix: string | null;
    };
    expect(defaultSettings.ruleMirror).toBe('jsdelivr-testingcf');
    expect(defaultSettings.ruleMirrorProxyPrefix).toBeNull();

    // Add a manual node + profile
    await app.request('/api/manual-nodes/import-uri', {
      method: 'POST',
      headers: authedHeaders,
      body: JSON.stringify({
        input: 'ss://YWVzLTEyOC1nY206bXlwYXNz@hk.example.com:8443#%E9%A6%99%E6%B8%AF%20HK%2001',
      }),
    });

    const profileRes = await app.request('/api/profiles', {
      method: 'POST',
      headers: authedHeaders,
      body: JSON.stringify({
        name: 'Mirror Test',
        templateId: 'builtin-openclash-general',
        includeAllManualNodes: true,
      }),
    });
    expect(profileRes.status).toBe(201);
    const profile = (await profileRes.json()) as ProfileDetailDto;

    // Default /sub/:token uses testingcf.jsdelivr.net
    const subDefault = await app.request(`/sub/${profile.token}?target=mihomo`);
    expect(subDefault.status).toBe(200);
    const etagDefault = subDefault.headers.get('etag');
    const bodyDefault = await subDefault.text();
    expect(bodyDefault).toContain('https://testingcf.jsdelivr.net/gh/');

    // ?mirror=off restores raw.githubusercontent.com and changes ETag
    const subOff = await app.request(`/sub/${profile.token}?target=mihomo&mirror=off`);
    expect(subOff.status).toBe(200);
    const etagOff = subOff.headers.get('etag');
    expect(etagOff).not.toBe(etagDefault);
    const bodyOff = await subOff.text();
    expect(bodyOff).toContain('https://raw.githubusercontent.com/');
    expect(bodyOff).not.toContain('testingcf.jsdelivr.net');

    // PATCH settings to ghproxy with custom prefix -> persists and changes ETag + preview output
    const patchRes = await app.request('/api/system/settings', {
      method: 'PATCH',
      headers: authedHeaders,
      body: JSON.stringify({
        ruleMirror: 'ghproxy',
        ruleMirrorProxyPrefix: 'https://gh-mirror.test',
      }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as {
      ruleMirror: string;
      ruleMirrorProxyPrefix: string | null;
    };
    expect(patched.ruleMirror).toBe('ghproxy');
    expect(patched.ruleMirrorProxyPrefix).toBe('https://gh-mirror.test');

    const subGhproxy = await app.request(`/sub/${profile.token}?target=singbox`);
    expect(subGhproxy.status).toBe(200);
    const sbDoc = (await subGhproxy.json()) as {
      route: { rule_set: Array<{ tag: string; url?: string; download_detour?: string }> };
    };
    const geositeCn = sbDoc.route.rule_set.find((rs) => rs.tag === 'geosite-cn');
    expect(geositeCn?.url).toBe(
      'https://gh-mirror.test/https://github.com/MetaCubeX/meta-rules-dat/raw/refs/heads/sing/geo/geosite/cn.srs',
    );
    expect(geositeCn?.download_detour).toBe('direct');

    // Template preview respects saved mirror setting
    const previewRes = await app.request('/api/templates/builtin-openclash-general/preview', {
      method: 'POST',
      headers: authedHeaders,
      body: JSON.stringify({
        target: 'mihomo',
        includeAllManualNodes: true,
      }),
    });
    expect(previewRes.status).toBe(200);
    const previewJson = (await previewRes.json()) as { content: string };
    expect(previewJson.content).toContain(
      'https://gh-mirror.test/https://raw.githubusercontent.com/',
    );
  });
});
