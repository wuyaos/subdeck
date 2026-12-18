import { seedBuiltinTemplates } from '@subdeck/db';
import { createLocalDbRuntime } from '@subdeck/db/local';
import { REDACTED_SECRET_PLACEHOLDER } from '@subdeck/shared';
import type { ProfileDetailDto } from '@subdeck/shared/models';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { MCP_TOOL_CATALOG } from '../src/services/mcp/catalog';
import type { ProbeAdapter } from '../src/types';

const SAMPLE_SUB_YAML = `
proxies:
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

async function setupMcpEnv(
  options: { runtime?: 'node' | 'cloudflare-workers'; probeAdapter?: ProbeAdapter } = {},
) {
  const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:', autoMigrate: true });
  await seedBuiltinTemplates(dbRuntime);
  const app = createApp({
    dbRuntime,
    appSecret: 'test-stage3-mcp-secret-0123456789abcdef',
    runtime: options.runtime ?? 'cloudflare-workers',
    probeAdapter: options.probeAdapter,
    fetchFn: async () =>
      new Response(SAMPLE_SUB_YAML, { status: 200, headers: { 'Content-Type': 'text/yaml' } }),
  });

  const setupRes = await app.request('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'StrongPassword#2026' }),
  });
  const cookie = (setupRes.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  const adminHeaders = { Cookie: cookie, 'Content-Type': 'application/json' };

  const rotRes = await app.request('/api/mcp/rotate-token', {
    method: 'POST',
    headers: adminHeaders,
  });
  expect(rotRes.status).toBe(200);
  const { token: mcpToken } = (await rotRes.json()) as { token: string };
  expect(mcpToken.startsWith('sdm_')).toBe(true);

  const callMcp = async (
    method: string,
    params?: Record<string, unknown>,
    tokenOverride?: string,
    extraHeaders?: Record<string, string>,
  ) => {
    const res = await app.request('/api/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(tokenOverride !== undefined
          ? tokenOverride
            ? { Authorization: `Bearer ${tokenOverride}` }
            : {}
          : { Authorization: `Bearer ${mcpToken}` }),
        ...(extraHeaders ?? {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };

  return { app, dbRuntime, adminHeaders, cookie, mcpToken, callMcp };
}

describe('V3 Stage 3: Dual-Runtime Global MCP Server (18 tools)', () => {
  it('exposes exact 18 tools = 7 READ + 11 WRITE across 3 domains', () => {
    expect(MCP_TOOL_CATALOG).toHaveLength(18);
    expect(MCP_TOOL_CATALOG.filter((t) => t.access === 'read')).toHaveLength(7);
    expect(MCP_TOOL_CATALOG.filter((t) => t.access === 'write')).toHaveLength(11);
    expect(MCP_TOOL_CATALOG.filter((t) => t.domain === 'nodes')).toHaveLength(6);
    expect(MCP_TOOL_CATALOG.filter((t) => t.domain === 'strategies')).toHaveLength(6);
    expect(MCP_TOOL_CATALOG.filter((t) => t.domain === 'outputs')).toHaveLength(6);
  });

  it('enforces independent Bearer auth, 3-domain write gates (-32003), forced masked export, and skill.md', async () => {
    const { app, dbRuntime, adminHeaders, cookie, mcpToken, callMcp } = await setupMcpEnv();
    try {
      // 1. Disabled by default -> 403
      const disabledRes = await callMcp('initialize');
      expect(disabledRes.status).toBe(403);

      // Enable MCP (read-only initially)
      const enableRes = await app.request('/api/mcp/settings', {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ enabled: true }),
      });
      expect(enableRes.status).toBe(200);

      // Admin cookie without Bearer token MUST be rejected with 401
      const cookieOnly = await callMcp('initialize', undefined, '', { Cookie: cookie });
      expect(cookieOnly.status).toBe(401);

      // Wrong Bearer token -> 401
      const badToken = await callMcp('initialize', undefined, 'sdm_wrong_token');
      expect(badToken.status).toBe(401);

      // Streamable HTTP spec: GET /api/mcp -> 405, DELETE /api/mcp -> 204
      const getRes = await app.request('/api/mcp', { method: 'GET' });
      expect(getRes.status).toBe(405);
      const delRes = await app.request('/api/mcp', { method: 'DELETE' });
      expect(delRes.status).toBe(204);

      // Tolerant Authorization header parsing (bare token, duplicated Bearer, copied header label) still enforces exact hash match
      for (const rawAuth of [
        mcpToken,
        `Bearer Bearer ${mcpToken}`,
        `Authorization: Bearer ${mcpToken}`,
        `"Bearer ${mcpToken}"`,
      ]) {
        const res = await app.request('/api/mcp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: rawAuth },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: { protocolVersion: '2025-03-26' },
          }),
        });
        expect(res.status).toBe(200);
        const body = (await res.json()) as { result: { protocolVersion: string } };
        expect(body.result.protocolVersion).toBe('2025-03-26');
      }

      // Valid Bearer token -> initialize & tools/list (18)
      const initRes = await callMcp('initialize');
      expect(initRes.status).toBe(200);
      expect(
        (initRes.body as { result: { serverInfo: { name: string } } }).result.serverInfo.name,
      ).toBe('subdeck-mcp');

      const listRes = await callMcp('tools/list');
      expect((listRes.body as { result: { tools: unknown[] } }).result.tools).toHaveLength(18);

      // READ tool succeeds while all 3 write domains are off
      const overviewRes = await callMcp('tools/call', {
        name: 'subdeck_get_overview',
        arguments: {},
      });
      expect(overviewRes.status).toBe(200);
      expect(
        (overviewRes.body as { result: { structuredContent: { counts: { strategies: number } } } })
          .result.structuredContent.counts.strategies,
      ).toBeGreaterThan(0);

      // WRITE tool with domain off -> JSON-RPC -32003
      const deniedNodes = await callMcp('tools/call', {
        name: 'subdeck_update_cleaning',
        arguments: { maxRate: 2 },
      });
      expect((deniedNodes.body as { error: { code: number; message: string } }).error.code).toBe(
        -32003,
      );
      expect((deniedNodes.body as { error: { message: string } }).error.message).toContain('nodes');

      const deniedStrat = await callMcp('tools/call', {
        name: 'subdeck_upsert_rule_group',
        arguments: { schemeId: 'builtin-youko-standard', action: 'reorder', orderedIds: [] },
      });
      expect((deniedStrat.body as { error: { code: number } }).error.code).toBe(-32003);

      // Enable outputs domain and verify forced maskSecrets=true + no token leak on upsert_output
      await app.request('/api/mcp/settings', {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ writeOutputsAndSys: true }),
      });

      const createOut = await callMcp('tools/call', {
        name: 'subdeck_upsert_output',
        arguments: {
          action: 'create',
          name: 'iPhone SR',
          schemeId: 'builtin-youko-standard',
          defaultTarget: 'shadowrocket-conf',
        },
      });
      const outContent = (
        createOut.body as {
          result: { structuredContent: { profile: Record<string, unknown>; snapshotId: string } };
        }
      ).result.structuredContent;
      expect(outContent.snapshotId).toBeTruthy();
      expect(outContent.profile.tokenPrefix).toBeTruthy();
      expect(outContent.profile.token).toBeUndefined();
      expect(outContent.profile.urls).toBeUndefined();

      const expCfg = await callMcp('tools/call', {
        name: 'subdeck_io_global_config',
        arguments: { action: 'export' },
      });
      const cfgContent = (
        expCfg.body as {
          result: {
            structuredContent: {
              masked: boolean;
              profiles: Array<{ token: string }>;
              mcpConfig: { token: string };
            };
          };
        }
      ).result.structuredContent;
      expect(cfgContent.masked).toBe(true);
      expect(cfgContent.profiles[0]?.token).toBe(REDACTED_SECRET_PLACEHOLDER);
      expect(cfgContent.mcpConfig.token).toBe(REDACTED_SECRET_PLACEHOLDER);

      // GET /api/mcp/skill.md
      const skillRes = await app.request(
        '/api/mcp/skill.md?modules=read_before_write,snapshot_rollback&custom=Always+check+HK+nodes',
        { headers: adminHeaders },
      );
      expect(skillRes.status).toBe(200);
      const skillText = await skillRes.text();
      expect(skillText).toContain('subdeck-v3-operator');
      expect(skillText).toContain('Always check HK nodes');
      expect(skillRes.headers.get('content-disposition')).toContain('SKILL.md');
    } finally {
      dbRuntime.close?.();
    }
  });

  it('auto-snapshots before writes, excludes tokens/users, and rollback NEVER restores rotated tokens', async () => {
    const { app, dbRuntime, adminHeaders, callMcp } = await setupMcpEnv();
    try {
      await app.request('/api/mcp/settings', {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({
          enabled: true,
          writeNodesAndPools: true,
          writeStrategies: true,
          writeOutputsAndSys: true,
          autoSnapshotOnWrite: true,
        }),
      });

      // Create a profile and record its initial token
      const profRes = await app.request('/api/profiles', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          name: 'Original Name',
          templateId: 'builtin-youko-standard',
          defaultTarget: 'mihomo',
        }),
      });
      const profBefore = (await profRes.json()) as ProfileDetailDto;

      // Mutate cleaning_config via MCP -> triggers pre-write snapshot #1
      const mutClean = await callMcp('tools/call', {
        name: 'subdeck_update_cleaning',
        arguments: { maxRate: 3.5, stripInfoNodes: false },
      });
      const snapId = (mutClean.body as { result: { structuredContent: { snapshotId: string } } })
        .result.structuredContent.snapshotId;
      expect(snapId).toBeTruthy();

      // Rotate profile token AFTER snapshot #1 (simulating compromised-token rotation)
      const rotProf = await app.request(`/api/profiles/${profBefore.id}/rotate-token`, {
        method: 'POST',
        headers: adminHeaders,
      });
      const profRotated = (await rotProf.json()) as ProfileDetailDto;
      expect(profRotated.token).not.toBe(profBefore.token);

      // Update profile name via MCP
      await callMcp('tools/call', {
        name: 'subdeck_upsert_output',
        arguments: { action: 'update', profileId: profBefore.id, name: 'Mutated Name' },
      });

      // Roll back to snapshot #1 via MCP
      const rbRes = await callMcp('tools/call', {
        name: 'subdeck_rollback_snapshot',
        arguments: { action: 'rollback', snapshotId: snapId },
      });
      expect(
        (rbRes.body as { result: { structuredContent: { ok: boolean } } }).result.structuredContent
          .ok,
      ).toBe(true);

      // Verify cleaning_config and profile name were restored...
      const cleanAfter = (await (
        await app.request('/api/settings/cleaning', { headers: adminHeaders })
      ).json()) as { config: { maxRate: number; stripInfoNodes: boolean } };
      expect(cleanAfter.config.maxRate).toBe(0);
      expect(cleanAfter.config.stripInfoNodes).toBe(true);

      const profAfter = (await (
        await app.request(`/api/profiles/${profBefore.id}`, { headers: adminHeaders })
      ).json()) as ProfileDetailDto;
      expect(profAfter.name).toBe('Original Name');
      // ...AND verify the rotated token was NOT reverted back to the old revoked token!
      expect(profAfter.token).toBe(profRotated.token);
      expect(profAfter.token).not.toBe(profBefore.token);
    } finally {
      dbRuntime.close?.();
    }
  });

  it('handles subdeck_sync_and_probe gracefully on CF Workers and non-blocking on Node runtime', async () => {
    // 1. CF Workers (no probeAdapter) -> graceful unavailable_on_runtime
    const cf = await setupMcpEnv({ runtime: 'cloudflare-workers' });
    try {
      await cf.app.request('/api/mcp/settings', {
        method: 'PATCH',
        headers: cf.adminHeaders,
        body: JSON.stringify({ enabled: true, writeNodesAndPools: true }),
      });
      const cfSync = await cf.callMcp('tools/call', {
        name: 'subdeck_sync_and_probe',
        arguments: { runProbe: true },
      });
      const cfData = (
        cfSync.body as { result: { structuredContent: { probeStatus: string; message: string } } }
      ).result.structuredContent;
      expect(cfData.probeStatus).toBe('unavailable_on_runtime');
      expect(cfData.message).toContain('/api/probes/ingest');
    } finally {
      cf.dbRuntime.close?.();
    }

    // 2. Node runtime (with mock probeAdapter) -> started asynchronously
    const mockAdapter: ProbeAdapter = {
      getStatus: () => ({ available: true, corePath: '/usr/bin/mihomo' }),
      runProbe: async () => [],
    };
    const nodeEnv = await setupMcpEnv({ runtime: 'node', probeAdapter: mockAdapter });
    try {
      await nodeEnv.app.request('/api/mcp/settings', {
        method: 'PATCH',
        headers: nodeEnv.adminHeaders,
        body: JSON.stringify({ enabled: true, writeNodesAndPools: true }),
      });
      const nodeSync = await nodeEnv.callMcp('tools/call', {
        name: 'subdeck_sync_and_probe',
        arguments: { runProbe: true },
      });
      const nodeData = (nodeSync.body as { result: { structuredContent: { probeStatus: string } } })
        .result.structuredContent;
      expect(nodeData.probeStatus).toBe('started');
    } finally {
      nodeEnv.dbRuntime.close?.();
    }
  });

  it('P0 #2 & P0 #3: MCP config export masks alertWebhookUrl, and subdeck_sync_and_probe registers abort controller & releases lock cleanly', async () => {
    let observedSignal: AbortSignal | undefined;
    let releaseRun!: () => void;
    const runBlocked = new Promise<void>((resolve) => {
      releaseRun = resolve;
    });

    const mockAdapter: ProbeAdapter = {
      getStatus: () => ({ available: true, corePath: '/usr/bin/mihomo' }),
      runProbe: async (opts) => {
        observedSignal = opts.signal;
        await runBlocked;
        return [];
      },
    };

    const env = await setupMcpEnv({ runtime: 'node', probeAdapter: mockAdapter });
    try {
      await env.app.request('/api/mcp/settings', {
        method: 'PATCH',
        headers: env.adminHeaders,
        body: JSON.stringify({
          enabled: true,
          writeNodesAndPools: true,
          writeStrategies: true,
          writeOutputsAndSys: true,
        }),
      });

      // Configure secret webhook URL
      await env.app.request('/api/settings/probe', {
        method: 'PUT',
        headers: env.adminHeaders,
        body: JSON.stringify({
          alertWebhookUrl: 'https://hooks.slack.com/services/T000/B000/SECRET_KEY',
        }),
      });

      // P0 #2: MCP export masks alertWebhookUrl
      const expRes = await env.callMcp('tools/call', {
        name: 'subdeck_io_global_config',
        arguments: { action: 'export' },
      });
      const exported = (
        expRes.body as {
          result: {
            structuredContent: { systemSettings: { probe_config: { alertWebhookUrl: string } } };
          };
        }
      ).result.structuredContent;
      expect(exported.systemSettings.probe_config.alertWebhookUrl).toBe(
        REDACTED_SECRET_PLACEHOLDER,
      );

      // Add a source so probe has real targets
      await env.app.request('/api/sources', {
        method: 'POST',
        headers: env.adminHeaders,
        body: JSON.stringify({
          name: 'Probe Src',
          kind: 'subscription',
          url: 'https://airport.example.com/sub',
          syncNow: true,
        }),
      });

      // Start MCP async probe -> must register active run so /api/probes/abort can abort it!
      const startRes = await env.callMcp('tools/call', {
        name: 'subdeck_sync_and_probe',
        arguments: { runProbe: true },
      });
      const startData = (
        startRes.body as { result: { structuredContent: { probeStatus: string } } }
      ).result.structuredContent;
      expect(startData.probeStatus).toBe('started');

      // Wait briefly for microtask chain to enter runProbe
      await new Promise((r) => setTimeout(r, 20));
      expect(observedSignal).toBeDefined();
      expect(observedSignal?.aborted).toBe(false);

      const abortRes = await env.app.request('/api/probes/abort', {
        method: 'POST',
        headers: env.adminHeaders,
      });
      const abortBody = (await abortRes.json()) as { aborted: boolean };
      expect(abortBody.aborted).toBe(true);
      expect(observedSignal?.aborted).toBe(true);

      releaseRun();
      await new Promise((r) => setTimeout(r, 20));

      // Lock MUST have been released after completion
      const pluginsAfter = (await (
        await env.app.request('/api/probes/plugins', { headers: env.adminHeaders })
      ).json()) as { running: boolean };
      expect(pluginsAfter.running).toBe(false);
    } finally {
      releaseRun();
      env.dbRuntime.close?.();
    }
  });

  it('P1 #4 & P1 #5: preserves existing policy slot members, populates catalog ruleset sources, rolls back new custom templates+profiles atomically, and cleans orphan snapshots on validation failure', async () => {
    const env = await setupMcpEnv();
    try {
      await env.app.request('/api/mcp/settings', {
        method: 'PATCH',
        headers: env.adminHeaders,
        body: JSON.stringify({
          enabled: true,
          writeNodesAndPools: true,
          writeStrategies: true,
          writeOutputsAndSys: true,
          autoSnapshotOnWrite: true,
        }),
      });

      // P1 #4a: Renaming an existing select group preserves its existing members and type
      const beforeTpl = (await (
        await env.app.request('/api/templates/builtin-youko-standard', {
          headers: env.adminHeaders,
        })
      ).json()) as { ir: { groups: Array<{ id: string; type: string; members: unknown[] }> } };
      const targetGroup = beforeTpl.ir.groups.find(
        (g) => g.type === 'select' && g.members.length > 0,
      );
      expect(targetGroup).toBeDefined();
      if (!targetGroup) throw new Error('Expected a non-empty select group');

      const renameGroupRes = await env.callMcp('tools/call', {
        name: 'subdeck_upsert_policy_slot',
        arguments: {
          schemeId: 'builtin-youko-standard',
          action: 'upsert',
          slotId: targetGroup.id,
          name: 'Renamed Without Losing Members',
        },
      });
      expect((renameGroupRes.body as { result: { isError?: boolean } }).result.isError).toBeFalsy();

      const afterRenameTpl = (await (
        await env.app.request('/api/templates/builtin-youko-standard', {
          headers: env.adminHeaders,
        })
      ).json()) as {
        ir: { groups: Array<{ id: string; name: string; type: string; members: unknown[] }> };
      };
      const renamedGroup = afterRenameTpl.ir.groups.find((g) => g.id === targetGroup.id);
      expect(renamedGroup?.name).toBe('Renamed Without Losing Members');
      expect(renamedGroup?.type).toBe(targetGroup.type);
      expect(renamedGroup?.members).toEqual(targetGroup.members);

      // P1 #4b: Adding a catalog ruleset ID populates real mihomo/singbox sources; unknown ID fails cleanly without orphan snapshot
      const snapsBeforeInvalid = (await (
        await env.app.request('/api/mcp/snapshots', { headers: env.adminHeaders })
      ).json()) as { items: Array<{ id: string }> };

      const badRsRes = await env.callMcp('tools/call', {
        name: 'subdeck_upsert_rule_group',
        arguments: {
          schemeId: 'builtin-youko-standard',
          action: 'upsert_ruleset',
          itemId: 'completely-unknown-ruleset-id',
          target: { kind: 'builtin', target: 'DIRECT' },
        },
      });
      expect((badRsRes.body as { result: { isError?: boolean } }).result.isError).toBe(true);

      // P1 #5: Failed write tool MUST NOT leave an orphan snapshot
      const snapsAfterInvalid = (await (
        await env.app.request('/api/mcp/snapshots', { headers: env.adminHeaders })
      ).json()) as { items: Array<{ id: string }> };
      expect(snapsAfterInvalid.items).toHaveLength(snapsBeforeInvalid.items.length);

      // Clone built-in into a NEW custom template via MCP (produces snapshot before custom template exists!)
      const cloneRes = await env.callMcp('tools/call', {
        name: 'subdeck_io_strategy',
        arguments: {
          action: 'clone',
          schemeId: 'builtin-youko-standard',
          nameOverride: 'Temp Cloned Strategy',
        },
      });
      const cloneContent = (
        cloneRes.body as { result: { structuredContent: { snapshotId: string; id: string } } }
      ).result.structuredContent;
      const snapBeforeClone = cloneContent.snapshotId;
      const newTplId = cloneContent.id;
      expect(newTplId).toBeTruthy();

      // Add a known catalog ruleset (youko-bm-telegram) onto the cloned template after deleting it if present
      await env.callMcp('tools/call', {
        name: 'subdeck_upsert_rule_group',
        arguments: {
          schemeId: newTplId,
          action: 'delete_ruleset',
          itemId: 'youko-bm-telegram',
        },
      });
      const addCatRes = await env.callMcp('tools/call', {
        name: 'subdeck_upsert_rule_group',
        arguments: {
          schemeId: newTplId,
          action: 'upsert_ruleset',
          itemId: 'youko-bm-telegram',
          target: { kind: 'builtin', target: 'DIRECT' },
        },
      });
      expect((addCatRes.body as { result: { isError?: boolean } }).result.isError).toBeFalsy();
      const clonedDetail = (await (
        await env.app.request(`/api/templates/${newTplId}`, { headers: env.adminHeaders })
      ).json()) as {
        ir: { ruleSets: Array<{ id: string; sources: { mihomo?: { url: string } } }> };
      };
      const addedRs = clonedDetail.ir.ruleSets.find((r) => r.id === 'youko-bm-telegram');
      expect(addedRs?.sources.mihomo?.url).toContain('Telegram.yaml');

      // Create a NEW profile referencing the NEW custom template (FK dependency: profile -> template!)
      const newProfRes = await env.callMcp('tools/call', {
        name: 'subdeck_upsert_output',
        arguments: {
          action: 'create',
          name: 'Profile On Cloned Strategy',
          schemeId: newTplId,
        },
      });
      const newProfId = (
        newProfRes.body as { result: { structuredContent: { profile: { id: string } } } }
      ).result.structuredContent.profile.id;
      expect(newProfId).toBeTruthy();

      // P1 #5: Roll back to snapBeforeClone -> MUST atomically delete profile BEFORE deleting custom template (no FK error!)
      const rbRes = await env.callMcp('tools/call', {
        name: 'subdeck_rollback_snapshot',
        arguments: { action: 'rollback', snapshotId: snapBeforeClone },
      });
      expect((rbRes.body as { result: { isError?: boolean } }).result.isError).toBeFalsy();

      const tplGone = await env.app.request(`/api/templates/${newTplId}`, {
        headers: env.adminHeaders,
      });
      expect(tplGone.status).toBe(404);
      const profGone = await env.app.request(`/api/profiles/${newProfId}`, {
        headers: env.adminHeaders,
      });
      expect(profGone.status).toBe(404);
    } finally {
      env.dbRuntime.close?.();
    }
  });

  it('round-trips advanced policy slot matcher, qualitySort, healthCheck, orthogonal multiPortPack outputs, and cleaning presets', async () => {
    const env = await setupMcpEnv();
    try {
      await env.app.request('/api/mcp/settings', {
        method: 'PATCH',
        headers: env.adminHeaders,
        body: JSON.stringify({
          enabled: true,
          writeNodesAndPools: true,
          writeStrategies: true,
          writeOutputsAndSys: true,
          autoSnapshotOnWrite: true,
        }),
      });

      // 1. subdeck_upsert_policy_slot: round-trip all advanced matcher fields + qualitySort + healthCheck
      const upsertSlot = await env.callMcp('tools/call', {
        name: 'subdeck_upsert_policy_slot',
        arguments: {
          schemeId: 'builtin-youko-standard',
          action: 'upsert',
          slotId: 'ai-quality-custom',
          name: 'AI Pure Custom',
          groupType: 'fallback',
          regions: ['US', 'JP'],
          excludeRegions: ['HK', 'CN'],
          keywords: ['IEPL'],
          excludeKeywords: ['测试', '倍率'],
          maxMultiplier: 1.5,
          onlyAlive: true,
          excludeCfBlocked: true,
          excludeCnRedirect: true,
          maxFraudScore: 25,
          ispTypes: ['residential', 'business'],
          requireChecks: ['openai', 'claude'],
          requireAnyCheck: ['gemini', 'copilot'],
          preferActualRegion: true,
          minSurvivingNodes: 3,
          qualitySort: {
            enabled: true,
            prioritizeResidential: true,
            preferredChecks: ['openai', 'claude'],
          },
          healthCheck: {
            url: 'https://www.gstatic.com/generate_204',
            intervalSec: 180,
            toleranceMs: 80,
            timeoutMs: 5000,
            lazy: false,
            maxFailedTimes: 3,
            expectedStatus: '204',
          },
        },
      });
      expect((upsertSlot.body as { result: { isError?: boolean } }).result.isError).toBeFalsy();

      type GroupDetail = {
        id: string;
        name: string;
        type: string;
        members: Array<{
          kind: string;
          matcher?: Record<string, unknown>;
        }>;
        qualitySort?: {
          enabled: boolean;
          prioritizeResidential: boolean;
          preferredChecks: string[];
        };
        healthCheck?: {
          url?: string;
          intervalSec?: number;
          toleranceMs?: number;
          timeoutMs?: number;
          lazy?: boolean;
          maxFailedTimes?: number;
          expectedStatus?: string;
        };
      };

      const tplAfterSlot = (await (
        await env.app.request('/api/templates/builtin-youko-standard', {
          headers: env.adminHeaders,
        })
      ).json()) as { ir: { groups: GroupDetail[] } };
      const customSlot = tplAfterSlot.ir.groups.find((g) => g.id === 'ai-quality-custom');
      expect(customSlot).toBeDefined();
      expect(customSlot?.name).toBe('AI Pure Custom');
      expect(customSlot?.type).toBe('fallback');
      const matcher = customSlot?.members.find((m) => m.kind === 'dynamic')?.matcher;
      expect(matcher).toMatchObject({
        regions: ['US', 'JP'],
        excludeRegions: ['HK', 'CN'],
        keywords: ['IEPL'],
        excludeKeywords: ['测试', '倍率'],
        maxMultiplier: 1.5,
        onlyAlive: true,
        excludeCfBlocked: true,
        excludeCnRedirect: true,
        maxFraudScore: 25,
        ispTypes: ['residential', 'business'],
        requireChecks: ['openai', 'claude'],
        requireAnyCheck: ['gemini', 'copilot'],
        preferActualRegion: true,
        minSurvivingNodes: 3,
      });
      expect(customSlot?.qualitySort).toEqual({
        enabled: true,
        prioritizeResidential: true,
        preferredChecks: ['openai', 'claude'],
      });
      expect(customSlot?.healthCheck).toEqual({
        url: 'https://www.gstatic.com/generate_204',
        intervalSec: 180,
        toleranceMs: 80,
        timeoutMs: 5000,
        lazy: false,
        maxFailedTimes: 3,
        expectedStatus: '204',
      });

      // Nullable clearing on existing slot: maxMultiplier=null, maxFraudScore=null, qualitySort=null, healthCheck=null
      const clearSlot = await env.callMcp('tools/call', {
        name: 'subdeck_upsert_policy_slot',
        arguments: {
          schemeId: 'builtin-youko-standard',
          action: 'upsert',
          slotId: 'ai-quality-custom',
          maxMultiplier: null,
          maxFraudScore: null,
          qualitySort: null,
          healthCheck: null,
        },
      });
      expect((clearSlot.body as { result: { isError?: boolean } }).result.isError).toBeFalsy();

      const tplAfterClear = (await (
        await env.app.request('/api/templates/builtin-youko-standard', {
          headers: env.adminHeaders,
        })
      ).json()) as { ir: { groups: GroupDetail[] } };
      const clearedSlot = tplAfterClear.ir.groups.find((g) => g.id === 'ai-quality-custom');
      const clearedMatcher = clearedSlot?.members.find((m) => m.kind === 'dynamic')?.matcher;
      expect(clearedMatcher?.maxMultiplier).toBeUndefined();
      expect(clearedMatcher?.maxFraudScore).toBeUndefined();
      expect(clearedMatcher?.excludeRegions).toEqual(['HK', 'CN']);
      expect(clearedMatcher?.requireChecks).toEqual(['openai', 'claude']);
      expect(clearedSlot?.qualitySort).toBeUndefined();
      expect(clearedSlot?.healthCheck).toBeUndefined();

      // Legacy requireAi / requireResi compatibility when explicit requireAnyCheck / ispTypes are omitted
      const legacySlot = await env.callMcp('tools/call', {
        name: 'subdeck_upsert_policy_slot',
        arguments: {
          schemeId: 'builtin-youko-standard',
          action: 'upsert',
          slotId: 'legacy-ai-slot',
          regions: ['US'],
          requireAi: true,
          requireResi: true,
        },
      });
      expect((legacySlot.body as { result: { isError?: boolean } }).result.isError).toBeFalsy();
      const tplAfterLegacy = (await (
        await env.app.request('/api/templates/builtin-youko-standard', {
          headers: env.adminHeaders,
        })
      ).json()) as { ir: { groups: GroupDetail[] } };
      const legacyMatcher = tplAfterLegacy.ir.groups
        .find((g) => g.id === 'legacy-ai-slot')
        ?.members.find((m) => m.kind === 'dynamic')?.matcher;
      expect(legacyMatcher?.requireAnyCheck).toEqual(['openai', 'claude', 'gemini']);
      expect(legacyMatcher?.ispTypes).toEqual(['residential']);

      // 2. subdeck_upsert_output: create with multiPortPack='ai-scraper-dual', update to 'ai-isolated-single'
      const createDual = await env.callMcp('tools/call', {
        name: 'subdeck_upsert_output',
        arguments: {
          action: 'create',
          name: 'Workstation Dual Port',
          schemeId: 'builtin-youko-standard',
          defaultTarget: 'mihomo',
          multiPortPack: 'ai-scraper-dual',
        },
      });
      expect((createDual.body as { result: { isError?: boolean } }).result.isError).toBeFalsy();
      const createdDualProfile = (
        createDual.body as {
          result: {
            structuredContent: {
              profile: { id: string; queryOverrides: { multiPortPack?: string } };
            };
          };
        }
      ).result.structuredContent.profile;
      expect(createdDualProfile.queryOverrides.multiPortPack).toBe('ai-scraper-dual');

      const updateSingle = await env.callMcp('tools/call', {
        name: 'subdeck_upsert_output',
        arguments: {
          action: 'update',
          profileId: createdDualProfile.id,
          multiPortPack: 'ai-isolated-single',
        },
      });
      expect((updateSingle.body as { result: { isError?: boolean } }).result.isError).toBeFalsy();
      const updatedSingleProfile = (
        updateSingle.body as {
          result: {
            structuredContent: {
              profile: { id: string; queryOverrides: { multiPortPack?: string } };
            };
          };
        }
      ).result.structuredContent.profile;
      expect(updatedSingleProfile.queryOverrides.multiPortPack).toBe('ai-isolated-single');

      // 3. subdeck_update_cleaning: apply preset='daily' and explicit override renameStyle='geek_full'
      const applyDaily = await env.callMcp('tools/call', {
        name: 'subdeck_update_cleaning',
        arguments: {
          preset: 'daily',
        },
      });
      expect((applyDaily.body as { result: { isError?: boolean } }).result.isError).toBeFalsy();
      const dailyCfg = (
        applyDaily.body as {
          result: {
            structuredContent: {
              cleaningConfig: {
                maxRate: number;
                renameStyle: string;
                stripDeadNodes: boolean;
                dedupIp: boolean;
              };
            };
          };
        }
      ).result.structuredContent.cleaningConfig;
      expect(dailyCfg.maxRate).toBe(1.5);
      expect(dailyCfg.renameStyle).toBe('standard');
      expect(dailyCfg.stripDeadNodes).toBe(true);
      expect(dailyCfg.dedupIp).toBe(true);

      const overrideGeek = await env.callMcp('tools/call', {
        name: 'subdeck_update_cleaning',
        arguments: {
          preset: 'daily',
          renameStyle: 'geek_full',
        },
      });
      expect((overrideGeek.body as { result: { isError?: boolean } }).result.isError).toBeFalsy();
      const geekCfg = (
        overrideGeek.body as {
          result: {
            structuredContent: {
              cleaningConfig: {
                maxRate: number;
                renameStyle: string;
                stripDeadNodes: boolean;
              };
            };
          };
        }
      ).result.structuredContent.cleaningConfig;
      expect(geekCfg.maxRate).toBe(1.5);
      expect(geekCfg.renameStyle).toBe('geek_full');
      expect(geekCfg.stripDeadNodes).toBe(true);

      // MCP subdeck_upsert_output persists blockQuic=false into queryOverrides
      const upsertOut = await env.callMcp('tools/call', {
        name: 'subdeck_upsert_output',
        arguments: {
          action: 'create',
          name: 'mcp-no-quic',
          schemeId: 'builtin-openclash-general',
          defaultTarget: 'mihomo',
          blockQuic: false,
        },
      });
      expect((upsertOut.body as { result: { isError?: boolean } }).result.isError).toBeFalsy();
      const createdProf = (
        upsertOut.body as {
          result: {
            structuredContent: {
              profile: { queryOverrides: { blockQuic?: boolean } };
            };
          };
        }
      ).result.structuredContent.profile;
      expect(createdProf.queryOverrides.blockQuic).toBe(false);
    } finally {
      env.dbRuntime.close?.();
    }
  });
});
