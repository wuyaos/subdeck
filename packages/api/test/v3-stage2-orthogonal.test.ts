import { seedBuiltinTemplates } from '@subdeck/db';
import { createLocalDbRuntime } from '@subdeck/db/local';
import {
  type GlobalConfigV3,
  type NodePoolDto,
  REDACTED_SECRET_PLACEHOLDER,
  type StrategyExportV3,
} from '@subdeck/shared';
import type { ProfileDetailDto, TemplateDetailDto } from '@subdeck/shared/models';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';

const SAMPLE_SUB_YAML = `
proxies:
  - name: "剩余流量：100GB"
    type: vless
    server: info.example.com
    port: 443
    uuid: 11111111-1111-1111-1111-111111111111
  - name: "HK 01"
    type: vless
    server: hk1.example.com
    port: 443
    uuid: 11111111-1111-1111-1111-111111111111
  - name: "JP 01"
    type: trojan
    server: jp1.example.com
    port: 443
    password: secret-password-1
`;

async function createAuthedTestEnv() {
  const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:', autoMigrate: true });
  await seedBuiltinTemplates(dbRuntime);
  const fetchFn: typeof fetch = async () =>
    new Response(SAMPLE_SUB_YAML, { status: 200, headers: { 'Content-Type': 'text/yaml' } });
  const app = createApp({
    dbRuntime,
    appSecret: 'test-stage2-app-secret-0123456789abcdef',
    runtime: 'node',
    fetchFn,
  });

  const setupRes = await app.request('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'StrongPassword#2026' }),
  });
  expect(setupRes.status).toBe(201);
  const setCookie = setupRes.headers.get('set-cookie') ?? '';
  const cookie = setCookie.split(';')[0] ?? '';
  const headers = { Cookie: cookie, 'Content-Type': 'application/json' };
  return { app, dbRuntime, headers };
}

