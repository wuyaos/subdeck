import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Activity,
  CheckCircle2,
  Gauge,
  Play,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { api } from '@/lib/api-client';
import { Badge, Button, Card, Input, Select } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';

export function NodeQualityExplorer() {
  const qc = useQueryClient();
  const toast = useToast();
  const parentRef = useRef<HTMLDivElement>(null);

  const [search, setSearch] = useState('');
  const [regionFilter, setRegionFilter] = useState('ALL');
  const [onlyAlive, setOnlyAlive] = useState(false);
  const [onlyResidential, setOnlyResidential] = useState(false);
  const [badgeFilter, setBadgeFilter] = useState('ALL');
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set());
  const [configOpen, setConfigOpen] = useState(false);
  const [selectedPlugins, setSelectedPlugins] = useState<string[] | null>(null);

  // Live SSE probe progress
  const [probing, setProbing] = useState(false);
  const [progress, setProgress] = useState<{ completed: number; total: number; alive: number; current?: string } | null>(null);

  const pluginsQuery = useQuery({
    queryKey: ['probe-plugins'],
    queryFn: api.getProbePlugins,
  });

  const healthQuery = useQuery({
    queryKey: ['probe-health'],
    queryFn: api.getProbeHealth,
  });

  const plugins = pluginsQuery.data?.plugins ?? [];
  const activePluginIds = useMemo(() => {
    if (selectedPlugins !== null) return selectedPlugins;
    return plugins.filter((p) => p.defaultEnabled).map((p) => p.id);
  }, [plugins, selectedPlugins]);

  const allNodes = healthQuery.data?.nodes ?? [];
  const scorecards = healthQuery.data?.scorecards ?? [];
  const coreAvailable = healthQuery.data?.available ?? pluginsQuery.data?.available ?? false;

  const regions = useMemo(() => {
    const set = new Set<string>();
    for (const n of allNodes) {
      if (n.region) set.add(n.region.toUpperCase());
    }
    return [...set].sort();
  }, [allNodes]);

  const filteredNodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allNodes.filter((n) => {
      if (q && !n.name.toLowerCase().includes(q) && !n.sourceName.toLowerCase().includes(q) && !n.server.toLowerCase().includes(q)) {
        return false;
      }
      if (regionFilter !== 'ALL' && (n.region ?? '').toUpperCase() !== regionFilter) return false;
      if (onlyAlive && !n.health?.alive) return false;
      if (onlyResidential && n.health?.ispType !== 'residential' && !n.health?.isNativeIp) return false;
      if (badgeFilter !== 'ALL') {
        if (badgeFilter === 'CF_DRIFT') {
          if (n.health?.cfStatus !== 'ok_drift') return false;
        } else if (!n.health?.checks?.[badgeFilter]?.ok) {
          return false;
        }
      }
      return true;
    });
  }, [allNodes, search, regionFilter, onlyAlive, onlyResidential, badgeFilter]);

  const rowVirtualizer = useVirtualizer({
    count: filteredNodes.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 54,
    overscan: 10,
  });

  const runProbe = async (opts: { sourceIds?: string[]; nodeIds?: string[]; speedTest?: boolean } = {}) => {
    if (probing) return;
    setProbing(true);
    setProgress({ completed: 0, total: opts.nodeIds?.length ?? allNodes.length, alive: 0 });

    try {
      const resp = await fetch('/api/probes/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          sourceIds: opts.sourceIds,
          nodeIds: opts.nodeIds,
          pluginIds: activePluginIds,
          speedTest: Boolean(opts.speedTest),
        }),
      });
      if (!resp.ok || !resp.body) {
        const errText = await resp.text();
        throw new Error(errText || `HTTP ${resp.status}`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const chunks = buf.split('\n\n');
        buf = chunks.pop() ?? '';

        for (const chunk of chunks) {
          const dataLine = chunk
            .split('\n')
            .find((l) => l.startsWith('data:'));
          if (!dataLine) continue;
          try {
            const payload = JSON.parse(dataLine.slice(5).trim()) as {
              type?: string;
              completed?: number;
              total?: number;
              aliveCount?: number;
              alive?: number;
              nodeName?: string;
              skippedDirtyWrite?: boolean;
              message?: string;
            };
            if (payload.type === 'progress') {
              setProgress({
                completed: payload.completed ?? 0,
                total: payload.total ?? 0,
                alive: payload.aliveCount ?? 0,
                current: payload.nodeName,
              });
            } else if (payload.message && payload.type === 'error') {
              toast.error('体检异常', payload.message);
            } else if (payload.alive !== undefined && payload.total !== undefined) {
              if (payload.skippedDirtyWrite) {
                toast.warn('存活率低于 10%，已跳过覆盖历史体检数据', `存活 ${payload.alive}/${payload.total}`);
              } else {
                toast.success('节点体检完成', `存活 ${payload.alive}/${payload.total}`);
              }
            }
          } catch {
            // Ignore malformed chunk
          }
        }
      }
      await qc.invalidateQueries({ queryKey: ['probe-health'] });
    } catch (err) {
      toast.error('体检启动失败', err instanceof Error ? err.message : String(err));
    } finally {
      setProbing(false);
      setProgress(null);
    }
  };

  const toggleNodeSelect = (id: string) => {
    setSelectedNodeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-4">
      {/* Top Action & Core Status Bar */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="h-4 w-4 text-indigo-500" />
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              六维节点质量体检引擎
            </span>
            {coreAvailable ? (
              <Badge tone="emerald">Mihomo 内核就绪</Badge>
            ) : (
              <Badge tone="amber">当前环境无本地内核（支持 /api/probes/ingest 上报）</Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setConfigOpen((v) => !v)}>
              <Settings2 className="h-3.5 w-3.5" />
              检测项 ({activePluginIds.length})
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!coreAvailable || probing || selectedNodeIds.size === 0}
              onClick={() => runProbe({ nodeIds: [...selectedNodeIds], speedTest: true })}
            >
              <Gauge className="h-3.5 w-3.5" />
              抽测速度 ({selectedNodeIds.size})
            </Button>
            <Button
              size="sm"
              disabled={!coreAvailable || probing || allNodes.length === 0}
              loading={probing}
              onClick={() =>
                runProbe(selectedNodeIds.size > 0 ? { nodeIds: [...selectedNodeIds] } : {})
              }
            >
              <Play className="h-3.5 w-3.5" />
              {selectedNodeIds.size > 0 ? `体检选中 (${selectedNodeIds.size})` : '一键全量体检'}
            </Button>
            <Button size="sm" variant="outline" onClick={() => healthQuery.refetch()}>
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {/* Plugin Config Drawer */}
        {configOpen && (
          <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
            {plugins.map((p) => {
              const active = activePluginIds.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    const next = active
                      ? activePluginIds.filter((id) => id !== p.id)
                      : [...activePluginIds, p.id];
                    setSelectedPlugins(next);
                  }}
                  className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs transition-colors ${
                    active
                      ? 'border-indigo-500 bg-indigo-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {p.name} ({p.badge})
                </button>
              );
            })}
          </div>
        )}

        {/* Live SSE Progress Bar */}
        {progress && (
          <div className="mt-3 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
              <span>
                正在体检：{progress.completed} / {progress.total}（存活 {progress.alive}）
                {progress.current ? ` · ${progress.current}` : ''}
              </span>
              <span>
                {progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : 0}%
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full bg-indigo-600 transition-all"
                style={{
                  width: `${progress.total > 0 ? Math.min(100, (progress.completed / progress.total) * 100) : 0}%`,
                }}
              />
            </div>
          </div>
        )}
      </Card>

      {/* Per-Source Health Scorecards */}
      {scorecards.length > 0 && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {scorecards.map((sc) => {
            const alivePct = sc.checkedNodes > 0 ? Math.round((sc.aliveNodes / sc.checkedNodes) * 100) : 0;
            return (
              <Card key={sc.sourceId} className="space-y-2 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {sc.sourceName}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {sc.avgLatencyMs !== null && <Badge tone="sky">{sc.avgLatencyMs}ms</Badge>}
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={!coreAvailable || probing}
                      onClick={() => runProbe({ sourceIds: [sc.sourceId] })}
                    >
                      体检
                    </Button>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-1.5 text-center text-[11px]">
                  <div className="rounded bg-slate-50 p-1.5 dark:bg-slate-800/70">
                    <div className="text-slate-400">存活</div>
                    <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                      {sc.checkedNodes > 0 ? `${alivePct}%` : '-'}
                    </div>
                  </div>
                  <div className="rounded bg-slate-50 p-1.5 dark:bg-slate-800/70">
                    <div className="text-slate-400">AI</div>
                    <div className="font-semibold text-indigo-600 dark:text-indigo-400">{sc.aiUnlockedNodes}</div>
                  </div>
                  <div className="rounded bg-slate-50 p-1.5 dark:bg-slate-800/70">
                    <div className="text-slate-400">流媒体</div>
                    <div className="font-semibold text-sky-600 dark:text-sky-400">{sc.streamingUnlockedNodes}</div>
                  </div>
                  <div className="rounded bg-slate-50 p-1.5 dark:bg-slate-800/70">
                    <div className="text-slate-400">家宽</div>
                    <div className="font-semibold text-amber-600 dark:text-amber-400">{sc.residentialNodes}</div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Filter Bar + Virtualized Explorer Table */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3 dark:border-slate-800">
          <div className="relative min-w-[180px] flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索节点名 / 来源 / 服务器..."
              className="h-8 pl-8 text-xs"
            />
          </div>
          <Select value={regionFilter} onChange={(e) => setRegionFilter(e.target.value)} className="h-8 w-auto text-xs">
            <option value="ALL">全部地区</option>
            {regions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
          <Select value={badgeFilter} onChange={(e) => setBadgeFilter(e.target.value)} className="h-8 w-auto text-xs">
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
            onClick={() => setOnlyAlive((v) => !v)}
            className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs ${
              onlyAlive
                ? 'border-emerald-500 bg-emerald-600 text-white'
                : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
            }`}
          >
            仅存活
          </button>
          <button
            type="button"
            onClick={() => setOnlyResidential((v) => !v)}
            className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs ${
              onlyResidential
                ? 'border-amber-500 bg-amber-600 text-white'
                : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
            }`}
          >
            仅家宽/原生
          </button>
          <span className="text-xs text-slate-400">显示 {filteredNodes.length} / {allNodes.length}</span>
        </div>

        <div ref={parentRef} className="max-h-[540px] overflow-auto">
          <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative', width: '100%' }}>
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
                    onChange={() => toggleNodeSelect(n.id)}
                    className="h-3.5 w-3.5 accent-indigo-600"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-slate-900 dark:text-slate-100">{n.name}</div>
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
                      <Badge tone={h.fraudScore <= 20 ? 'emerald' : h.fraudScore <= 50 ? 'amber' : 'rose'}>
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
    </div>
  );
}
