import type { TopologyEdge, TopologyGraph, TopologyNode } from '@subdeck/shared';

export interface PositionedNode extends TopologyNode {
  x: number;
  y: number;
  col: number;
}

export const NODE_W = 196;
export const NODE_H = 44;

const GROUP_TYPE_COLORS: Record<
  string,
  { bg: string; darkBg: string; border: string; darkBorder: string; badge: string }
> = {
  select: {
    bg: '#eef2ff',
    darkBg: '#1e1b4b',
    border: '#6366f1',
    darkBorder: '#818cf8',
    badge: '手动',
  },
  'url-test': {
    bg: '#ecfdf5',
    darkBg: '#064e3b',
    border: '#10b981',
    darkBorder: '#34d399',
    badge: '测速',
  },
  fallback: {
    bg: '#fffbeb',
    darkBg: '#451a03',
    border: '#f59e0b',
    darkBorder: '#fbbf24',
    badge: '容灾',
  },
  'load-balance': {
    bg: '#f0f9ff',
    darkBg: '#0c4a6e',
    border: '#0ea5e9',
    darkBorder: '#38bdf8',
    badge: '均衡',
  },
};

export function filterTopology(
  graph: TopologyGraph,
  filterMode: 'all' | 'groups-only' | 'cycles-only',
): { nodes: TopologyNode[]; edges: TopologyEdge[] } {
  let nodes = graph.nodes;
  let edges = graph.edges;
  if (filterMode === 'groups-only') {
    nodes = nodes.filter((n) => n.kind === 'group' || n.kind === 'builtin');
    const ids = new Set(nodes.map((n) => n.id));
    edges = edges.filter((e) => ids.has(e.source) && ids.has(e.target));
  } else if (filterMode === 'cycles-only') {
    const cycleIds = new Set(nodes.filter((n) => n.inCycle).map((n) => n.id));
    nodes = nodes.filter((n) => cycleIds.has(n.id));
    edges = edges.filter((e) => e.inCycle || (cycleIds.has(e.source) && cycleIds.has(e.target)));
  }
  return { nodes, edges };
}

export function computeTopologyLayout(filtered: { nodes: TopologyNode[]; edges: TopologyEdge[] }): {
  positioned: Map<string, PositionedNode>;
  width: number;
  height: number;
} {
  const rulesets = filtered.nodes.filter((n) => n.kind === 'ruleset' || n.kind === 'source');
  const groups = filtered.nodes.filter((n) => n.kind === 'group');
  const builtins = filtered.nodes.filter((n) => n.kind === 'builtin');

  const groupIdSet = new Set(groups.map((g) => g.id));
  const depth = new Map<string, number>();
  for (const g of groups) depth.set(g.id, 0);

  for (let pass = 0; pass < Math.min(groups.length, 6); pass++) {
    for (const e of filtered.edges) {
      if (groupIdSet.has(e.source) && groupIdSet.has(e.target) && e.source !== e.target) {
        const nextDepth = Math.min((depth.get(e.source) ?? 0) + 1, 3);
        if (nextDepth > (depth.get(e.target) ?? 0)) {
          depth.set(e.target, nextDepth);
        }
      }
    }
  }

  const colBuckets = new Map<number, TopologyNode[]>();
  const pushBucket = (col: number, node: TopologyNode) => {
    const list = colBuckets.get(col) ?? [];
    list.push(node);
    colBuckets.set(col, list);
  };

  const hasLeftCol = rulesets.length > 0;
  const baseGroupCol = hasLeftCol ? 1 : 0;

  for (const r of rulesets) pushBucket(0, r);
  for (const g of groups) pushBucket(baseGroupCol + (depth.get(g.id) ?? 0), g);
  const maxGroupCol =
    groups.length > 0
      ? Math.max(...groups.map((g) => baseGroupCol + (depth.get(g.id) ?? 0)))
      : baseGroupCol;
  for (const b of builtins) pushBucket(maxGroupCol + 1, b);

  const sortedCols = [...colBuckets.keys()].sort((a, b) => a - b);
  const colXGap = 270;
  const rowYGap = 62;
  const padX = 28;
  const padY = 28;

  const positioned = new Map<string, PositionedNode>();
  let maxRows = 1;

  sortedCols.forEach((col, colIdx) => {
    const list = colBuckets.get(col) ?? [];
    maxRows = Math.max(maxRows, list.length);
    list.forEach((node, rowIdx) => {
      positioned.set(node.id, {
        ...node,
        col: colIdx,
        x: padX + colIdx * colXGap,
        y: padY + rowIdx * rowYGap,
      });
    });
  });

  const width = Math.max(680, padX * 2 + Math.max(sortedCols.length - 1, 0) * colXGap + NODE_W);
  const height = Math.max(320, padY * 2 + Math.max(maxRows - 1, 0) * rowYGap + NODE_H);

  return { positioned, width, height };
}

