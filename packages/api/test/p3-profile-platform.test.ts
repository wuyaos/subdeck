import { seedBuiltinTemplates } from '@subdeck/db';
import { createLocalDbRuntime } from '@subdeck/db/local';
import type { PlatformRole } from '@subdeck/shared';
import type { ProfileDetailDto, TemplateDetailDto } from '@subdeck/shared/models';
import { OPENCLASH_MULTIPORT_TEMPLATE_IR } from '@subdeck/shared/presets';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src';
import { executeMcpTool } from '../src/services/mcp/handlers';
import { resolveProfilePlatform } from '../src/services/subscription/profile-platform';

function extractCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0] ?? '';
}

describe('P3 resolveProfilePlatform priority', () => {
  it('?platform= 查询参数优先于一切', () => {
    expect(
      resolveProfilePlatform({
        queryParam: 'mobile',
        profileDefault: 'router',
        overridePlatform: 'desktop',
      }),
    ).toBe('mobile');
    expect(resolveProfilePlatform({ queryParam: 'all', profileDefault: 'router' })).toBe('all');
    expect(resolveProfilePlatform({ queryParam: 'auto', profileDefault: 'router' })).toBe('auto');
  });

  it("profile.defaultPlatform（且 !== 'auto'）高于 queryOverrides.platform", () => {
    expect(
      resolveProfilePlatform({
        profileDefault: 'router',
        overridePlatform: 'desktop',
      }),
    ).toBe('router');
    expect(resolveProfilePlatform({ profileDefault: 'mobile' })).toBe('mobile');
  });

  it("'auto' 不生效，回退到 queryOverrides.platform", () => {
    expect(resolveProfilePlatform({ profileDefault: 'auto', overridePlatform: 'desktop' })).toBe(
      'desktop',
    );
    expect(resolveProfilePlatform({ profileDefault: 'auto' })).toBeUndefined();
  });

  it('全部缺省时返回 undefined（交给 UA 自动识别，等价现状）', () => {
    expect(resolveProfilePlatform({})).toBeUndefined();
    expect(resolveProfilePlatform({ overridePlatform: undefined })).toBeUndefined();
  });
});

