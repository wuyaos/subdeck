import { auditLogs } from '@subdeck/db';
import {
  UpdateSystemSettingsRequestSchema,
  type AuditLogDto,
  type SystemHealthDto,
} from '@subdeck/shared/models';
import { desc, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { createAuthMiddleware } from '../middleware/auth';
import { parseJsonBody } from '../middleware/error';
import { writeAuditLog } from '../services/audit';
import { loadSystemSettings, updateSystemSettings } from '../services/settings';
import type { AppDeps, AppHonoEnv } from '../types';
import { parseJsonObject } from '../utils/http';

export function createSystemRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();
  const requireAuth = createAuthMiddleware(deps);

  router.get('/health', (c) => {
    const health: SystemHealthDto = {
      ok: true,
      runtime: deps.runtime,
      version: deps.version ?? '0.1.0',
    };
    return c.json(health);
  });

  router.get('/settings', requireAuth, async (c) => {
    const loaded = await loadSystemSettings(deps.dbRuntime, deps.appSecret);
    return c.json(loaded.dto);
  });

  router.patch('/settings', requireAuth, async (c) => {
    const body = UpdateSystemSettingsRequestSchema.parse(await parseJsonBody(c));
    const updated = await updateSystemSettings(deps.dbRuntime, deps.appSecret, body);
    await writeAuditLog(deps.dbRuntime, {
      category: 'system',
      action: 'update_settings',
      level: 'info',
      detail: {
        defaultFetchUserAgent: updated.dto.defaultFetchUserAgent,
        upstreamProxyEnabled: updated.dto.upstreamProxyEnabled,
        brandingTitle: updated.dto.brandingTitle,
        ruleMirror: updated.dto.ruleMirror,
      },
    });
    return c.json(updated.dto);
  });

  router.get('/test-mirrors', requireAuth, async (c) => {
    const loaded = await loadSystemSettings(deps.dbRuntime, deps.appSecret);
    const proxyPrefix = (loaded.dto.ruleMirrorProxyPrefix || 'https://ghfast.top/').trim();
    const normalizedPrefix = proxyPrefix.endsWith('/') ? proxyPrefix : `${proxyPrefix}/`;

    const targets = [
      {
        id: 'jsdelivr-testingcf',
        name: 'jsDelivr testingcf (推荐国内)',
        testUrl: 'https://testingcf.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geoip.dat',
      },
      {
        id: 'jsdelivr',
        name: 'jsDelivr 官方主站',
        testUrl: 'https://cdn.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geoip.dat',
      },
      {
        id: 'jsdelivr-fastly',
        name: 'jsDelivr Fastly 节点',
        testUrl: 'https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geoip.dat',
      },
      {
        id: 'ghproxy',
        name: `GitHub 代理前缀 (${normalizedPrefix.replace(/https?:\/\//, '').replace(/\/$/, '')})`,
        testUrl: `${normalizedPrefix}https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/release/geoip.dat`,
      },
    ];

    const results = await Promise.all(
      targets.map(async (item) => {
        const start = Date.now();
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 4000);
          const res = await fetch(item.testUrl, {
            method: 'GET',
            headers: { Range: 'bytes=0-0', 'User-Agent': 'SubDeck-Probe/1.0' },
            signal: controller.signal,
          });
          clearTimeout(timer);
          const latencyMs = Date.now() - start;
          return {
            id: item.id,
            name: item.name,
            url: item.testUrl,
            ok: res.ok || res.status === 206 || res.status === 200,
            statusCode: res.status,
            latencyMs,
          };
        } catch (err) {
          return {
            id: item.id,
            name: item.name,
            url: item.testUrl,
            ok: false,
            latencyMs: null,
            error: err instanceof Error ? err.message : '连接超时或网络不可达',
          };
        }
      })
    );

    return c.json({ results });
  });

  router.get('/audit-logs', requireAuth, async (c) => {
    const limitRaw = Number(c.req.query('limit') ?? 50);
    const offsetRaw = Number(c.req.query('offset') ?? 0);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), 200) : 50;
    const offset = Number.isFinite(offsetRaw) ? Math.max(Math.trunc(offsetRaw), 0) : 0;

    const [rows, countRow] = await Promise.all([
      deps.dbRuntime.db
        .select()
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(limit)
        .offset(offset),
      deps.dbRuntime.db.select({ count: sql<number>`count(*)` }).from(auditLogs).get(),
    ]);

    const items: AuditLogDto[] = rows.map((row) => ({
      id: row.id,
      category: row.category,
      action: row.action,
      targetId: row.targetId,
      level: (row.level as 'info' | 'warn' | 'error') || 'info',
      detail: parseJsonObject<Record<string, unknown>>(row.detailJson, {}),
      createdAt: row.createdAt,
    }));

    return c.json({
      items,
      total: Number(countRow?.count ?? items.length),
    });
  });

  return router;
}