export function buildEdgePath(src: PositionedNode, dst: PositionedNode): string {
  const x1 = src.x + NODE_W;
  const y1 = src.y + NODE_H / 2;
  const x2 = dst.x;
  const y2 = dst.y + NODE_H / 2;

  if (src.col === dst.col) {
    const loopOffset = 40 + (Math.abs(src.y - dst.y) > 0 ? 14 : 28);
    return `M ${x1} ${y1} C ${x1 + loopOffset} ${y1}, ${x1 + loopOffset} ${y2}, ${x1} ${y2}`;
  }
  if (src.col > dst.col) {
    const midY = Math.min(y1, y2) - 36;
    return `M ${src.x + NODE_W / 2} ${src.y} Q ${(x1 + x2) / 2} ${midY} ${dst.x + NODE_W / 2} ${dst.y}`;
  }
  const dx = Math.max(40, (x2 - x1) * 0.45);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export function getEdgeVisual(
  edge: TopologyEdge,
  isDark: boolean,
  isHighlighted: boolean,
): {
  stroke: string;
  strokeWidth: number;
  strokeDasharray: string | undefined;
  marker: string;
  opacity: number;
} {
  const isCycle = Boolean(edge.inCycle);
  const isDialer = edge.kind === 'dialer';

  const stroke = isCycle
    ? '#f43f5e'
    : isDialer
      ? isDark
        ? '#a78bfa'
        : '#7c3aed'
      : edge.kind === 'rule'
        ? isDark
          ? '#334155'
          : '#cbd5e1'
        : isDark
          ? '#64748b'
          : '#94a3b8';
  const marker = isCycle
    ? 'url(#arrow-cycle)'
    : isDialer
      ? 'url(#arrow-dialer)'
      : 'url(#arrow-member)';

  return {
    stroke,
    strokeWidth: isCycle ? 2.4 : isDialer ? 2 : 1.3,
    strokeDasharray: isDialer ? '5 4' : undefined,
    marker,
    opacity: isHighlighted ? (isCycle ? 1 : 0.85) : 0.16,
  };
}

export function getNodeFill(node: TopologyNode, isDark: boolean): string {
  const groupPalette = node.groupType ? GROUP_TYPE_COLORS[node.groupType] : undefined;

  return node.inCycle
    ? isDark
      ? '#4c0519'
      : '#fff1f2'
    : node.kind === 'group'
      ? ((isDark ? groupPalette?.darkBg : groupPalette?.bg) ?? (isDark ? '#0f172a' : '#f8fafc'))
      : node.kind === 'builtin'
        ? isDark
          ? '#1e293b'
          : '#f1f5f9'
        : isDark
          ? '#0f172a'
          : '#ffffff';
}

export function getNodeStroke(node: TopologyNode, isDark: boolean, isHovered: boolean): string {
  const groupPalette = node.groupType ? GROUP_TYPE_COLORS[node.groupType] : undefined;

  return node.inCycle
    ? '#f43f5e'
    : isHovered
      ? isDark
        ? '#818cf8'
        : '#4f46e5'
      : node.kind === 'group'
        ? ((isDark ? groupPalette?.darkBorder : groupPalette?.border) ??
          (isDark ? '#475569' : '#cbd5e1'))
        : isDark
          ? '#334155'
          : '#cbd5e1';
}

export function getKindBadge(node: TopologyNode): string {
  const groupPalette = node.groupType ? GROUP_TYPE_COLORS[node.groupType] : undefined;

  return node.kind === 'group'
    ? (groupPalette?.badge ?? '策略组')
    : node.kind === 'ruleset'
      ? '规则集'
      : node.kind === 'builtin'
        ? '内置'
        : '源';
}
