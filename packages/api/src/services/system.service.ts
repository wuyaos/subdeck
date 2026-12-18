import { AuditLogCategorySchema, CONFIG_AUDIT_LOG_CATEGORIES } from '@subdeck/shared';
import type { AuditLogDto } from '@subdeck/shared/models';
import type { AppDeps } from '../types';
import { parseJsonObject } from '../utils/http';
import { safeFetch } from '../utils/outbound-url';
import { resolveStore } from './store';

export interface AuditLogPage {
  items: AuditLogDto[];
  total: number;
}

export function resolveAuditCategories(category?: string): readonly string[] | undefined {
  if (!category || category === 'all') return undefined;
  if (category === 'config') return CONFIG_AUDIT_LOG_CATEGORIES;
  const single = AuditLogCategorySchema.safeParse(category);
  return single.success ? [single.data] : undefined;
}

/** Newest-first audit log page for GET /api/system/audit-logs (with optional category/config group). */
export async function listAuditLogItems(
  deps: AppDeps,
  limit: number,
  offset: number,
  category?: string,
): Promise<AuditLogPage> {
  const store = resolveStore(deps);
  const categories = resolveAuditCategories(category);
  const [rows, count] = await Promise.all([
    store.audit.listAuditLogs({ limit, offset, categories }),
    store.audit.countAuditLogs(categories),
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

  return {
    items,
    total: Number(count ?? items.length),
  };
}

export async function clearAuditLogs(deps: AppDeps): Promise<void> {
  await resolveStore(deps).audit.deleteAllAuditLogs();
}

export interface MirrorProbeResult {
  id: string;
  name: string;
  url: string;
  ok: boolean;
  statusCode?: number;
  latencyMs: number | null;
  error?: string;
}

/**
 * GET /api/system/test-mirrors — latency-probes the rule mirror candidates with plain
 * ranged GETs (injectable `fetchFn`; mirrors must be reachable without the app proxy).
 * SSRF 防护：`ruleMirrorProxyPrefix` 来自用户/系统配置，可能被构造成指向内网或
 * 云元数据的前缀；每个探测 URL 发请求前都经 `safeFetch` 校验，被拦截的项
 * 返回 `ok: false` + 清晰错误，绝不向非法地址发包。
 */
export async function probeMirrorTargets(
  ruleMirrorProxyPrefix: string | null | undefined,
  opts?: { fetchFn?: typeof fetch; allowPrivate?: boolean },
): Promise<MirrorProbeResult[]> {
  const proxyPrefix = (ruleMirrorProxyPrefix || 'https://ghfast.top/').trim();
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

  const fetchFn = opts?.fetchFn ?? fetch;

  return Promise.all(
    targets.map(async (item): Promise<MirrorProbeResult> => {
      const start = Date.now();
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);
        const res = await safeFetch(
          fetchFn,
          item.testUrl,
          {
            method: 'GET',
            headers: { Range: 'bytes=0-0', 'User-Agent': 'SubDeck-Probe/1.0' },
            signal: controller.signal,
          },
          { allowPrivate: opts?.allowPrivate },
        );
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
    }),
  );
}
