import type { TopologyEdge, TopologyGraph, TopologyNode } from '@subdeck/shared';
import { AlertTriangle, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTheme } from '@/lib/theme';
import { Badge, Button } from './ui/Primitives';

interface PositionedNode extends TopologyNode {
  x: number;
  y: number;
  col: number;
}

const NODE_W = 196;
const NODE_H = 44;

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

export function TopologyGraphView({
  graph,
  onSelectGroupId,
}: {
  graph: TopologyGraph;
  onSelectGroupId?: (groupId: string) => void;
}) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  const [filterMode, setFilterMode] = useState<'all' | 'groups-only' | 'cycles-only'>('all');
  const [zoom, setZoom] = useState(1);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const filtered = useMemo(() => {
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
  }, [graph, filterMode]);

  const layout = useMemo(() => {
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
  }, [filtered]);

  const cycleCount = graph.nodes.filter((n) => n.inCycle).length;

  const connectedEdges = useMemo(() => {
    if (!hoveredId) return null;
    const set = new Set<string>();
    for (const e of filtered.edges) {
      if (e.source === hoveredId || e.target === hoveredId) {
        set.add(e.id);
      }
    }
    return set;
  }, [filtered.edges, hoveredId]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-950/60">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`rounded-md px-2.5 py-1 font-medium ${
                filterMode === 'all'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              全部节点 ({graph.nodes.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('groups-only')}
              className={`rounded-md px-2.5 py-1 font-medium ${
                filterMode === 'groups-only'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              仅策略组与链式
            </button>
            {cycleCount > 0 && (
              <button
                type="button"
                onClick={() => setFilterMode('cycles-only')}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  filterMode === 'cycles-only'
                    ? 'bg-rose-600 text-white'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                仅看环路 ({cycleCount})
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pl-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 bg-slate-400 dark:bg-slate-500" /> 成员/规则
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-violet-500 dark:border-violet-400" />{' '}
              链式代理 (dialer)
            </span>
            {cycleCount > 0 && (
              <Badge tone="rose">
                <AlertTriangle className="h-3 w-3" /> 存在依赖环路
              </Badge>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1">
          <Button
            size="xs"
            variant="outline"
            onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2)))}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          <span className="w-12 text-center font-mono text-xs text-slate-600 dark:text-slate-300">
            {Math.round(zoom * 100)}%
          </span>
          <Button
            size="xs"
            variant="outline"
            onClick={() => setZoom((z) => Math.min(1.8, +(z + 0.15).toFixed(2)))}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>
          <Button size="xs" variant="outline" onClick={() => setZoom(1)}>
            <RotateCcw className="h-3 w-3" /> 重置
          </Button>
        </div>
      </div>

      <div className="max-h-[560px] overflow-auto rounded-xl border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/70">
        {filtered.nodes.length === 0 ? (
          <div className="flex h-64 items-center justify-center text-xs text-slate-400 dark:text-slate-500">
            当前过滤条件下无拓扑节点
          </div>
        ) : (
          <svg
            role="img"
            aria-label="节点拓扑图"
            width={layout.width * zoom}
            height={layout.height * zoom}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            className="block select-none"
          >
            <defs>
              <marker
                id="arrow-member"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill={isDark ? '#64748b' : '#94a3b8'} />
              </marker>
              <marker
                id="arrow-dialer"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill={isDark ? '#a78bfa' : '#7c3aed'} />
              </marker>
              <marker
                id="arrow-cycle"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#f43f5e" />
              </marker>
            </defs>

            {/* Edges */}
            {filtered.edges.map((edge: TopologyEdge) => {
              const src = layout.positioned.get(edge.source);
              const dst = layout.positioned.get(edge.target);
              if (!src || !dst) return null;

              const isCycle = Boolean(edge.inCycle);
              const isDialer = edge.kind === 'dialer';
              const isHighlighted = connectedEdges ? connectedEdges.has(edge.id) : true;

              const x1 = src.x + NODE_W;
              const y1 = src.y + NODE_H / 2;
              const x2 = dst.x;
              const y2 = dst.y + NODE_H / 2;

              let pathD: string;
              if (src.col === dst.col) {
                const loopOffset = 40 + (Math.abs(src.y - dst.y) > 0 ? 14 : 28);
                pathD = `M ${x1} ${y1} C ${x1 + loopOffset} ${y1}, ${x1 + loopOffset} ${y2}, ${x1} ${y2}`;
              } else if (src.col > dst.col) {
                const midY = Math.min(y1, y2) - 36;
                pathD = `M ${src.x + NODE_W / 2} ${src.y} Q ${(x1 + x2) / 2} ${midY} ${dst.x + NODE_W / 2} ${dst.y}`;
              } else {
                const dx = Math.max(40, (x2 - x1) * 0.45);
                pathD = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
              }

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

              return (
                <path
                  key={edge.id}
                  d={pathD}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={isCycle ? 2.4 : isDialer ? 2 : 1.3}
                  strokeDasharray={isDialer ? '5 4' : undefined}
                  markerEnd={marker}
                  opacity={isHighlighted ? (isCycle ? 1 : 0.85) : 0.16}
                />
              );
            })}

            {/* Nodes */}
            {[...layout.positioned.values()].map((node) => {
              const isHovered = hoveredId === node.id;
              const groupPalette = node.groupType ? GROUP_TYPE_COLORS[node.groupType] : undefined;

              const fill = node.inCycle
                ? isDark
                  ? '#4c0519'
                  : '#fff1f2'
                : node.kind === 'group'
                  ? ((isDark ? groupPalette?.darkBg : groupPalette?.bg) ??
                    (isDark ? '#0f172a' : '#f8fafc'))
                  : node.kind === 'builtin'
                    ? isDark
                      ? '#1e293b'
                      : '#f1f5f9'
                    : isDark
                      ? '#0f172a'
                      : '#ffffff';

              const stroke = node.inCycle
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

              const kindBadge =
                node.kind === 'group'
                  ? (groupPalette?.badge ?? '策略组')
                  : node.kind === 'ruleset'
                    ? '规则集'
                    : node.kind === 'builtin'
                      ? '内置'
                      : '源';

              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  onMouseEnter={() => setHoveredId(node.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => {
                    if (node.kind === 'group' && onSelectGroupId) {
                      onSelectGroupId(node.id.replace(/^group:/, ''));
                    }
                  }}
                  className={
                    node.kind === 'group' && onSelectGroupId ? 'cursor-pointer' : 'cursor-default'
                  }
                >
                  <rect
                    width={NODE_W}
                    height={NODE_H}
                    rx={10}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={node.inCycle || isHovered ? 2 : 1.2}
                  />
                  <text
                    x={10}
                    y={19}
                    fontSize={12}
                    fontWeight={600}
                    fill={isDark ? '#f1f5f9' : '#0f172a'}
                  >
                    {node.label.length > 18 ? `${node.label.slice(0, 17)}…` : node.label}
                  </text>
                  <text x={10} y={34} fontSize={10} fill={isDark ? '#94a3b8' : '#64748b'}>
                    {kindBadge}
                    {node.hitCount !== undefined ? ` | 命中 ${node.hitCount} 节点` : ''}
                  </text>
                  {node.inCycle && (
                    <text x={NODE_W - 34} y={26} fontSize={10} fontWeight={700} fill="#fb7185">
                      环路
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        )}
      </div>
    </div>
  );
}
