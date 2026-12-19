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
    /** 全部单源节点列表的前缀键：订阅同步/删除后一次性失效所有缓存源节点。 */
    nodesAll: () => ['source-nodes'] as const,
    /** 某订阅源下的节点列表；`enabled` 由调用方按 sourceId 是否存在决定。 */
    nodes: (sourceId: string | undefined) => ['source-nodes', sourceId] as const,
  },

  manualNodes: {
    all: () => ['manual-nodes'] as const,
  },

  templates: {
    all: () => ['templates'] as const,
    detail: (templateId: string | null | undefined) => ['template', templateId] as const,
    clientViewsAll: () => ['template-client-view'] as const,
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

  outputs: {
    livePreviewAll: () => ['output-live-preview'] as const,
  },

  probes: {
    plugins: () => ['probe-plugins'] as const,
    health: () => ['probe-health'] as const,
  },

  pools: {
    all: () => ['node-pools'] as const,
    inspect: (params: Record<string, unknown>) => ['node-pools', 'inspect', params] as const,
  },

  cleaning: {
    config: () => ['cleaning-config'] as const,
  },

  mcp: {
    settings: () => ['mcp-settings'] as const,
    snapshots: () => ['mcp-snapshots'] as const,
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
      filtered: (category: string) => ['audit-logs', 'filtered', category] as const,
    },
  },
} as const;

/**
 * 订阅源同步/增删或自建节点变更后，统一失效所有依赖节点池的跨 Tab 缓存
 * （订阅源列表、单源节点快照、自建节点、质量体检列表、模板拓扑预览）。
 */
export function invalidateNodePoolQueries(qc: {
  invalidateQueries: (opts: { queryKey: readonly unknown[] }) => unknown;
}): void {
  void qc.invalidateQueries({ queryKey: queryKeys.sources.all() });
  void qc.invalidateQueries({ queryKey: queryKeys.sources.nodesAll() });
  void qc.invalidateQueries({ queryKey: queryKeys.manualNodes.all() });
  void qc.invalidateQueries({ queryKey: queryKeys.probes.health() });
  void qc.invalidateQueries({ queryKey: queryKeys.templates.clientViewsAll() });
  void qc.invalidateQueries({ queryKey: queryKeys.pools.all() });
  void qc.invalidateQueries({ queryKey: queryKeys.outputs.livePreviewAll() });
}
