import { Activity, Gauge, Play, RefreshCw, Settings2 } from 'lucide-react';
import type { ProbePluginInfo } from '@subdeck/shared';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import type { ProbeProgress } from '../hooks/useProbeStream';

export interface NodeQualityToolbarProps {
  coreAvailable: boolean;
  probing: boolean;
  progress: ProbeProgress | null;
  plugins: ProbePluginInfo[];
  activePluginIds: string[];
  selectedCount: number;
  totalNodes: number;
  configOpen: boolean;
  onToggleConfig: () => void;
  onTogglePlugin: (pluginId: string) => void;
  onSpeedTest: () => void;
  onRunProbe: () => void;
  onRefresh: () => void;
}

/** 顶部操作栏：内核状态、检测项抽屉、体检按钮与 SSE 实时进度条。 */
export function NodeQualityToolbar({
  coreAvailable,
  probing,
  progress,
  plugins,
  activePluginIds,
  selectedCount,
  totalNodes,
  configOpen,
  onToggleConfig,
  onTogglePlugin,
  onSpeedTest,
  onRunProbe,
  onRefresh,
}: NodeQualityToolbarProps) {
  return (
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
          <Button size="sm" variant="outline" onClick={onToggleConfig}>
            <Settings2 className="h-3.5 w-3.5" />
            检测项 ({activePluginIds.length})
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!coreAvailable || probing || selectedCount === 0}
            onClick={onSpeedTest}
          >
            <Gauge className="h-3.5 w-3.5" />
            抽测速度 ({selectedCount})
          </Button>
          <Button
            size="sm"
            disabled={!coreAvailable || probing || totalNodes === 0}
            loading={probing}
            onClick={onRunProbe}
          >
            <Play className="h-3.5 w-3.5" />
            {selectedCount > 0 ? `体检选中 (${selectedCount})` : '一键全量体检'}
          </Button>
          <Button size="sm" variant="outline" onClick={onRefresh}>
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
                onClick={() => onTogglePlugin(p.id)}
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
                width: `${
                  progress.total > 0
                    ? Math.min(100, (progress.completed / progress.total) * 100)
                    : 0
                }%`,
              }}
            />
          </div>
        </div>
      )}
    </Card>
  );
}
