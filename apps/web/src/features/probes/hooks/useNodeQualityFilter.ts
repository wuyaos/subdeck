import { useMemo, useState } from 'react';
import type { NodeHealthListResponse } from '@subdeck/shared';

export type NodeQualityRow = NodeHealthListResponse['nodes'][number];

export interface NodeQualityFilterCriteria {
  search: string;
  regionFilter: string;
  onlyAlive: boolean;
  onlyResidential: boolean;
  badgeFilter: string;
}

/**
 * 纯过滤谓词，与 v2 `NodeQualityExplorer` 内联实现逐条等价。
 * 阶段三的四维排序在本函数之上扩展，不要改动既有分支语义。
 */
export function filterNodes(
  allNodes: readonly NodeQualityRow[],
  c: NodeQualityFilterCriteria,
): NodeQualityRow[] {
  const q = c.search.trim().toLowerCase();
  return allNodes.filter((n) => {
    if (
      q &&
      !n.name.toLowerCase().includes(q) &&
      !n.sourceName.toLowerCase().includes(q) &&
      !n.server.toLowerCase().includes(q)
    ) {
      return false;
    }
    if (c.regionFilter !== 'ALL' && (n.region ?? '').toUpperCase() !== c.regionFilter) return false;
    if (c.onlyAlive && !n.health?.alive) return false;
    if (c.onlyResidential && n.health?.ispType !== 'residential' && !n.health?.isNativeIp)
      return false;
    if (c.badgeFilter !== 'ALL') {
      if (c.badgeFilter === 'CF_DRIFT') {
        if (n.health?.cfStatus !== 'ok_drift') return false;
      } else if (!n.health?.checks?.[c.badgeFilter]?.ok) {
        return false;
      }
    }
    return true;
  });
}

export function useNodeQualityFilter(allNodes: readonly NodeQualityRow[]) {
  const [search, setSearch] = useState('');
  const [regionFilter, setRegionFilter] = useState('ALL');
  const [onlyAlive, setOnlyAlive] = useState(false);
  const [onlyResidential, setOnlyResidential] = useState(false);
  const [badgeFilter, setBadgeFilter] = useState('ALL');

  const regions = useMemo(() => {
    const set = new Set<string>();
    for (const n of allNodes) {
      if (n.region) set.add(n.region.toUpperCase());
    }
    return [...set].sort();
  }, [allNodes]);

  const filteredNodes = useMemo(
    () => filterNodes(allNodes, { search, regionFilter, onlyAlive, onlyResidential, badgeFilter }),
    [allNodes, search, regionFilter, onlyAlive, onlyResidential, badgeFilter],
  );

  return {
    search,
    setSearch,
    regionFilter,
    setRegionFilter,
    onlyAlive,
    setOnlyAlive,
    onlyResidential,
    setOnlyResidential,
    badgeFilter,
    setBadgeFilter,
    regions,
    filteredNodes,
  };
}

export type NodeQualityFilter = ReturnType<typeof useNodeQualityFilter>;
