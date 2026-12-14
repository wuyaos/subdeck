import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { queryKeys } from '@/api/query-keys';
import { parseProbeStreamEvent, streamSse } from '@/api/sse-client';
import { useToast } from '@/components/ui/Toast';

export interface ProbeRunOptions {
  sourceIds?: string[];
  nodeIds?: string[];
  speedTest?: boolean;
}

export interface ProbeProgress {
  completed: number;
  total: number;
  alive: number;
  current?: string;
}

/**
 * `POST /api/probes/run` 的流式体检：持有 probing / progress 状态，逐帧消费 SSE，
 * 结束后失效 `probe-health`。
 *
 * 帧判型用 `data.type ?? event`（见 `parseProbeStreamEvent`），服务端 `error` 帧
 * 因此能真正弹出 toast；`done` 帧沿用既有的 `alive !== undefined && total !== undefined` 判定。
 */
export function useProbeStream() {
  const qc = useQueryClient();
  const toast = useToast();
  const [probing, setProbing] = useState(false);
  const [progress, setProgress] = useState<ProbeProgress | null>(null);

  const runProbe = async (opts: ProbeRunOptions, pluginIds: string[], totalNodes: number) => {
    if (probing) return;
    setProbing(true);
    setProgress({ completed: 0, total: opts.nodeIds?.length ?? totalNodes, alive: 0 });

    try {
      await streamSse(
        '/api/probes/run',
        {
          body: {
            sourceIds: opts.sourceIds,
            nodeIds: opts.nodeIds,
            pluginIds,
            speedTest: Boolean(opts.speedTest),
          },
        },
        (frame) => {
          const ev = parseProbeStreamEvent(frame);
          if (!ev) return;
          if (ev.type === 'progress' || ev.type === 'liveness') {
            // 两阶段口径：Pass 2 帧的 completed 是工作量（终值 = total + aliveTotal），
            // 分母随 phase 切换，避免进度显示越过 100% 后又回退。
            setProgress({
              completed: ev.completed ?? 0,
              total: ev.phase === 2 ? (ev.total ?? 0) + (ev.aliveTotal ?? 0) : (ev.total ?? 0),
              alive: ev.aliveCount ?? 0,
              current: ev.nodeName,
            });
          } else if (ev.type === 'start' && ev.phase === 2) {
            setProgress((prev) =>
              prev ? { ...prev, total: (ev.total ?? 0) + (ev.aliveTotal ?? 0) } : prev,
            );
          } else if (ev.message && ev.type === 'error') {
            toast.error('体检异常', ev.message);
          } else if (ev.alive !== undefined && ev.total !== undefined) {
            if (ev.skippedDirtyWrite) {
              toast.warn('存活率低于 10%，已跳过覆盖历史体检数据', `存活 ${ev.alive}/${ev.total}`);
            } else {
              toast.success('节点体检完成', `存活 ${ev.alive}/${ev.total}`);
            }
          }
        },
      );
      await qc.invalidateQueries({ queryKey: queryKeys.probes.health() });
    } catch (err) {
      toast.error('体检启动失败', err instanceof Error ? err.message : String(err));
    } finally {
      setProbing(false);
      setProgress(null);
    }
  };

  return { probing, progress, runProbe };
}
