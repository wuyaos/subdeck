import { profiles, seedBuiltinTemplates } from '@subdeck/db';
import { createLocalDbRuntime } from '@subdeck/db/local';
import {
  type GlobalConfigV3,
  type NodePoolDto,
  REDACTED_SECRET_PLACEHOLDER,
  type StrategyExportV3,
} from '@subdeck/shared';
import type { ProfileDetailDto, TemplateDetailDto } from '@subdeck/shared/models';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { evaluateAndDispatchAlerts } from '../src/services/alerts/dispatch';
import { resetPullLogThrottleCache } from '../src/services/subscription/subscription.service';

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
  const fetchFn: typeof fetch = async (input) => {
    const urlStr =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const body = urlStr.includes('airport2')
      ? SAMPLE_SUB_YAML.replaceAll('hk1.example.com', 'hk2.example.com').replaceAll(
          'jp1.example.com',
          'jp2.example.com',
        )
      : SAMPLE_SUB_YAML;
    return new Response(body, { status: 200, headers: { 'Content-Type': 'text/yaml' } });
  };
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
  it('invalidates the ETag after removing an older manual node', async () => {
    const { app, dbRuntime, headers } = await createAuthedTestEnv();
    try {
      const ids: string[] = [];
      for (const name of ['hk', 'jp']) {
        const res = await app.request('/api/manual-nodes/import-uri', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            input: `ss://YWVzLTEyOC1nY206bXlwYXNz@${name}.example.com:8443#${name}`,
          }),
        });
        ids.push(((await res.json()) as { items: { id: string }[] }).items[0]?.id ?? '');
      }
      const res = await app.request('/api/profiles', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'ETag',
          templateId: 'builtin-openclash-general',
          includeAllManualNodes: true,
        }),
      });
      const url = `/sub/${((await res.json()) as ProfileDetailDto).token}?target=mihomo`;
      const first = await app.request(url);
      expect(await first.text()).toContain('hk.example.com');
      const etag = first.headers.get('etag') ?? '';
      expect(etag).toBeTruthy();
      await app.request(`/api/manual-nodes/${ids[0]}`, { method: 'DELETE', headers });
      const next = await app.request(url, { headers: { 'If-None-Match': etag } });
      expect(next.status).toBe(200);
      const body = await next.text();
      expect(body).not.toContain('hk.example.com');
      expect(body).toContain('jp.example.com');
      expect(next.headers.get('etag')).not.toBe(etag);
    } finally {
      dbRuntime.close?.();
    }
  });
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
      const pullLogs = (await pullLogsRes.json()) as {
        total: number;
        items: Array<{ category: string }>;
      };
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

      // A referenced pool must not silently expand the subscription.
      const poolPath = `/api/pools/${pool.id}`;
      const deletePool = () => app.request(poolPath, { method: 'DELETE', headers });
      expect((await deletePool()).status).toBe(409);
      const bound = await app.request(`/api/profiles/${profile.id}`, { headers });
      expect(((await bound.json()) as ProfileDetailDto).poolId).toBe(pool.id);
      expect(
        (
          await app.request(`/api/profiles/${profile.id}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ poolId: null }),
          })
        ).status,
      ).toBe(200);
      expect((await deletePool()).status).toBe(200);

      const profAfter = await app.request(`/api/profiles/${profile.id}`, { headers });
      const profAfterBody = (await profAfter.json()) as ProfileDetailDto;
      expect(profAfterBody.poolId).toBeNull();

      // Even after detaching pool (poolId = null), /sub/:token continues using global cleaning_config
      const subDetached1 = await app.request(`/sub/${profile.token}`, {
        headers: { 'User-Agent': 'clash-verge/2.0' },
      });
      expect(subDetached1.status).toBe(200);
      const detachedEtag1 = subDetached1.headers.get('etag') ?? '';
      await app.request('/api/settings/cleaning', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ stripInfoNodes: true }),
      });
      const subDetached2 = await app.request(`/sub/${profile.token}`, {
        headers: { 'User-Agent': 'clash-verge/2.0', 'If-None-Match': detachedEtag1 },
      });
      expect(subDetached2.status).toBe(200);
      expect(subDetached2.headers.get('etag')).not.toBe(detachedEtag1);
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
      const expRes = await app.request(`/api/templates/${builtin.id}/export?format=v3`, {
        headers,
      });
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
      const cfgLogs = (await cfgLogsRes.json()) as {
        total: number;
        items: Array<{ category: string }>;
      };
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
      if (!masked.profiles[0]) throw new Error('Expected exported profile');
      masked.profiles[0].name = 'Phone Renamed';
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

  it('P0 #1: profile with poolId=null and empty sourceIds falls back to all enabled sources on /sub/:token', async () => {
    const { app, dbRuntime, headers } = await createAuthedTestEnv();
    try {
      const srcRes = await app.request('/api/sources', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Default Airport',
          kind: 'subscription',
          url: 'https://airport.example.com/sub',
          syncNow: true,
        }),
      });
      expect(srcRes.status).toBe(201);

      // Default OutputsPage creation shape: no poolId and empty sourceIds
      const profRes = await app.request('/api/profiles', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Default All Sources',
          templateId: 'builtin-youko-standard',
          defaultTarget: 'mihomo',
          poolId: null,
          sourceIds: [],
        }),
      });
      expect(profRes.status).toBe(201);
      const prof = (await profRes.json()) as ProfileDetailDto;

      const subRes = await app.request(`/sub/${prof.token}?target=mihomo`, {
        headers: { 'User-Agent': 'clash-verge/v2.0.0' },
      });
      expect(subRes.status).toBe(200);
      const yaml = await subRes.text();
      expect(yaml).toContain('🇭🇰 香港 01');
      expect(yaml).toContain('🇯🇵 日本 01');
    } finally {
      dbRuntime.close?.();
    }
  });

  it('P0 #2 & P1 #6: config-v3 masks alertWebhookUrl, imports systemSettings, rolls back atomically on invalid FK, resets builtin overrides, and never stores redacted manual credentials', async () => {
    const { app, dbRuntime, headers } = await createAuthedTestEnv();
    try {
      // Configure probe webhook URL + a source + a manual node + modify built-in template
      const putProbe = await app.request('/api/settings/probe', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          enabled: false,
          cron: '0 4 * * *',
          alertWebhookUrl:
            'https://api.telegram.org/bot12345:SUPER_SECRET_TOKEN/sendMessage?chat_id=1',
          alertOnExpiryDays: 5,
        }),
      });
      expect(putProbe.status).toBe(200);

      const srcRes = await app.request('/api/sources', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Keep Me Airport',
          kind: 'subscription',
          url: 'https://keep.example.com/sub?k=v',
          syncNow: true,
        }),
      });
      expect(srcRes.status).toBe(201);

      const manRes = await app.request('/api/manual-nodes/import-uri', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          input: 'trojan://my-real-secret-pass@manual.example.com:443#ManualTrojan',
          tags: ['home'],
          enabled: true,
        }),
      });
      expect(manRes.status).toBe(201);
      const manData = (await manRes.json()) as { items: Array<{ id: string }> };
      const manualId = manData.items[0]?.id ?? '';
      expect(manualId).toBeTruthy();

      // Modify built-in template
      const tplBefore = (await (
        await app.request('/api/templates/builtin-youko-standard', { headers })
      ).json()) as TemplateDetailDto;
      const modifiedIr = {
        ...tplBefore.ir,
        customRules: [
          ...tplBefore.ir.customRules,
          {
            id: 'cr-will-reset',
            type: 'DOMAIN',
            value: 'reset-me.example.com',
            target: { kind: 'builtin', target: 'DIRECT' },
            position: 'top',
            noResolve: false,
            enabled: true,
          },
        ],
      };
      const patchTpl = await app.request('/api/templates/builtin-youko-standard', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ revision: tplBefore.revision, ir: modifiedIr }),
      });
      expect(patchTpl.status).toBe(200);

      // P1 #10 check: GET modified builtin returns officialIr for baseline diffing
      const tplModified = (await (
        await app.request('/api/templates/builtin-youko-standard', { headers })
      ).json()) as TemplateDetailDto;
      expect(tplModified.isModified).toBe(true);
      expect(tplModified.officialIr).toBeDefined();
      expect(tplModified.officialIr?.customRules.some((r) => r.id === 'cr-will-reset')).toBe(false);

      // Masked export must redact probe_config.alertWebhookUrl AND manual node password
      const exportRes = await app.request('/api/backup/config-v3/export', {
        method: 'POST',
        headers,
        body: JSON.stringify({ maskSecrets: true }),
      });
      expect(exportRes.status).toBe(200);
      const exported = (await exportRes.json()) as GlobalConfigV3;
      const exportedProbeCfg = exported.systemSettings?.probe_config as Record<string, unknown>;
      expect(exportedProbeCfg?.alertWebhookUrl).toBe(REDACTED_SECRET_PLACEHOLDER);
      expect(exported.manualNodes[0]?.config.password).toBe(REDACTED_SECRET_PLACEHOLDER);

      // Merge import updates non-secret systemSettings (alertOnExpiryDays) while preserving real alertWebhookUrl
      exportedProbeCfg.alertOnExpiryDays = 9;
      const mergeRes = await app.request('/api/backup/config-v3/import', {
        method: 'POST',
        headers,
        body: JSON.stringify({ config: exported, mode: 'merge' }),
      });
      expect(mergeRes.status).toBe(200);

      const probeAfterMerge = (await (
        await app.request('/api/settings/probe', { headers })
      ).json()) as { config: { alertWebhookUrl: string | null; alertOnExpiryDays: number } };
      expect(probeAfterMerge.config.alertOnExpiryDays).toBe(9);
      expect(probeAfterMerge.config.alertWebhookUrl).toBe(
        'https://api.telegram.org/bot12345:SUPER_SECRET_TOKEN/sendMessage?chat_id=1',
      );

      // Replace import with broken FK (non-existent templateId) MUST fail 400 and leave existing data untouched!
      const brokenConfig: GlobalConfigV3 = {
        ...exported,
        profiles: [
          {
            id: 'prof-broken-fk',
            name: 'Broken',
            description: '',
            token: 'token-broken-fk',
            templateId: 'non-existent-template-id',
            poolId: null,
            sourceIds: [],
            includeAllManualNodes: true,
            manualNodeIds: [],
            defaultTarget: 'mihomo',
            defaultPlatform: 'all',
            enabled: true,
            autoSyncOnFetch: false,
            queryOverrides: {},
          },
        ],
      };
      const brokenRes = await app.request('/api/backup/config-v3/import', {
        method: 'POST',
        headers,
        body: JSON.stringify({ config: brokenConfig, mode: 'replace' }),
      });
      expect(brokenRes.status).toBe(400);

      // Existing source MUST still exist (atomic rollback / upfront validation prevented wipe!)
      const sourcesAfterFail = (await (await app.request('/api/sources', { headers })).json()) as {
        items: Array<{ name: string }>;
      };
      expect(sourcesAfterFail.items.some((s) => s.name === 'Keep Me Airport')).toBe(true);

      // Replace import with overrideIr=null resets built-in override AND clears redacted manual password with warning
      const replaceTarget: GlobalConfigV3 = {
        ...exported,
        templates: exported.templates.map((t) =>
          t.id === 'builtin-youko-standard' ? { ...t, overrideIr: null } : t,
        ),
      };
      const replaceRes = await app.request('/api/backup/config-v3/import', {
        method: 'POST',
        headers,
        body: JSON.stringify({ config: replaceTarget, mode: 'replace' }),
      });
      expect(replaceRes.status).toBe(200);
      const replaceBody = (await replaceRes.json()) as { ok: boolean; warnings: string[] };
      expect(replaceBody.warnings.some((w) => w.includes('ManualTrojan'))).toBe(true);

      const tplAfterReplace = (await (
        await app.request('/api/templates/builtin-youko-standard', { headers })
      ).json()) as TemplateDetailDto;
      expect(tplAfterReplace.isModified).toBe(false);
      expect(tplAfterReplace.ir.customRules.some((r) => r.id === 'cr-will-reset')).toBe(false);

      const manAfterReplace = (await (
        await app.request(`/api/manual-nodes/${manualId}`, { headers })
      ).json()) as { config?: { password?: string } };
      expect(manAfterReplace.config?.password).not.toBe(REDACTED_SECRET_PLACEHOLDER);
      expect(manAfterReplace.config?.password).toBe('');
    } finally {
      dbRuntime.close?.();
    }
  });

  it('P1 #7: pull audit log throttle is non-starving across 10-minute intervals', async () => {
    resetPullLogThrottleCache();
    vi.useFakeTimers();
    const { app, dbRuntime, headers } = await createAuthedTestEnv();
    try {
      const baseTime = new Date('2026-06-01T00:00:00.000Z').getTime();
      vi.setSystemTime(baseTime);

      const profRes = await app.request('/api/profiles', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Throttle Test',
          templateId: 'builtin-youko-standard',
          defaultTarget: 'mihomo',
        }),
      });
      const prof = (await profRes.json()) as ProfileDetailDto;

      // Pull #1 at t = 0 -> logged (count = 1)
      await app.request(`/sub/${prof.token}?target=mihomo`, {
        headers: { 'User-Agent': 'clash-verge/v2.0.0' },
      });
      await Promise.resolve();

      // Pull #2 at t = +5 min -> throttled (count stays 1)
      vi.setSystemTime(baseTime + 5 * 60 * 1000);
      await app.request(`/sub/${prof.token}?target=mihomo`, {
        headers: { 'User-Agent': 'clash-verge/v2.0.0' },
      });
      await Promise.resolve();

      // Pull #3 at t = +11 min (> 10 min since Pull #1, even though < 10 min since Pull #2!) -> MUST log (count = 2)
      vi.setSystemTime(baseTime + 11 * 60 * 1000);
      await app.request(`/sub/${prof.token}?target=mihomo`, {
        headers: { 'User-Agent': 'clash-verge/v2.0.0' },
      });
      await Promise.resolve();

      const pullLogsRes = await app.request('/api/system/audit-logs?category=pull', { headers });
      const pullLogs = (await pullLogsRes.json()) as { total: number };
      expect(pullLogs.total).toBe(2);
    } finally {
      vi.useRealTimers();
      resetPullLogThrottleCache();
      dbRuntime.close?.();
    }
  });

  it('P1 #8, #9, #10: /ruleset/*.list avoids JSON cache collision, useGlobalCleaning preview works, PATCH profile returns poolName, and probe/alert audit logs persist', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:', autoMigrate: true });
    await seedBuiltinTemplates(dbRuntime);
    const fetchFn: typeof fetch = async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('Telegram.yaml')) {
        return new Response(
          `payload:\n  - 'DOMAIN-SUFFIX,t.me'\n  - 'IP-CIDR,91.108.4.0/22,no-resolve'\n`,
          { status: 200, headers: { 'Content-Type': 'text/yaml' } },
        );
      }
      if (url.includes('webhook.example.com')) {
        return new Response('ok', { status: 200 });
      }
      return new Response(SAMPLE_SUB_YAML, {
        status: 200,
        headers: {
          'Content-Type': 'text/yaml',
          'subscription-userinfo': 'upload=100; download=900; total=1000; expire=1700000000',
        },
      });
    };

    const deps = {
      dbRuntime,
      appSecret: 'test-stage2-p1-secret-0123456789abcdef',
      runtime: 'node' as const,
      fetchFn,
    };
    const app = createApp(deps);
    try {
      const setupRes = await app.request('/api/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'StrongPassword#2026' }),
      });
      const cookie = (setupRes.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
      const headers = { Cookie: cookie, 'Content-Type': 'application/json' };

      // P1 #8: Request .json FIRST (populates cache), then .list -> MUST return plain text list, not cached JSON!
      const jsonRes = await app.request('/ruleset/youko-bm-telegram.json');
      expect(jsonRes.status).toBe(200);
      expect(jsonRes.headers.get('content-type')).toContain('application/json');

      const listRes = await app.request('/ruleset/youko-bm-telegram.list');
      expect(listRes.status).toBe(200);
      expect(listRes.headers.get('content-type')).toContain('text/plain');
      const listText = await listRes.text();
      expect(listText).toContain('DOMAIN-SUFFIX,t.me');
      expect(listText).toContain('IP-CIDR,91.108.4.0/22,no-resolve');
      expect(listText).not.toContain('payload:');

      // Add source + sync (with high traffic usage so alert fires)
      const srcRes = await app.request('/api/sources', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'High Usage Airport',
          kind: 'subscription',
          url: 'https://airport.example.com/sub',
          syncNow: true,
        }),
      });
      expect(srcRes.status).toBe(201);

      // P1 #9: Template preview with useGlobalCleaning=true uses global cleaning_config without poolId
      const previewRes = await app.request('/api/templates/builtin-youko-standard/preview', {
        method: 'POST',
        headers,
        body: JSON.stringify({ target: 'mihomo', useGlobalCleaning: true }),
      });
      expect(previewRes.status).toBe(200);
      const previewBody = (await previewRes.json()) as {
        cleaningSource?: string;
        content: string;
      };
      expect(previewBody.cleaningSource).toBe('global');
      // Default global in-place cleaning renames HK 01 -> 🇭🇰 香港 01 and strips info nodes
      expect(previewBody.content).toContain('香港');
      expect(previewBody.content).toContain('日本');
      expect(previewBody.content).not.toContain('剩余流量：100GB');

      // P2: PATCH /api/profiles/:id returns poolName
      const poolRes = await app.request('/api/pools', {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'My Named Pool' }),
      });
      const pool = (await poolRes.json()) as NodePoolDto;
      const profRes = await app.request('/api/profiles', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Pool Output',
          templateId: 'builtin-youko-standard',
          poolId: pool.id,
        }),
      });
      const prof = (await profRes.json()) as ProfileDetailDto;
      const patchProf = await app.request(`/api/profiles/${prof.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ name: 'Pool Output Updated' }),
      });
      expect(patchProf.status).toBe(200);
      const patchedProf = (await patchProf.json()) as ProfileDetailDto;
      expect(patchedProf.poolName).toBe('My Named Pool');

      // P1 #10: probe ingest writes category='probe' audit log
      const ingestRes = await app.request('/api/probes/ingest', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          items: [
            {
              dedupKey: 'vless|hk1.example.com|443',
              alive: true,
              latencyMs: 55,
              uptimeScore: 100,
              exitIp: '1.2.3.4',
              exitRegion: 'HK',
              cfStatus: 'ok_same',
              cfRegion: 'HK',
              cnRedirect: false,
              ispType: 'residential',
              isNativeIp: true,
              fraudScore: 5,
              speedKbps: null,
              checkedAt: Date.now(),
              checks: {},
            },
          ],
        }),
      });
      expect(ingestRes.status).toBe(200);

      // P1 #10: alert dispatch writes category='alert' audit log
      await app.request('/api/settings/probe', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          alertWebhookUrl: 'https://webhook.example.com/hook',
          alertOnTrafficPercent: 80,
          alertOnExpiryDays: 7,
        }),
      });
      await evaluateAndDispatchAlerts(deps, 'subscription_sync');

      const probeLogs = (await (
        await app.request('/api/system/audit-logs?category=probe', { headers })
      ).json()) as { total: number };
      expect(probeLogs.total).toBeGreaterThanOrEqual(1);

      const alertLogs = (await (
        await app.request('/api/system/audit-logs?category=alert', { headers })
      ).json()) as { total: number };
      expect(alertLogs.total).toBeGreaterThanOrEqual(1);
    } finally {
      dbRuntime.close?.();
    }
  });

  it('probes existing sources with draft customUserAgent via POST /api/sources/:id/probe and clears ETag on UA change', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:', autoMigrate: true });
    await seedBuiltinTemplates(dbRuntime);
    const seenRequests: Array<{ ua: string; ifNoneMatch: string | null }> = [];
    const base64Hy2 = Buffer.from(
      'hysteria2://pass123@hy2.example.com:35000/?sni=www.apple.com&insecure=0#US%20Hy2\n',
      'utf8',
    ).toString('base64');
    const clashYaml = `
proxies:
  - name: "US Hy2"
    type: hysteria2
    server: hy2.example.com
    port: 35000
    password: pass123
    sni: www.apple.com
    skip-cert-verify: true
`;
    const app = createApp({
      dbRuntime,
      appSecret: 'test-probe-ua-secret-0123456789abcdef',
      runtime: 'node',
      fetchFn: async (_input, init) => {
        const hdrs = new Headers(init?.headers);
        const ua = hdrs.get('user-agent') ?? '';
        const ifNoneMatch = hdrs.get('if-none-match');
        seenRequests.push({ ua, ifNoneMatch });
        if (ua.toLowerCase().includes('clash')) {
          return new Response(clashYaml, {
            status: 200,
            headers: { 'Content-Type': 'text/yaml', ETag: '"etag-clash"' },
          });
        }
        return new Response(base64Hy2, {
          status: 200,
          headers: { 'Content-Type': 'text/plain', ETag: '"etag-b64"' },
        });
      },
    });
    try {
      const setupRes = await app.request('/api/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'StrongPassword#2026' }),
      });
      const cookie = (setupRes.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
      const headers = { Cookie: cookie, 'Content-Type': 'application/json' };

      const createRes = await app.request('/api/sources', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Hy2 Airport',
          kind: 'subscription',
          url: 'https://airport.example.com/sub',
        }),
      });
      expect(createRes.status).toBe(201);
      const { id: sourceId } = (await createRes.json()) as { id: string };

      // 1. Probe existing source with default UA -> base64-uri + hy2 warning hint
      const probeDefault = await app.request(`/api/sources/${sourceId}/probe`, {
        method: 'POST',
        headers,
        body: JSON.stringify({}),
      });
      expect(probeDefault.status).toBe(200);
      const defBody = (await probeDefault.json()) as {
        format: string;
        effectiveUserAgent: string;
        protocolCounts: Record<string, number>;
        warnings: string[];
      };
      expect(defBody.format).toBe('base64-uri');
      expect(defBody.protocolCounts.hysteria2).toBe(1);
      expect(defBody.warnings.some((w) => w.includes('clash-verge'))).toBe(true);

      // 2. Probe existing source with draft clash-verge UA -> clash-yaml without modifying DB
      const probeClash = await app.request(`/api/sources/${sourceId}/probe`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ customUserAgent: 'clash-verge/v2.2.3' }),
      });
      expect(probeClash.status).toBe(200);
      const clashBody = (await probeClash.json()) as {
        format: string;
        effectiveUserAgent: string;
        warnings: string[];
      };
      expect(clashBody.format).toBe('clash-yaml');
      expect(clashBody.effectiveUserAgent).toBe('clash-verge/v2.2.3');
      expect(clashBody.warnings).toEqual([]);

      // 3. Updating customUserAgent clears ETag and manual sync skips If-None-Match
      await app.request(`/api/sources/${sourceId}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ customUserAgent: 'clash-verge/v2.2.3' }),
      });
      seenRequests.length = 0;
      const syncRes = await app.request(`/api/sources/${sourceId}/sync`, {
        method: 'POST',
        headers,
      });
      expect(syncRes.status).toBe(200);
      expect(seenRequests[0]?.ua).toBe('clash-verge/v2.2.3');
      expect(seenRequests[0]?.ifNoneMatch).toBeNull();
    } finally {
      dbRuntime.close?.();
    }
  });

  it('applies orthogonal ?multi_port_pack query param on /sub/:token and varies ETag accordingly', async () => {
    const { app, dbRuntime, headers } = await createAuthedTestEnv();
    try {
      await app.request('/api/sources', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'MultiPort Src',
          kind: 'subscription',
          url: 'https://airport.example.com/sub',
          syncNow: true,
        }),
      });

      const profRes = await app.request('/api/profiles', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Orthogonal MultiPort',
          templateId: 'builtin-youko-standard',
          defaultTarget: 'mihomo',
        }),
      });
      expect(profRes.status).toBe(201);
      const prof = (await profRes.json()) as ProfileDetailDto;

      const baseRes = await app.request(`/sub/${prof.token}?target=mihomo`);
      expect(baseRes.status).toBe(200);
      const baseYaml = await baseRes.text();
      const baseEtag = baseRes.headers.get('etag');
      expect(baseYaml).not.toContain('port: 17890');
      expect(baseYaml).not.toContain('port: 27890');

      const dualRes = await app.request(
        `/sub/${prof.token}?target=mihomo&multi_port_pack=ai-scraper-dual`,
      );
      expect(dualRes.status).toBe(200);
      const dualYaml = await dualRes.text();
      const dualEtag = dualRes.headers.get('etag');
      expect(dualYaml).toContain('port: 17890');
      expect(dualYaml).toContain('port: 27890');
      expect(dualEtag).not.toBe(baseEtag);

      const singleRes = await app.request(
        `/sub/${prof.token}?target=mihomo&multi_port_pack=ai-isolated-single`,
      );
      expect(singleRes.status).toBe(200);
      const singleYaml = await singleRes.text();
      expect(singleYaml).toContain('port: 17890');
      expect(singleYaml).not.toContain('port: 27890');

      // ?block_quic=0 disables QUIC blocking and varies ETag
      expect(baseYaml).toContain('AND,((NETWORK,UDP),(DST-PORT,443)),REJECT-DROP');
      const noQuicRes = await app.request(`/sub/${prof.token}?target=mihomo&block_quic=0`);
      expect(noQuicRes.status).toBe(200);
      const noQuicYaml = await noQuicRes.text();
      expect(noQuicYaml).not.toContain('DST-PORT,443');
      expect(noQuicRes.headers.get('etag')).not.toBe(baseEtag);
    } finally {
      dbRuntime.close?.();
    }
  });

  it('reflects prefixTag updates and clearing immediately in /sub/:token output and ETag', async () => {
    const { app, dbRuntime, headers } = await createAuthedTestEnv();
    try {
      const srcRes = await app.request('/api/sources', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'OrigAirport',
          prefixTag: 'ShortTag',
          kind: 'subscription',
          url: 'https://airport.example.com/sub',
          syncNow: true,
        }),
      });
      expect(srcRes.status).toBe(201);
      const src = (await srcRes.json()) as { id: string };

      // Add a second source so autoHideSingleSource shows [sourceLabel] on multi-source pools
      const src2Res = await app.request('/api/sources', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'SecondAirport',
          kind: 'subscription',
          url: 'https://airport2.example.com/sub',
          syncNow: true,
        }),
      });
      expect(src2Res.status).toBe(201);

      const profRes = await app.request('/api/profiles', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'PrefixTag Test',
          templateId: 'builtin-openclash-general',
          defaultTarget: 'mihomo',
        }),
      });
      expect(profRes.status).toBe(201);
      const prof = (await profRes.json()) as ProfileDetailDto;

      const withTagRes = await app.request(`/sub/${prof.token}?target=mihomo`);
      const withTagYaml = await withTagRes.text();
      const withTagEtag = withTagRes.headers.get('etag');
      expect(withTagYaml).toContain('[ShortTag]');

      // Clear prefixTag back to empty string -> falls back to source name and rotates ETag
      const patchRes = await app.request(`/api/sources/${src.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ prefixTag: '' }),
      });
      expect(patchRes.status).toBe(200);

      const clearedRes = await app.request(`/sub/${prof.token}?target=mihomo`);
      const clearedYaml = await clearedRes.text();
      const clearedEtag = clearedRes.headers.get('etag');
      expect(clearedYaml).not.toContain('[ShortTag]');
      expect(clearedYaml).toContain('[OrigAirport]');
      expect(clearedEtag).not.toBe(withTagEtag);
    } finally {
      dbRuntime.close?.();
    }
  });

  it('rotates ETag on same-timestamp imported pools with different filters, rejects missing poolId on import/inspect/preview/sub, and guards sole-source deletion', async () => {
    const { app, headers, dbRuntime } = await createAuthedTestEnv();
    try {
      const src1Res = await app.request('/api/sources', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'PoolSrc1',
          kind: 'subscription',
          url: 'https://airport.example.com/sub',
          syncNow: true,
        }),
      });
      expect(src1Res.status).toBe(201);
      const src1 = (await src1Res.json()) as { id: string };

      const src2Res = await app.request('/api/sources', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'PoolSrc2',
          kind: 'subscription',
          url: 'https://airport2.example.com/sub',
          syncNow: true,
        }),
      });
      expect(src2Res.status).toBe(201);

      // Export current config and import two same-source pools with different region filters
      // in ONE batch (identical updatedAt timestamp)
      const expRes = await app.request('/api/backup/config-v3/export', {
        method: 'POST',
        headers,
        body: JSON.stringify({ maskSecrets: false }),
      });
      expect(expRes.status).toBe(200);
      const exported = (await expRes.json()) as GlobalConfigV3;

      const badImport = await app.request('/api/backup/config-v3/import', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mode: 'merge',
          config: {
            ...exported,
            profiles: [
              {
                id: 'prof-dangling-check',
                name: 'Broken Pool Profile',
                token: 'tok-broken-pool-123456',
                templateId: 'builtin-openclash-general',
                poolId: 'pool-does-not-exist',
                defaultTarget: 'mihomo',
                defaultPlatform: 'auto',
                sourceIds: [],
                includeAllManualNodes: true,
                manualNodeIds: [],
                queryOverrides: {},
              },
            ],
          },
        }),
      });
      expect(badImport.status).toBe(400);
      const badJson = (await badImport.json()) as { code?: string };
      expect(badJson.code).toBe('POOL_NOT_FOUND');

      const goodImport = await app.request('/api/backup/config-v3/import', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mode: 'merge',
          config: {
            ...exported,
            nodePools: [
              {
                id: 'pool-hk-same-ts',
                name: 'HK Only',
                description: '',
                sourceIds: [src1.id],
                includeAllManualNodes: false,
                manualNodeIds: [],
                onlyQuality: false,
                regions: ['HK'],
                excludeRegions: [],
                sortOrder: 0,
                createdAt: 1000,
                updatedAt: 1000,
              },
              {
                id: 'pool-jp-same-ts',
                name: 'JP Only',
                description: '',
                sourceIds: [src1.id],
                includeAllManualNodes: false,
                manualNodeIds: [],
                onlyQuality: false,
                regions: ['JP'],
                excludeRegions: [],
                sortOrder: 1,
                createdAt: 1000,
                updatedAt: 1000,
              },
            ],
          },
        }),
      });
      expect(goodImport.status).toBe(200);

      // Profile bound to HK pool -> fetch ETag -> switch to same-timestamp JP pool -> must NOT 304
      const profRes = await app.request('/api/profiles', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'SameTs Pool ETag',
          templateId: 'builtin-openclash-general',
          poolId: 'pool-hk-same-ts',
          defaultTarget: 'mihomo',
        }),
      });
      expect(profRes.status).toBe(201);
      const prof = (await profRes.json()) as ProfileDetailDto;

      const hkSub = await app.request(`/sub/${prof.token}?target=mihomo`);
      expect(hkSub.status).toBe(200);
      const hkEtag = hkSub.headers.get('etag');
      expect(hkEtag).toBeTruthy();
      expect(await hkSub.text()).toContain('hk1.example.com');

      const switchRes = await app.request(`/api/profiles/${prof.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ poolId: 'pool-jp-same-ts' }),
      });
      expect(switchRes.status).toBe(200);

      const jpSub = await app.request(`/sub/${prof.token}?target=mihomo`, {
        headers: { 'If-None-Match': hkEtag as string },
      });
      expect(jpSub.status).toBe(200);
      expect(jpSub.headers.get('etag')).not.toBe(hkEtag);
      const jpBody = await jpSub.text();
      expect(jpBody).toContain('jp1.example.com');
      expect(jpBody).not.toContain('hk1.example.com');

      // inspectCleanedNodes: missing poolId returns 404; valid inspect returns alive/untested/blockReasons
      const badInspect = await app.request('/api/pools/inspect?poolId=nonexistent-pool', {
        headers,
      });
      expect(badInspect.status).toBe(404);

      const okInspect = await app.request('/api/pools/inspect', { headers });
      expect(okInspect.status).toBe(200);
      const inspectData = (await okInspect.json()) as {
        counts: { alive: number; untested: number; blockReasons: Record<string, number> };
      };
      expect(typeof inspectData.counts.alive).toBe('number');
      expect(inspectData.counts.untested).toBeGreaterThan(0);
      expect(inspectData.counts.blockReasons.info_node).toBeGreaterThanOrEqual(1);

      // preview API: returns previewNodes on valid pool and 404 on missing poolId
      const okPrev = await app.request('/api/templates/builtin-openclash-general/preview', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          poolId: 'pool-hk-same-ts',
          useGlobalCleaning: true,
          target: 'mihomo',
        }),
      });
      expect(okPrev.status).toBe(200);
      const okPrevData = (await okPrev.json()) as { previewNodes?: Array<{ name: string }> };
      expect(okPrevData.previewNodes?.length).toBeGreaterThan(0);

      const badPrev = await app.request('/api/templates/builtin-openclash-general/preview', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          poolId: 'nonexistent-pool',
          useGlobalCleaning: true,
          target: 'mihomo',
        }),
      });
      expect(badPrev.status).toBe(404);

      // Unpooled profile solely bound to src1 blocks deleting src1 with 409 SOURCE_IN_USE
      const soleProfRes = await app.request('/api/profiles', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Sole Source Profile',
          templateId: 'builtin-openclash-general',
          sourceIds: [src1.id],
          defaultTarget: 'mihomo',
        }),
      });
      expect(soleProfRes.status).toBe(201);
      const delSrcBlocked = await app.request(`/api/sources/${src1.id}`, {
        method: 'DELETE',
        headers,
      });
      expect(delSrcBlocked.status).toBe(409);
      const delSrcJson = (await delSrcBlocked.json()) as { code?: string };
      expect(delSrcJson.code).toBe('SOURCE_IN_USE');

      // Dangling poolId on /sub/:token must fail-closed with 409 POOL_NOT_FOUND
      await dbRuntime.db
        .update(profiles)
        .set({ poolId: 'pool-deleted-out-of-band' })
        .where(eq(profiles.id, prof.id));
      const danglingSub = await app.request(`/sub/${prof.token}?target=mihomo`);
      expect(danglingSub.status).toBe(409);
      const danglingJson = (await danglingSub.json()) as { code?: string };
      expect(danglingJson.code).toBe('POOL_NOT_FOUND');
    } finally {
      dbRuntime.close?.();
    }
  });
});
