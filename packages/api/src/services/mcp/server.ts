import {
  type McpSettingsDto,
  StoredMcpConfigSchema,
  type UpdateMcpSettingsRequest,
} from '@subdeck/shared';
import {
  constantTimeEqualString,
  encryptAesGcm,
  generateRandomToken,
  sha256Hex,
} from '@subdeck/shared/crypto';
import type { Context } from 'hono';
import { ApiError } from '../../middleware/error';
import type { AppDeps, AppHonoEnv } from '../../types';
import { getPublicBaseUrl } from '../../utils/http';
import { writeAuditLog } from '../audit';
import { resolveStore } from '../store';
import { MCP_TOOL_BY_NAME, MCP_TOOL_CATALOG, type McpDomain } from './catalog';
import { executeMcpTool } from './handlers';
import { captureMcpConfigSnapshot } from './snapshots';

const MCP_PROTOCOL_VERSION = '2024-11-05';
const SUPPORTED_MCP_PROTOCOL_VERSIONS = new Set(['2025-06-18', '2025-03-26', '2024-11-05']);

/**
 * Tolerantly extracts the raw MCP token from the Authorization header while still requiring
 * an exact constant-time SHA-256 match against `mcp_config.tokenHash`.
 * Handles standard `Bearer <tok>`, bare `sdm_<tok>`, accidental surrounding quotes,
 * duplicated `Bearer Bearer <tok>`, or pasted `Authorization: Bearer <tok>`.
 */
function extractMcpToken(authHeader: string): { token: string; hasBearerPrefix: boolean } {
  let value = authHeader.trim();
  const stripQuotes = (s: string) =>
    (s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))
      ? s.slice(1, -1).trim()
      : s;
  value = stripQuotes(value);
  value = value.replace(/^Authorization\s*:\s*/i, '').trim();
  let hasBearerPrefix = false;
  while (/^Bearer\s+/i.test(value)) {
    hasBearerPrefix = true;
    value = value.replace(/^Bearer\s+/i, '').trim();
  }
  value = stripQuotes(value);
  return { token: value, hasBearerPrefix };
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

function jsonRpcResult(id: string | number | null | undefined, result: unknown) {
  return { jsonrpc: '2.0', id: id ?? null, result };
}

function jsonRpcError(
  id: string | number | null | undefined,
  code: number,
  message: string,
  data?: unknown,
) {
  return {
    jsonrpc: '2.0',
    id: id ?? null,
    error: { code, message, ...(data !== undefined ? { data } : {}) },
  };
}

function isDomainWriteAllowed(
  config: {
    writeNodesAndPools: boolean;
    writeStrategies: boolean;
    writeOutputsAndSys: boolean;
  },
  domain: McpDomain,
): boolean {
  if (domain === 'nodes') return config.writeNodesAndPools;
  if (domain === 'strategies') return config.writeStrategies;
  return config.writeOutputsAndSys;
}

function isMutatingToolCall(toolName: string, args: Record<string, unknown>): boolean {
  const spec = MCP_TOOL_BY_NAME.get(toolName);
  if (spec?.access !== 'write') return false;
  const action = typeof args.action === 'string' ? args.action : '';
  if (toolName === 'subdeck_manage_pools' && action === 'list') return false;
  if (toolName === 'subdeck_io_strategy' && action === 'export') return false;
  if (toolName === 'subdeck_io_global_config' && action === 'export') return false;
  if (toolName === 'subdeck_rollback_snapshot' && action === 'list') return false;
  return true;
}

export async function getMcpSettingsDto(deps: AppDeps): Promise<McpSettingsDto> {
  const { config, secretEnc, updatedAt } = await resolveStore(deps).settings.getMcpConfig();
  return {
    enabled: config.enabled,
    hasToken: Boolean(config.tokenHash && secretEnc),
    tokenPrefix: config.tokenPrefix,
    writeNodesAndPools: config.writeNodesAndPools,
    writeStrategies: config.writeStrategies,
    writeOutputsAndSys: config.writeOutputsAndSys,
    autoSnapshotOnWrite: config.autoSnapshotOnWrite,
    updatedAt,
  };
}