describe('V3 Stage 2: orthogonal APIs, builtin overrides, ETag, pull log throttle, and config.v3', () => {
  it('supports /api/pools CRUD, /api/settings/cleaning, /api/pools/inspect, and ETag invalidation on /sub/:token', async () => {
    const { app, dbRuntime, headers } = await createAuthedTestEnv();
    try {
      // 1. Add and sync a subscription source
      const srcRes = await app.request('/api/sources', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Airport One',
          kind: 'subscription',
          url: 'https://airport.example.com/sub?secret=topsecret',
          syncNow: true,
        }),
      });
      expect(srcRes.status).toBe(201);
      const src = (await srcRes.json()) as { id: string };

      // 2. Create a virtual node pool
      const poolRes = await app.request('/api/pools', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'All Clean Pool',
          description: 'Daily pool',
          sourceIds: [src.id],
          includeAllManualNodes: true,
          onlyQuality: false,
        }),
      });
      expect(poolRes.status).toBe(201);
      const pool = (await poolRes.json()) as NodePoolDto;

      // 3. Inspect cleaned nodes (stripInfoNodes=true by default filters out "剩余流量：100GB")
      const inspectRes = await app.request(`/api/pools/inspect?poolId=${pool.id}&status=all`, {
        headers,
      });
      expect(inspectRes.status).toBe(200);
      const inspectBody = (await inspectRes.json()) as {
        counts: { available: number; blocked: number };
      };
      expect(inspectBody.counts.available).toBe(2);
      expect(inspectBody.counts.blocked).toBe(1);

      // 4. Bind profile to pool
      const profRes = await app.request('/api/profiles', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Router',
          templateId: 'builtin-youko-standard',
          poolId: pool.id,
          defaultTarget: 'mihomo',
        }),
      });
      expect(profRes.status).toBe(201);
      const profile = (await profRes.json()) as ProfileDetailDto;
      expect(profile.poolId).toBe(pool.id);
      expect(profile.poolName).toBe('All Clean Pool');

      // 5. Fetch /sub/:token -> ETag #1, and second pull with same UA is throttled (only 1 pull log)
      const sub1 = await app.request(`/sub/${profile.token}`, {
        headers: { 'User-Agent': 'clash-verge/2.0' },
      });
      expect(sub1.status).toBe(200);
      const etag1 = sub1.headers.get('etag') ?? '';
      expect(etag1.length).toBeGreaterThan(2);

      // Wait briefly for unawaited background telemetry promise
      await new Promise((r) => setTimeout(r, 40));

      const sub2 = await app.request(`/sub/${profile.token}`, {
        headers: { 'User-Agent': 'clash-verge/2.0', 'If-None-Match': etag1 },
      });
      expect(sub2.status).toBe(304);
      await new Promise((r) => setTimeout(r, 40));

      // Different UA writes a second pull log immediately
      const sub3 = await app.request(`/sub/${profile.token}`, {
        headers: { 'User-Agent': 'Shadowrocket/2.2' },
      });
      expect(sub3.status).toBe(200);
      await new Promise((r) => setTimeout(r, 40));

      const pullLogsRes = await app.request('/api/system/audit-logs?category=pull', { headers });
      expect(pullLogsRes.status).toBe(200);
      const pullLogs = (await pullLogsRes.json()) as { total: number; items: Array<{ category: string }> };
      expect(pullLogs.total).toBe(2);
      expect(pullLogs.items.every((i) => i.category === 'pull')).toBe(true);

      // 6. Updating global cleaning_config MUST invalidate /sub/:token ETag!
      const cleanPatch = await app.request('/api/settings/cleaning', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ stripInfoNodes: false }),
      });
      expect(cleanPatch.status).toBe(200);

      const subAfterClean = await app.request(`/sub/${profile.token}`, {
        headers: { 'User-Agent': 'clash-verge/2.0', 'If-None-Match': etag1 },
      });
      expect(subAfterClean.status).toBe(200);
      expect(subAfterClean.headers.get('etag')).not.toBe(etag1);

      // 7. Deleting pool detaches profile cleanly
      const delPool = await app.request(`/api/pools/${pool.id}`, { method: 'DELETE', headers });
      expect(delPool.status).toBe(200);
      const delBody = (await delPool.json()) as { ok: boolean; detachedProfiles: number };
      expect(delBody.detachedProfiles).toBe(1);

      const profAfter = await app.request(`/api/profiles/${profile.id}`, { headers });
      const profAfterBody = (await profAfter.json()) as ProfileDetailDto;
      expect(profAfterBody.poolId).toBeNull();
    } finally {
      dbRuntime.close?.();
    }
  });

  it('supports built-in template in-place override, /reset, v3 export/import, rules-flat, and audit config filter/clear', async () => {
    const { app, dbRuntime, headers } = await createAuthedTestEnv();
    try {
      const getBuiltin = await app.request('/api/templates/builtin-youko-standard', { headers });
      expect(getBuiltin.status).toBe(200);
      const builtin = (await getBuiltin.json()) as TemplateDetailDto;
      expect(builtin.isBuiltin).toBe(true);
      expect(builtin.isModified).toBe(false);

      // In-place override on built-in preset
      const nextIr = structuredClone(builtin.ir);
      nextIr.customRules.push({
        id: 'cr-v3-test',
        enabled: true,
        position: 'top',
        type: 'DOMAIN',
        value: 'v3-override.example.com',
        target: { kind: 'builtin', target: 'DIRECT' },
      });

      const putRes = await app.request(`/api/templates/${builtin.id}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ revision: builtin.revision, ir: nextIr }),
      });
      expect(putRes.status).toBe(200);
      const overridden = (await putRes.json()) as TemplateDetailDto;
      expect(overridden.isModified).toBe(true);
      expect(overridden.revision).toBe(builtin.revision + 1);
      expect(overridden.ir.customRules.some((r) => r.id === 'cr-v3-test')).toBe(true);

      // Rules-flat preview includes overridden custom rule
      const flatRes = await app.request(`/api/templates/${builtin.id}/rules-flat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ target: 'mihomo' }),
      });
      expect(flatRes.status).toBe(200);
      const flatBody = (await flatRes.json()) as { text: string; cleaningSource: string };
      expect(flatBody.text).toContain('DOMAIN,v3-override.example.com,DIRECT');
      expect(flatBody.cleaningSource).toBe('template');

      // Export subdeck.strategy.v3 & import back
      const expRes = await app.request(`/api/templates/${builtin.id}/export?format=v3`, { headers });
      expect(expRes.status).toBe(200);
      const exported = (await expRes.json()) as StrategyExportV3;
      expect(exported.schema).toBe('subdeck.strategy.v3');
      expect(exported.strategy.ir.customRules.some((r) => r.id === 'cr-v3-test')).toBe(true);

      const impRes = await app.request('/api/templates/import', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          content: JSON.stringify(exported),
          format: 'json',
          nameOverride: 'Imported V3 Strategy',
        }),
      });
      expect(impRes.status).toBe(201);
      const imported = (await impRes.json()) as TemplateDetailDto;
      expect(imported.name).toBe('Imported V3 Strategy');
      expect(imported.isBuiltin).toBe(false);

      // Reset built-in preset -> isModified=false and revision increments again
      const resetRes = await app.request(`/api/templates/${builtin.id}/reset`, {
        method: 'POST',
        headers,
      });
      expect(resetRes.status).toBe(200);
      const resetTpl = (await resetRes.json()) as TemplateDetailDto;
      expect(resetTpl.isModified).toBe(false);
      expect(resetTpl.revision).toBe(overridden.revision + 1);
      expect(resetTpl.ir.customRules.some((r) => r.id === 'cr-v3-test')).toBe(false);

      // Virtual `config` audit log group includes template/profile/system categories & DELETE clears logs
      const cfgLogsRes = await app.request('/api/system/audit-logs?category=config', { headers });
      expect(cfgLogsRes.status).toBe(200);
      const cfgLogs = (await cfgLogsRes.json()) as { total: number; items: Array<{ category: string }> };
      expect(cfgLogs.total).toBeGreaterThan(0);
      expect(
        cfgLogs.items.every((i) =>
          ['template', 'profile', 'manual_node', 'backup', 'system'].includes(i.category),
        ),
      ).toBe(true);

      const clearRes = await app.request('/api/system/audit-logs', { method: 'DELETE', headers });
      expect(clearRes.status).toBe(200);
      const afterClear = (await (
        await app.request('/api/system/audit-logs', { headers })
      ).json()) as { total: number };
      expect(afterClear.total).toBe(0);
    } finally {
      dbRuntime.close?.();
    }
  });

  it('exports masked subdeck.config.v3 and protects existing secrets on merge import', async () => {
    const { app, dbRuntime, headers } = await createAuthedTestEnv();
    try {
      const srcRes = await app.request('/api/sources', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Secret Airport',
          kind: 'subscription',
          url: 'https://secret-airport.example.com/sub?key=real-secret',
          syncNow: false,
        }),
      });
      const src = (await srcRes.json()) as { id: string };

      const profRes = await app.request('/api/profiles', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Phone',
          templateId: 'builtin-youko-standard',
          sourceIds: [src.id],
        }),
      });
      const prof = (await profRes.json()) as ProfileDetailDto;

      // Masked export must redact URLs and profile token
      const maskedRes = await app.request('/api/backup/config-v3/export', {
        method: 'POST',
        headers,
        body: JSON.stringify({ maskSecrets: true }),
      });
      expect(maskedRes.status).toBe(200);
      const masked = (await maskedRes.json()) as GlobalConfigV3;
      expect(masked.schema).toBe('subdeck.config.v3');
      expect(masked.masked).toBe(true);
      expect(masked.sources[0]?.url).toBe(REDACTED_SECRET_PLACEHOLDER);
      expect(masked.profiles[0]?.token).toBe(REDACTED_SECRET_PLACEHOLDER);

      // Modify profile name in exported masked config and import with mode=merge
      masked.profiles[0]!.name = 'Phone Renamed';
      const mergeRes = await app.request('/api/backup/config-v3/import', {
        method: 'POST',
        headers,
        body: JSON.stringify({ config: masked, mode: 'merge' }),
      });
      expect(mergeRes.status).toBe(200);
      const mergeBody = (await mergeRes.json()) as { ok: boolean; warnings: string[] };
      expect(mergeBody.ok).toBe(true);
      expect(mergeBody.warnings).toHaveLength(0);

      // Existing profile token MUST still work untouched!
      const profDetail = (await (
        await app.request(`/api/profiles/${prof.id}`, { headers })
      ).json()) as ProfileDetailDto;
      expect(profDetail.name).toBe('Phone Renamed');
      expect(profDetail.token).toBe(prof.token);

      // Replace mode with masked config MUST emit a warning
      const replaceRes = await app.request('/api/backup/config-v3/import', {
        method: 'POST',
        headers,
        body: JSON.stringify({ config: masked, mode: 'replace' }),
      });
      expect(replaceRes.status).toBe(200);
      const replaceBody = (await replaceRes.json()) as { ok: boolean; warnings: string[] };
      expect(replaceBody.warnings.length).toBeGreaterThan(0);
    } finally {
      dbRuntime.close?.();
    }
  });
});
