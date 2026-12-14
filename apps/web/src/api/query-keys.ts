import type { TemplateIRv1 } from '@subdeck/shared';

/**
 * 全局唯一 TanStack Query Key 工厂。
 *
 * 每个工厂函数返回的数组必须与 v2 既有魔法字符串逐字节一致：
 * `invalidateQueries` 依赖前缀匹配（如 `system.auditLogs.all()` 命中
 * `['audit-logs', 'dashboard']`），改动任一元素都会让缓存失效语义漂移。
 */
export const queryKeys = {
  auth: {
    status: () => ['auth-status'] as const,
  },

  sources: {
    all: () => ['sources'] as const,
    /** 某订阅源下的节点列表；`enabled` 由调用方按 sourceId 是否存在决定。 */
    nodes: (sourceId: string | undefined) => ['source-nodes', sourceId] as const,
  },

  manualNodes: {
    all: () => ['manual-nodes'] as const,
  },

  templates: {
    all: () => ['templates'] as const,
    detail: (templateId: string | null | undefined) => ['template', templateId] as const,
    clientView: (
      templateId: string | null,
      targetClient: 'mihomo' | 'singbox',
      sourceFilter: string,
      ir: TemplateIRv1,
    ) => ['template-client-view', templateId, targetClient, sourceFilter, ir] as const,
  },

  profiles: {
    all: () => ['profiles'] as const,
  },

  probes: {
    plugins: () => ['probe-plugins'] as const,
    health: () => ['probe-health'] as const,
  },

  settings: {
    /** 定时体检 / 告警配置（GET/PUT /api/settings/probe）；键为 ['system-settings'] 的子前缀。 */
    probe: () => ['system-settings', 'probe'] as const,
  },

  system: {
    health: () => ['system-health'] as const,
    settings: () => ['system-settings'] as const,
    mirrorTests: () => ['mirror-tests'] as const,
    auditLogs: {
      /** 前缀键：invalidate 时同时命中 `dashboard` 子键。 */
      all: () => ['audit-logs'] as const,
      dashboard: () => ['audit-logs', 'dashboard'] as const,
    },
  },
} as const;
