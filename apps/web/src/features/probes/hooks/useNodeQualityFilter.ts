import type { NodeHealthListResponse } from '@subdeck/shared';
import { useMemo, useState } from 'react';
import { matchesBadgeFilter } from '../lib/catalog-options';
import { type NodeQualitySortMode, sortNodeQualityRows } from '../lib/node-quality-sort';

export type NodeQualityRow = NodeHealthListResponse['nodes'][number];

export interface NodeQualityFilterCriteria {
  search: string;
  sourceId: string;
  regionFilter: string;
  onlyAlive: boolean;
  onlyResidential: boolean;
  badgeFilter: string;
  sortMode: NodeQualitySortMode;
}

export interface NodeQualitySourceOption {
  id: string;
  name: string;
}

export interface NodeQualityFilter extends NodeQualityFilterCriteria {
  setSearch: (v: string) => void;
  setSourceId: (v: string) => void;
  setRegionFilter: (v: string) => void;
  setBadgeFilter: (v: string) => void;
  setOnlyAlive: (updater: (prev: boolean) => boolean) => void;
  setOnlyResidential: (updater: (prev: boolean) => boolean) => void;
  setSortMode: (v: NodeQualitySortMode) => void;
  sources: NodeQualitySourceOption[];
  regions: string[];
  filteredNodes: NodeQualityRow[];
}

export const DEFAULT_FILTER_CRITERIA: NodeQualityFilterCriteria = {
  search: '',
  sourceId: 'ALL',
  regionFilter: 'ALL',
  badgeFilter: 'ALL',
  onlyAlive: false,
  onlyResidential: false,
  sortMode: 'default',
};

/**
 * 纯函数过滤 + 排序（排序委托 lib/node-quality-sort，离线/无数据行在各排序模式置底）。
 * `criteria.badgeFilter` 取目录派生 value（插件 id 或 `CF_DRIFT`）。
 */
export function filterNodes(
  allNodes: readonly NodeQualityRow[],
  c: NodeQualityFilterCriteria,
): NodeQualityRow[] {
  const q = c.search.trim().toLowerCase();
  const filtered = allNodes.filter((n) => {
    if (
      q &&
      !n.name.toLowerCase().includes(q) &&
      !n.sourceName.toLowerCase().includes(q) &&
      !n.server.toLowerCase().includes(q)
    ) {
      return false;
    }
    if (c.sourceId !== 'ALL' && n.sourceId !== c.sourceId) return false;
    if (c.regionFilter !== 'ALL' && (n.region ?? '').toUpperCase() !== c.regionFilter) return false;
    if (c.onlyAlive && !n.health?.alive) return false;
    if (c.onlyResidential && n.health?.ispType !== 'residential' && !n.health?.isNativeIp)
      return false;
    if (c.badgeFilter !== 'ALL' && !matchesBadgeFilter(n.health, c.badgeFilter)) return false;
    return true;
  });
  return sortNodeQualityRows(filtered, c.sortMode);
}

/** 筛选/排序状态 hook：状态与派生结果均在内部 memo 化。 */
export function useNodeQualityFilter(
  allNodes: readonly NodeQualityRow[],
  initialSourceId = 'ALL',
): NodeQualityFilter {
  const [search, setSearch] = useState('');
  const [sourceId, setSourceId] = useState(initialSourceId);
  const [regionFilter, setRegionFilter] = useState('ALL');
  const [onlyAlive, setOnlyAlive] = useState(false);
  const [onlyResidential, setOnlyResidential] = useState(false);
  const [badgeFilter, setBadgeFilter] = useState('ALL');
  const [sortMode, setSortMode] = useState<NodeQualitySortMode>('default');

  const sources = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of allNodes) {
      if (!map.has(n.sourceId)) map.set(n.sourceId, n.sourceName);
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [allNodes]);

  const regions = useMemo(() => {
    const set = new Set<string>();
    for (const n of allNodes) {
      if (n.region) set.add(n.region.toUpperCase());
    }
    return [...set].sort();
  }, [allNodes]);

  return {
    search,
    setSearch,
    sourceId,
    setSourceId,
    regionFilter,
    setRegionFilter,
    onlyAlive,
    setOnlyAlive,
    onlyResidential,
    setOnlyResidential,
    badgeFilter,
    setBadgeFilter,
    sortMode,
    setSortMode,
    sources,
    regions,
    filteredNodes: useMemo(
      () =>
        filterNodes(allNodes, {
          search,
          sourceId,
          regionFilter,
          onlyAlive,
          onlyResidential,
          badgeFilter,
          sortMode,
        }),
      [allNodes, search, sourceId, regionFilter, onlyAlive, onlyResidential, badgeFilter, sortMode],
    ),
  };
}