export async function updateMcpSettings(
  deps: AppDeps,
  patch: UpdateMcpSettingsRequest,
): Promise<McpSettingsDto> {
  const store = resolveStore(deps);
  const current = await store.settings.getMcpConfig();
  const next = StoredMcpConfigSchema.parse({
    ...current.config,
    ...patch,
  });
  const now = Date.now();
  await store.settings.saveMcpConfig(next, { now });
  await writeAuditLog(deps.dbRuntime, {
    category: 'system',
    action: 'mcp.settings.update',
    level: 'info',
    detail: {
      enabled: next.enabled,
      writeNodesAndPools: next.writeNodesAndPools,
      writeStrategies: next.writeStrategies,
      writeOutputsAndSys: next.writeOutputsAndSys,
      autoSnapshotOnWrite: next.autoSnapshotOnWrite,
    },
    createdAt: now,
  });
  return getMcpSettingsDto(deps);
}

export async function rotateMcpToken(
  deps: AppDeps,
): Promise<{ token: string; settings: McpSettingsDto }> {
  const store = resolveStore(deps);
  const current = await store.settings.getMcpConfig();
  const token = `sdm_${generateRandomToken(28)}`;
  const tokenHash = await sha256Hex(token);
  const tokenPrefix = token.slice(0, 12);
  const secretEnc = await encryptAesGcm(token, deps.appSecret);
  const now = Date.now();

  const next = StoredMcpConfigSchema.parse({
    ...current.config,
    tokenHash,
    tokenPrefix,
  });
  await store.settings.saveMcpConfig(next, { secretEnc, now });
  await writeAuditLog(deps.dbRuntime, {
    category: 'system',
    action: 'mcp.token.rotate',
    level: 'warn',
    detail: { tokenPrefix },
    createdAt: now,
  });

  return { token, settings: await getMcpSettingsDto(deps) };
}

/**
 * Pure Web-API JSON-RPC 2.0 Streamable HTTP handler for `POST /api/mcp`.
 * Protected strictly by independent Bearer token (`Authorization: Bearer <token>`),
 * constant-time compared against `system_settings['mcp_config'].tokenHash`.
 */
