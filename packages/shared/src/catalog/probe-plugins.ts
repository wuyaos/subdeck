import { z } from 'zod';

/**
 * 探测维度单一事实源。
 *
 * `id` 与 `models/dtos.ts` 中既有的 `ProbeCategorySchema` 取值完全一致（v2 已落盘的
 * node_health.checks 与前端筛选都依赖这组值），因此不做重命名：
 * - `cf_geo`        对应方案中的 `cf` 维度（Cloudflare 出口 / 双位置 / 防送中）
 * - `streaming`     对应方案中的 `streaming_global`（国际流媒体）
 * - `regional`      对应方案中的 `streaming_regional`（区域流媒体）
 * - `ip_purity`     没有独立插件：IP 纯净度由探测引擎对所有存活节点统一查询，
 *                   结果落在 NodeHealthDto 的 ispType / isNativeIp / fraudScore 字段。
 */
export const PROBE_DIMENSIONS = [
  {
    id: 'ai',
    label: 'AI 服务',
    description: 'OpenAI / Claude / Gemini / Copilot 可用性',
  },
  {
    id: 'cf_geo',
    label: 'Cloudflare 风险',
    description: '出口 PoP 漂移、5s 盾拦截与 Google / YouTube 送中检测',
  },
  {
    id: 'ip_purity',
    label: 'IP 纯净度',
    description: '住宅 / 原生 IP 与欺诈分，由引擎统一查询，不作为独立插件',
  },
  {
    id: 'streaming',
    label: '国际流媒体',
    description: 'Netflix / Disney+ / YouTube Premium / TikTok 解锁',
  },
  {
    id: 'regional',
    label: '区域流媒体',
    description: '港澳台 / 日本区域限定服务，仅在节点落地地区匹配时执行',
  },
  {
    id: 'scrape',
    label: '社媒与刮削',
    description: 'X (Twitter) 可用性与 TMDB 刮削源',
  },
] as const satisfies readonly { id: string; label: string; description: string }[];

export const ProbeDimensionIdSchema = z.enum(
  PROBE_DIMENSIONS.map((d) => d.id) as [string, ...string[]],
);
export type ProbeDimensionId = z.infer<typeof ProbeDimensionIdSchema>;

/** 与 `PROBE_DIMENSIONS` 顺序一致，供前端分组渲染。 */
export const PROBE_DIMENSION_ORDER: readonly string[] = PROBE_DIMENSIONS.map((d) => d.id);

/**
 * 全部探测插件静态元数据（单一事实源）。
 *
 * 后端 `@subdeck/engine-adapters` 的插件注册表、前端筛选下拉框、定时体检默认插件集
 * 都必须从这里取值；注册表 ID 集合与本数组由 `architecture.test.ts` 强校验 100% 一致。
 * 字段与 `ProbePluginInfoSchema` 保持同名（name / category / badge），避免出现第二套字典。
 */
export const PROBE_PLUGIN_CATALOG = [
  {
    id: 'cf_trace',
    name: 'Cloudflare 出口与双位置',
    category: 'cf_geo',
    badge: 'CF',
    defaultEnabled: true,
  },
  {
    id: 'cn_redirect',
    name: 'Google/YouTube 防送中检测',
    category: 'cf_geo',
    badge: 'NoCN',
    defaultEnabled: true,
  },
  {
    id: 'openai',
    name: 'OpenAI / ChatGPT',
    category: 'ai',
    badge: 'GPT⁺',
    defaultEnabled: true,
  },
  {
    id: 'claude',
    name: 'Anthropic Claude',
    category: 'ai',
    badge: 'Claude',
    defaultEnabled: true,
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    category: 'ai',
    badge: 'GM',
    defaultEnabled: true,
  },
  {
    id: 'copilot',
    name: 'GitHub Copilot',
    category: 'ai',
    badge: 'CP',
    defaultEnabled: false,
  },
  {
    id: 'netflix',
    name: 'Netflix',
    category: 'streaming',
    badge: 'NF',
    defaultEnabled: true,
  },
  {
    id: 'disney',
    name: 'Disney+',
    category: 'streaming',
    badge: 'D+',
    defaultEnabled: true,
  },
  {
    id: 'youtube',
    name: 'YouTube Premium',
    category: 'streaming',
    badge: 'YT',
    defaultEnabled: true,
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    category: 'streaming',
    badge: 'TK',
    defaultEnabled: false,
  },
  {
    id: 'bilibili_hmt',
    name: 'Bilibili 港澳台',
    category: 'regional',
    badge: 'Bili',
    defaultEnabled: false,
    onlyRegions: ['HK', 'MO', 'TW'],
  },
  {
    id: 'bahamut',
    name: '巴哈姆特动画疯',
    category: 'regional',
    badge: 'Baha',
    defaultEnabled: false,
    onlyRegions: ['TW'],
  },
  {
    id: 'abema',
    name: 'AbemaTV',
    category: 'regional',
    badge: 'Abema',
    defaultEnabled: false,
    onlyRegions: ['JP'],
  },
  {
    id: 'dmm',
    name: 'DMM',
    category: 'regional',
    badge: 'DMM',
    defaultEnabled: false,
    onlyRegions: ['JP'],
  },
  {
    id: 'x_twitter',
    name: 'X (Twitter)',
    category: 'scrape',
    badge: 'X',
    defaultEnabled: false,
  },
  {
    id: 'tmdb',
    name: 'TMDB 刮削源',
    category: 'scrape',
    badge: 'Scrape',
    defaultEnabled: false,
  },
] as const;

export const PROBE_PLUGIN_IDS = PROBE_PLUGIN_CATALOG.map((p) => p.id) as [string, ...string[]];

export const ProbePluginIdSchema = z.enum(PROBE_PLUGIN_IDS);
export type ProbePluginId = z.infer<typeof ProbePluginIdSchema>;

export type ProbePluginCatalogEntry = (typeof PROBE_PLUGIN_CATALOG)[number];

export const DEFAULT_PROBE_PLUGIN_IDS: readonly ProbePluginId[] = PROBE_PLUGIN_CATALOG.filter(
  (p) => p.defaultEnabled,
).map((p) => p.id);

export function isProbePluginId(value: string): value is ProbePluginId {
  return (PROBE_PLUGIN_IDS as readonly string[]).includes(value);
}

export function getProbePluginCatalogEntry(id: string): ProbePluginCatalogEntry | undefined {
  return PROBE_PLUGIN_CATALOG.find((p) => p.id === id);
}

/** 按维度顺序分组，供前端筛选器与设置抽屉直接遍历。 */
export function groupProbePluginsByDimension(): Array<{
  dimension: ProbeDimensionId;
  label: string;
  plugins: readonly ProbePluginCatalogEntry[];
}> {
  return PROBE_DIMENSIONS.map((dim) => ({
    dimension: dim.id,
    label: dim.label,
    plugins: PROBE_PLUGIN_CATALOG.filter((p) => p.category === dim.id),
  }));
}
