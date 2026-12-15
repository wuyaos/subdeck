import type { NodeQualityRow } from '../hooks/useNodeQualityFilter';
import { getVisibleUnlockBadges } from './catalog-options';

/** 看板排序模式：默认即服务端返回顺序，其余四种按指标排。 */
export type NodeQualitySortMode =
  'default' | 'latency_asc' | 'risk_asc' | 'unlocks_desc' | 'bandwidth_desc';

export const NODE_QUALITY_SORT_OPTIONS: ReadonlyArray<{
  value: NodeQualitySortMode;
  label: string;
}> = [
  { value: 'default', label: '默认排序' },
  { value: 'latency_asc', label: '延迟升序' },
  { value: 'risk_asc', label: '风险分升序' },
  { value: 'unlocks_desc', label: '解锁数降序' },
  { value: 'bandwidth_desc', label: '带宽降序' },
];

/**
 * 提取排序指标；返回 `null` 表示该行「离线或无该项数据」，在所有排序模式下置底。
 * 解锁数 = `health.checks` 中 `ok === true` 的条数（未体检/离线视为无数据）。
 */
function extractMetric(row: NodeQualityRow, mode: NodeQualitySortMode): number | null {
  const h = row.health;
  if (!h?.alive) return null;
  switch (mode) {
    case 'latency_asc':
      return h.latencyMs;
    case 'risk_asc':
      return h.fraudScore;
    case 'unlocks_desc':
      return getVisibleUnlockBadges(h.checks).length;
    case 'bandwidth_desc':
      return h.speedKbps;
    default:
      return null;
  }
}

/**
 * 纯排序：不修改入参；并列时按原数组相对顺序（decorate-sort-undecorate + index
 * 兜底，不依赖宿主 sort 的稳定性）；无数据行恒置底且彼此保持原序。
 */
export function sortNodeQualityRows(
  rows: readonly NodeQualityRow[],
  mode: NodeQualitySortMode,
): NodeQualityRow[] {
  if (mode === 'default') return [...rows];

  const decorated = rows.map((row, index) => ({ row, index, metric: extractMetric(row, mode) }));
  const descending = mode.endsWith('_desc');
  decorated.sort((a, b) => {
    const aBottom = a.metric === null;
    const bBottom = b.metric === null;
    if (aBottom || bBottom) {
      if (aBottom && bBottom) return a.index - b.index;
      return aBottom ? 1 : -1;
    }
    const diff = (a.metric as number) - (b.metric as number);
    return diff !== 0 ? (descending ? -diff : diff) : a.index - b.index;
  });
  return decorated.map((d) => d.row);
}
