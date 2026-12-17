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

async function setupMcpEnv(options: { runtime?: 'node' | 'cloudflare-workers'; probeAdapter?: ProbeAdapter } = {}) {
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
    const { app, dbRuntime, adminHeaders, cookie, callMcp } = await setupMcpEnv();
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

      // Valid Bearer token -> initialize & tools/list (18)
      const initRes = await callMcp('initialize');
      expect(initRes.status).toBe(200);
      expect((initRes.body as { result: { serverInfo: { name: string } } }).result.serverInfo.name).toBe(
        'subdeck-mcp',
      );

      const listRes = await callMcp('tools/list');
      expect((listRes.body as { result: { tools: unknown[] } }).result.tools).toHaveLength(18);

      // READ tool succeeds while all 3 write domains are off
      const overviewRes = await callMcp('tools/call', {
        name: 'subdeck_get_overview',
        arguments: {},
      });
      expect(overviewRes.status).toBe(200);
      expect((overviewRes.body as { result: { structuredContent: { counts: { strategies: number } } } }).result.structuredContent.counts.strategies).toBeGreaterThan(0);

      // WRITE tool with domain off -> JSON-RPC -32003
      const deniedNodes = await callMcp('tools/call', {
        name: 'subdeck_update_cleaning',
        arguments: { maxRate: 2 },
      });
      expect((deniedNodes.body as { error: { code: number; message: string } }).error.code).toBe(-32003);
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
      const snapId = (
        mutClean.body as { result: { structuredContent: { snapshotId: string } } }
      ).result.structuredContent.snapshotId;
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
      expect((rbRes.body as { result: { structuredContent: { ok: boolean } } }).result.structuredContent.ok).toBe(
        true,
      );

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
      const nodeData = (
        nodeSync.body as { result: { structuredContent: { probeStatus: string } } }
      ).result.structuredContent;
      expect(nodeData.probeStatus).toBe('started');
    } finally {
      nodeEnv.dbRuntime.close?.();
    }
  });
});