export async function handleMcpJsonRpc(c: Context<AppHonoEnv>, deps: AppDeps): Promise<Response> {
  const store = resolveStore(deps);
  const { config } = await store.settings.getMcpConfig();

  if (!config.enabled) {
    return c.json(jsonRpcError(null, -32001, 'MCP Server is disabled.'), 403);
  }

  const authHeader = c.req.header('authorization') ?? '';
  const { token: rawToken, hasBearerPrefix } = extractMcpToken(authHeader);
  if (!rawToken || !config.tokenHash) {
    console.warn('[subdeck:mcp] 401 unauthorized', {
      reason: config.tokenHash ? 'missing_token' : 'token_not_configured',
      hasAuthHeader: authHeader.trim().length > 0,
      hasBearerPrefix,
    });
    return c.json(jsonRpcError(null, -32001, 'Missing or invalid MCP Bearer token.'), 401);
  }

  const incomingHash = await sha256Hex(rawToken);
  if (!constantTimeEqualString(incomingHash, config.tokenHash)) {
    console.warn('[subdeck:mcp] 401 unauthorized', {
      reason: 'token_mismatch',
      hasAuthHeader: true,
      hasBearerPrefix,
      tokenLen: rawToken.length,
    });
    return c.json(jsonRpcError(null, -32001, 'Invalid MCP Bearer token.'), 401);
  }

  let body: JsonRpcRequest;
  try {
    body = (await c.req.json()) as JsonRpcRequest;
  } catch {
    return c.json(jsonRpcError(null, -32700, 'Parse error: invalid JSON body.'), 400);
  }

  if (body?.jsonrpc !== '2.0' || typeof body.method !== 'string') {
    return c.json(jsonRpcError(body?.id, -32600, 'Invalid Request: expected JSON-RPC 2.0.'), 400);
  }

  const { id, method, params } = body;

  if (method === 'initialize') {
    const requestedVersion =
      typeof params?.protocolVersion === 'string' ? params.protocolVersion.trim() : '';
    const negotiatedVersion = SUPPORTED_MCP_PROTOCOL_VERSIONS.has(requestedVersion)
      ? requestedVersion
      : MCP_PROTOCOL_VERSION;
    return c.json(
      jsonRpcResult(id, {
        protocolVersion: negotiatedVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: {
          name: 'subdeck-mcp',
          version: deps.version ?? '3.0.0',
        },
      }),
    );
  }

  if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
    return new Response(null, { status: 204 });
  }

  if (method === 'ping') {
    return c.json(jsonRpcResult(id, {}));
  }

  if (method === 'tools/list') {
    return c.json(
      jsonRpcResult(id, {
        tools: MCP_TOOL_CATALOG.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
      }),
    );
  }

  if (method === 'tools/call') {
    const callParams = params ?? {};
    const toolName = typeof callParams.name === 'string' ? callParams.name : '';
    const toolArgs =
      callParams.arguments &&
      typeof callParams.arguments === 'object' &&
      !Array.isArray(callParams.arguments)
        ? (callParams.arguments as Record<string, unknown>)
        : {};

    const spec = MCP_TOOL_BY_NAME.get(toolName);
    if (!spec) {
      return c.json(jsonRpcError(id, -32601, `Unknown tool: ${toolName}`), 200);
    }

    if (spec.access === 'write' && !isDomainWriteAllowed(config, spec.domain)) {
      await writeAuditLog(deps.dbRuntime, {
        category: 'mcp',
        action: `${toolName}:denied`,
        level: 'warn',
        detail: { domain: spec.domain, reason: 'domain_write_disabled' },
      });
      return c.json(
        jsonRpcError(id, -32003, `MCP domain permission disabled: ${spec.domain}`, {
          tool: toolName,
          domain: spec.domain,
        }),
        200,
      );
    }

    let snapshotId: string | undefined;
    try {
      if (config.autoSnapshotOnWrite && isMutatingToolCall(toolName, toolArgs)) {
        const snap = await captureMcpConfigSnapshot(
          deps,
          toolName,
          `Pre-write snapshot before ${toolName}`,
        );
        snapshotId = snap.id;
      }

      const data = await executeMcpTool(toolName, toolArgs, {
        deps,
        publicBaseUrl: getPublicBaseUrl(c, deps),
      });

      const payload =
        snapshotId && data && typeof data === 'object' && !Array.isArray(data)
          ? { ...data, snapshotId }
          : snapshotId
            ? { data, snapshotId }
            : data;

      await writeAuditLog(deps.dbRuntime, {
        category: 'mcp',
        action: toolName,
        level: 'info',
        detail: {
          domain: spec.domain,
          access: spec.access,
          ...(snapshotId ? { snapshotId } : {}),
        },
      });

      return c.json(
        jsonRpcResult(id, {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
          structuredContent: payload,
        }),
      );
    } catch (err) {
      // Remove orphan pre-write snapshot when validation / lookup failed before mutating state
      if (snapshotId) {
        const isPreWriteFailure =
          (err instanceof ApiError && err.status >= 400 && err.status < 500) ||
          (err instanceof Error && err.name === 'ZodError');
        if (isPreWriteFailure) {
          try {
            await store.mcp.deleteMcpSnapshotById(snapshotId);
          } catch {
            // ignore cleanup failure
          }
          snapshotId = undefined;
        }
      }
      const msg =
        err instanceof ApiError ? err.message : err instanceof Error ? err.message : String(err);
      await writeAuditLog(deps.dbRuntime, {
        category: 'mcp',
        action: `${toolName}:error`,
        level: 'error',
        detail: { domain: spec.domain, error: msg, ...(snapshotId ? { snapshotId } : {}) },
      });
      return c.json(
        jsonRpcResult(id, {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({ error: msg, ...(snapshotId ? { snapshotId } : {}) }),
            },
          ],
        }),
      );
    }
  }

  return c.json(jsonRpcError(id, -32601, `Method not found: ${method}`), 200);
}
