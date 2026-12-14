import { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { CheckCircle2, Search, ShieldAlert, XCircle } from 'lucide-react';
import { Badge, Card, Input, Select } from '@/components/ui/Primitives';
import type { NodeQualityFilter } from '../hooks/useNodeQualityFilter';

export interface NodeQualityVirtualTableProps {
  filter: NodeQualityFilter;
  totalNodes: number;
  selectedNodeIds: Set<string>;
  onToggleSelect: (nodeId: string) => void;
}

/** 筛选栏 + 虚拟化节点表（同一 Card 内，保证与 v2 版布局一致）。 */
export function NodeQualityVirtualTable({
  filter,
  totalNodes,
  selectedNodeIds,
  onToggleSelect,
}: NodeQualityVirtualTableProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const { filteredNodes, regions } = filter;

  const rowVirtualizer = useVirtualizer({
    count: filteredNodes.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 54,
    overscan: 10,
  });

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3 dark:border-slate-800">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
          <Input
            value={filter.search}
            onChange={(e) => filter.setSearch(e.target.value)}
            placeholder="搜索节点名 / 来源 / 服务器..."
            className="h-8 pl-8 text-xs"
          />
        </div>
        <Select
          value={filter.regionFilter}
          onChange={(e) => filter.setRegionFilter(e.target.value)}
          className="h-8 w-auto text-xs"
        >
          <option value="ALL">全部地区</option>
          {regions.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </Select>
        <Select
          value={filter.badgeFilter}
          onChange={(e) => filter.setBadgeFilter(e.target.value)}
          className="h-8 w-auto text-xs"
        >
          <option value="ALL">全部解锁</option>
          <option value="openai">OpenAI / GPT</option>
          <option value="claude">Claude</option>
          <option value="gemini">Gemini</option>
          <option value="netflix">Netflix</option>
          <option value="disney">Disney+</option>
          <option value="youtube">YouTube</option>
          <option value="CF_DRIFT">CF 双位置漂移</option>
        </Select>
        <button
          type="button"
          onClick={() => filter.setOnlyAlive((v) => !v)}
          className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs ${
            filter.onlyAlive
              ? 'border-emerald-500 bg-emerald-600 text-white'
              : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
          }`}
        >
          仅存活
        </button>
        <button
          type="button"
          onClick={() => filter.setOnlyResidential((v) => !v)}
          className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs ${
            filter.onlyResidential
              ? 'border-amber-500 bg-amber-600 text-white'
              : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
          }`}
        >
          仅家宽/原生
        </button>
        <span className="text-xs text-slate-400">
          显示 {filteredNodes.length} / {totalNodes}
        </span>
      </div>

      <div ref={parentRef} className="max-h-[540px] overflow-auto">
        <div
          style={{
            height: `${rowVirtualizer.getTotalSize()}px`,
            position: 'relative',
            width: '100%',
          }}
        >
          {rowVirtualizer.getVirtualItems().map((vRow) => {
            const n = filteredNodes[vRow.index]!;
            const h = n.health;
            const checked = selectedNodeIds.has(n.id);
            const okChecks = Object.values(h?.checks ?? {}).filter((c) => c.ok);
            return (
              <div
                key={n.id}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: `${vRow.size}px`,
                  transform: `translateY(${vRow.start}px)`,
                }}
                className="flex items-center gap-3 border-b border-slate-100 px-3 text-xs hover:bg-slate-50/70 dark:border-slate-800/80 dark:hover:bg-slate-800/40"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => onToggleSelect(n.id)}
                  className="h-3.5 w-3.5 accent-indigo-600"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                    {n.name}
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                    <span>{n.sourceName}</span>
                    <span>·</span>
                    <span>{n.protocol.toUpperCase()}</span>
                    {h?.exitIp && <span>· {h.exitIp}</span>}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {h ? (
                    h.alive ? (
                      <Badge tone="emerald">
                        <CheckCircle2 className="mr-0.5 inline h-3 w-3" />
                        {h.latencyMs !== null ? `${h.latencyMs}ms` : '存活'}
                      </Badge>
                    ) : (
                      <Badge tone="rose">
                        <XCircle className="mr-0.5 inline h-3 w-3" />
                        离线
                      </Badge>
                    )
                  ) : (
                    <Badge tone="neutral">未体检</Badge>
                  )}
                  {h?.cfStatus === 'ok_drift' && h.exitRegion && h.cfRegion && (
                    <Badge tone="amber">
                      <ShieldAlert className="mr-0.5 inline h-3 w-3" />
                      {h.exitRegion}→{h.cfRegion}
                    </Badge>
                  )}
                  {h?.ispType === 'residential' && <Badge tone="amber">家宽</Badge>}
                  {h?.isNativeIp && <Badge tone="sky">原生</Badge>}
                  {h?.fraudScore !== null && h?.fraudScore !== undefined && (
                    <Badge
                      tone={h.fraudScore <= 20 ? 'emerald' : h.fraudScore <= 50 ? 'amber' : 'rose'}
                    >
                      风险 {h.fraudScore}%
                    </Badge>
                  )}
                  {okChecks.slice(0, 4).map((c, idx) => (
                    <Badge key={idx} tone="indigo">
                      {c.badge}
                    </Badge>
                  ))}
                  {h?.speedKbps !== null && h?.speedKbps !== undefined && (
                    <Badge tone="sky">{(h.speedKbps / 1024).toFixed(1)} MB/s</Badge>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Card>
  );
}
