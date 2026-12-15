import type { TopologyEdge, TopologyGraph } from '@subdeck/shared';
import { AlertTriangle, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTheme } from '@/lib/theme';
import { Badge, Button } from '../ui/Primitives';
import {
  buildEdgePath,
  computeTopologyLayout,
  filterTopology,
  getEdgeVisual,
  getKindBadge,
  getNodeFill,
  getNodeStroke,
  NODE_H,
  NODE_W,
} from './topology-builder';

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

  const filtered = useMemo(() => filterTopology(graph, filterMode), [graph, filterMode]);

  const layout = useMemo(() => computeTopologyLayout(filtered), [filtered]);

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

              const isHighlighted = connectedEdges ? connectedEdges.has(edge.id) : true;
              const pathD = buildEdgePath(src, dst);
              const edgeVisual = getEdgeVisual(edge, isDark, isHighlighted);

              return (
                <path
                  key={edge.id}
                  d={pathD}
                  fill="none"
                  stroke={edgeVisual.stroke}
                  strokeWidth={edgeVisual.strokeWidth}
                  strokeDasharray={edgeVisual.strokeDasharray}
                  markerEnd={edgeVisual.marker}
                  opacity={edgeVisual.opacity}
                />
              );
            })}

            {/* Nodes */}
            {[...layout.positioned.values()].map((node) => {
              const isHovered = hoveredId === node.id;
              const fill = getNodeFill(node, isDark);
              const stroke = getNodeStroke(node, isDark, isHovered);
              const kindBadge = getKindBadge(node);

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

export default TopologyGraphView;
