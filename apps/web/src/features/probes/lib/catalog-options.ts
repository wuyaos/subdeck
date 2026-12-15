import {
  DEFAULT_PROBE_PLUGIN_IDS,
  PROBE_DIMENSIONS,
  PROBE_PLUGIN_CATALOG,
  type ProbePluginCatalogEntry,
} from '@subdeck/shared';

/** 目录派生的插件选项（id / 名称 / 徽章 / 所属维度），供筛选与抽屉直接遍历。 */
export interface ProbePluginOption {
  id: string;
  name: string;
  badge: string;
  dimensionId: string;
  dimensionLabel: string;
  defaultEnabled: boolean;
}

export interface ProbePluginOptionGroup {
  dimensionId: string;
  dimensionLabel: string;
  plugins: ProbePluginOption[];
}

function toOption(entry: ProbePluginCatalogEntry, dimensionLabel: string): ProbePluginOption {
  return {
    id: entry.id,
    name: entry.name,
    badge: entry.badge,
    dimensionId: entry.category,
    dimensionLabel,
    defaultEnabled: entry.defaultEnabled,
  };
}

/** 按 `PROBE_DIMENSIONS` 顺序分组的全部插件选项（不重不漏覆盖目录）。 */
export function derivePluginOptionGroups(): ProbePluginOptionGroup[] {
  return PROBE_DIMENSIONS.map((dim) => ({
    dimensionId: dim.id,
    dimensionLabel: dim.label,
    plugins: PROBE_PLUGIN_CATALOG.filter((p) => p.category === dim.id).map((p) =>
      toOption(p, dim.label),
    ),
  }));
}

/** 展平的插件选项，顺序 = 维度顺序 × 目录顺序。 */
export function derivePluginOptions(): ProbePluginOption[] {
  return derivePluginOptionGroups().flatMap((g) => g.plugins);
}

/**
 * `CF_DRIFT` 不是插件，而是 `NodeHealth.cfStatus === 'ok_drift'` 的派生徽章状态；
 * 挂在 cf_geo 维度组末尾，让徽章筛选完全由目录遍历生成。
 */
export const CF_DRIFT_FILTER_VALUE = 'CF_DRIFT';

export interface BadgeFilterOption {
  value: string;
  label: string;
  dimensionId: string;
  dimensionLabel: string;
}

export interface BadgeFilterOptionGroup {
  dimensionId: string;
  dimensionLabel: string;
  options: BadgeFilterOption[];
}

/** 徽章筛选选项：目录全部插件 + CF_DRIFT 派生项，按维度分组。 */
export function deriveBadgeFilterOptionGroups(): BadgeFilterOptionGroup[] {
  const groups = derivePluginOptionGroups().map((g) => ({
    dimensionId: g.dimensionId,
    dimensionLabel: g.dimensionLabel,
    options: g.plugins.map((p) => ({
      value: p.id,
      label: p.name,
      dimensionId: p.dimensionId,
      dimensionLabel: p.dimensionLabel,
    })),
  }));
  const target = groups.find((g) => g.dimensionId === 'cf_geo') ?? groups[groups.length - 1];
  if (target) {
    target.options = [
      ...target.options,
      {
        value: CF_DRIFT_FILTER_VALUE,
        label: 'CF 双位置漂移',
        dimensionId: target.dimensionId,
        dimensionLabel: target.dimensionLabel,
      },
    ];
  }
  return groups;
}

/**
 * 「默认启用插件集」解析（面板与定时抽屉共用）：
 * 显式选择优先；未显式选择（null）时取已持久化的 `enabledPlugins`（非空），
 * 否则回退目录默认集。
 */
export function resolveDefaultPluginIds(
  selected: readonly string[] | null,
  persisted: readonly string[] | undefined,
  serverDefault: readonly string[] = [],
): string[] {
  if (selected !== null) return [...selected];
  if (persisted && persisted.length > 0) return [...persisted];
  return serverDefault.length > 0 ? [...serverDefault] : [...DEFAULT_PROBE_PLUGIN_IDS];
}

/** 徽章/解锁判定共用的最小健康形状（兼容 NodeHealthDto）。 */
export type HealthLike = {
  cfStatus?: string | null;
  checks?: Record<string, { ok: boolean; badge?: string }> | null;
} | null;

/** 徽章筛选命中判定：CF_DRIFT 看 cfStatus，插件项看 `checks[id].ok`（与 v2 语义一致）。 */
export function matchesBadgeFilter(health: HealthLike, value: string): boolean {
  if (value === CF_DRIFT_FILTER_VALUE) return health?.cfStatus === 'ok_drift';
  return health?.checks?.[value]?.ok ?? false;
}

/** 内部诊断插件（已由存活/漂移徽章独立表达，不挤占服务解锁徽章槽位与解锁排序计数）。 */
export const INTERNAL_DIAGNOSTIC_CHECK_IDS: ReadonlySet<string> = new Set([
  'cf_trace',
  'cn_redirect',
]);

const AI_CHECK_IDS: ReadonlySet<string> = new Set(
  PROBE_PLUGIN_CATALOG.filter((p) => p.category === 'ai').map((p) => p.id),
);

export interface VisibleUnlockBadge {
  id: string;
  badge: string;
  title?: string;
}

/** 提取节点应展示的服务解锁徽章（排除 cf_trace / cn_redirect 内部诊断项）。 */
export function getVisibleUnlockBadges(
  checks: Record<string, { ok: boolean; badge?: string }> | null | undefined,
): VisibleUnlockBadge[] {
  if (!checks) return [];
  const out: VisibleUnlockBadge[] = [];
  for (const [id, chk] of Object.entries(checks)) {
    if (INTERNAL_DIAGNOSTIC_CHECK_IDS.has(id)) continue;
    if (chk?.ok && chk.badge) {
      out.push({ id, badge: chk.badge });
    }
  }
  return out;
}

/**
 * 体检列表展示用解锁徽章：将所有已解锁的 AI 类插件（GPT⁺/Claude/GM/CP）合并为单个 `AI` 徽章
 * （悬停 title 显示具体解锁项），把展示槽位留给 NF/D+/YT 等流媒体徽章。
 */
export function getDisplayUnlockBadges(
  checks: Record<string, { ok: boolean; badge?: string }> | null | undefined,
): VisibleUnlockBadge[] {
  const visible = getVisibleUnlockBadges(checks);
  const aiBadges: string[] = [];
  const others: VisibleUnlockBadge[] = [];
  for (const item of visible) {
    if (AI_CHECK_IDS.has(item.id)) {
      aiBadges.push(item.badge);
    } else {
      others.push(item);
    }
  }
  if (aiBadges.length === 0) return others;
  return [{ id: 'ai_group', badge: 'AI', title: aiBadges.join(' · ') }, ...others];
}

/** 解锁徽章计数（排序「解锁数降序」用）：命中的目录插件条目数。 */
export function getUnlockBadgeCount(health: HealthLike): number {
  return getVisibleUnlockBadges(health?.checks).length;
}