describe('P3 profile.defaultPlatform integration (GET /sub/:token)', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  /** PROCESS-NAME 规则同时含 Windows/mac 与 Android 值：router 应整条剔除，desktop/mobile 各保留其一。 */
  async function setupAppWithPlatformRule() {
    const runtime = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => runtime.close?.());
    await seedBuiltinTemplates(runtime);

    const app = createApp({
      dbRuntime: runtime,
      appSecret: 'p3-platform-default-secret-01',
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

    // 手动节点：保证编译产物有节点内容
    const importNodeRes = await app.request('/api/manual-nodes/import-uri', {
      method: 'POST',
      headers: authedHeaders,
      body: JSON.stringify({
        input: 'ss://YWVzLTEyOC1nY206bXlwYXNz@hk.example.com:8443#%E9%A6%99%E6%B8%AF%20HK%2001',
      }),
    });
    expect(importNodeRes.status).toBe(201);

    // 自建模板：在预设多口模板上加跨平台 PROCESS-NAME 规则
    const ir = structuredClone(OPENCLASH_MULTIPORT_TEMPLATE_IR);
    ir.customRules = [
      {
        id: 'cr-proc',
        enabled: true,
        position: 'top',
        type: 'PROCESS-NAME',
        value: 'Weixin.exe',
        values: ['Weixin.exe', 'com.tencent.mm'],
        ports: ['main', 'ai'],
        target: { kind: 'builtin', target: 'DIRECT' },
      },
    ];
    const createTplRes = await app.request('/api/templates', {
      method: 'POST',
      headers: authedHeaders,
      body: JSON.stringify({ name: 'P3 Platform Tpl', ir }),
    });
    expect(createTplRes.status).toBe(201);
    const tpl = (await createTplRes.json()) as TemplateDetailDto;

    return { app, authedHeaders, templateId: tpl.id, runtime };
  }

  async function createProfileWithDefaultPlatform(
    app: ReturnType<typeof createApp>,
    authedHeaders: Record<string, string>,
    templateId: string,
    defaultPlatform: PlatformRole,
  ): Promise<ProfileDetailDto> {
    const res = await app.request('/api/profiles', {
      method: 'POST',
      headers: authedHeaders,
      body: JSON.stringify({
        name: 'P3 Plat Profile',
        templateId,
        includeAllManualNodes: true,
        defaultPlatform,
      }),
    });
    expect(res.status).toBe(201);
    const detail = (await res.json()) as ProfileDetailDto;
    expect(detail.defaultPlatform).toBe(defaultPlatform);
    return detail;
  }

  it('applies the saved platform and global cleaning to MCP previews, with explicit all overriding router', async () => {
    const { app, authedHeaders, templateId, runtime } = await setupAppWithPlatformRule();
    const profile = await createProfileWithDefaultPlatform(
      app,
      authedHeaders,
      templateId,
      'router',
    );
    for (const target of ['rules-flat', 'mihomo']) {
      const preview = async (platform?: string) =>
        (await executeMcpTool(
          'subdeck_compile_preview',
          { profileId: profile.id, target, platform },
          {
            deps: {
              dbRuntime: runtime,
              appSecret: 'p3-platform-default-secret-01',
              runtime: 'node',
            },
            publicBaseUrl: 'https://sub.example.com',
          },
        )) as { cleaningSource: string; text?: string; content?: string };
      const router = await preview();
      expect(router.cleaningSource).toBe('global');
      expect(router.text ?? router.content).not.toContain('Weixin.exe');
      const all = await preview('all');
      expect(all.text ?? all.content).toContain('Weixin.exe');
    }
  });

  it('defaultPlatform=router 时无 ?platform= 与 ?platform=router 逐字节一致，且可被 ?platform=mobile 覆盖', async () => {
    const { app, authedHeaders, templateId } = await setupAppWithPlatformRule();
    const profile = await createProfileWithDefaultPlatform(
      app,
      authedHeaders,
      templateId,
      'router',
    );
    const ua = { 'User-Agent': 'clash-verge/v2.2.3' };

    // A：不带查询参数 → profile.defaultPlatform=router 生效
    const resA = await app.request(`/sub/${profile.token}`, { headers: ua });
    expect(resA.status).toBe(200);
    const textA = await resA.text();
    expect(textA).not.toContain('Weixin.exe');
    expect(textA).not.toContain('com.tencent.mm');

    // B：显式 ?platform=router → 与 A 逐字节等价（含 ETag）
    const resB = await app.request(`/sub/${profile.token}?platform=router`, { headers: ua });
    expect(resB.status).toBe(200);
    const textB = await resB.text();
    expect(textB).toBe(textA);
    expect(resB.headers.get('etag')).toBe(resA.headers.get('etag'));

    // C：?platform=mobile 覆盖 'router' → Android 值保留
    const resC = await app.request(`/sub/${profile.token}?platform=mobile`, { headers: ua });
    expect(resC.status).toBe(200);
    const textC = await resC.text();
    expect(textC).not.toBe(textA);
    expect(textC).toContain('com.tencent.mm');
    expect(textC).not.toContain('Weixin.exe');

    // D：?platform=desktop → Windows 值保留
    const resD = await app.request(`/sub/${profile.token}?platform=desktop`, { headers: ua });
    expect(resD.status).toBe(200);
    const textD = await resD.text();
    expect(textD).toContain('Weixin.exe');
    expect(textD).not.toContain('com.tencent.mm');

    // E：?platform=all → 完全不过滤，两个值都在（证明 A 的差异来自 router 过滤）
    const resE = await app.request(`/sub/${profile.token}?platform=all`, { headers: ua });
    expect(resE.status).toBe(200);
    const textE = await resE.text();
    expect(textE).toContain('Weixin.exe');
    expect(textE).toContain('com.tencent.mm');
  });

  it("defaultPlatform='auto'（或缺省）保持现状：无 ?platform= 时不做平台过滤", async () => {
    const { app, authedHeaders, templateId } = await setupAppWithPlatformRule();
    const profile = await createProfileWithDefaultPlatform(app, authedHeaders, templateId, 'auto');
    const ua = { 'User-Agent': 'clash-verge/v2.2.3' };

    const resA = await app.request(`/sub/${profile.token}`, { headers: ua });
    expect(resA.status).toBe(200);
    const textA = await resA.text();

    const resAll = await app.request(`/sub/${profile.token}?platform=all`, { headers: ua });
    const textAll = await resAll.text();
    expect(textA).toBe(textAll);
    expect(textA).toContain('Weixin.exe');
    expect(textA).toContain('com.tencent.mm');
  });

  it('备份导出 → 恢复（跨 APP_SECRET）后 defaultPlatform 不丢且仍生效', async () => {
    const { app, authedHeaders, templateId } = await setupAppWithPlatformRule();
    const profile = await createProfileWithDefaultPlatform(
      app,
      authedHeaders,
      templateId,
      'router',
    );

    const backupRes = await app.request('/api/backup/export', {
      method: 'POST',
      headers: authedHeaders,
      body: JSON.stringify({ passphrase: 'MyBackupPassword#99' }),
    });
    expect(backupRes.status).toBe(200);
    const backupEnvelope = (await backupRes.json()) as unknown;

    const runtime2 = createLocalDbRuntime({ dbPath: ':memory:' });
    cleanups.push(() => runtime2.close?.());
    await seedBuiltinTemplates(runtime2);
    const app2 = createApp({
      dbRuntime: runtime2,
      appSecret: 'p3-restore-different-secret-02',
      runtime: 'node',
    });
    const setup2Res = await app2.request('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'StrongPassword123!' }),
    });
    expect(setup2Res.status).toBe(201);
    const cookie2 = extractCookie(setup2Res.headers.get('set-cookie'));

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

    const restoredRes = await app2.request(`/api/profiles/${profile.id}`, {
      headers: { Cookie: cookie2 },
    });
    expect(restoredRes.status).toBe(200);
    const restored = (await restoredRes.json()) as ProfileDetailDto;
    expect(restored.defaultPlatform).toBe('router');

    // 恢复后的 profile 无 ?platform= 时仍按 router 过滤
    const subRes = await app2.request(`/sub/${profile.token}`, {
      headers: { 'User-Agent': 'clash-verge/v2.2.3' },
    });
    expect(subRes.status).toBe(200);
    const subText = await subRes.text();
    expect(subText).not.toContain('com.tencent.mm');
    expect(subText).not.toContain('Weixin.exe');
  });
});
