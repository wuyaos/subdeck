import type { NodeHealthListResponse } from '@subdeck/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import type { InspectNodesResponseDto } from '@/api/endpoints/v3.api';
import { queryKeys } from '@/api/query-keys';
import { parseProbeStreamEvent, streamSse } from '@/api/sse-client';
import { useToast } from '@/components/ui/Toast';
import {
  applyProbeBatchToHealthCache,
  applyProbeBatchToInspectCache,
  formatProbeDoneToast,
  type ProbeStreamPatch,
  phaseProgress,
} from '../lib/merge-probe-stream';

export interface ProbeRunOptions {
  sourceIds?: string[];
  nodeIds?: string[];
  speedTest?: boolean;
}

export interface ProbeProgress {
  completed: number;
  total: number;
  alive: number;
  phase: 1 | 2;
  current?: string;
}

/** stop() 发出显式中止后，等待服务端落库并回发 done 帧的最长时间（超时本地断流兜底）。 */
const ABORT_GRACE_MS = 15_000;
/** SSE 流式节点更新的批量合并间隔，避免高并发测活每帧触发全表重渲染。 */
const STREAM_FLUSH_MS = 120;

/**
 * `POST /api/probes/run` 的流式体检：持有 probing / progress 状态，逐帧消费 SSE，
 * 结束后失效 `probe-health`。
 *
 * 帧判型用 `data.type ?? event`（见 `parseProbeStreamEvent`），服务端 `error` 帧
 * 因此能真正弹出 toast；`done` 帧沿用既有的 `alive !== undefined && total !== undefined` 判定。
 *
 * stop() 的契约 C1 时序：先 POST /api/probes/abort（服务端把当前任务标记为显式中止，
 * 编排器立刻结束并**落库已产出的部分结果**），随后保持 SSE 打开等待 `done{aborted:true}`
 * 帧拿到精确的保留条数；若服务端迟迟不收尾，超时后本地 AbortController 兜底断流。
 * 单纯断流（不调 abort）服务端会视为断连且不落库，因此顺序不可颠倒。
 */
export function useProbeStream() {
  const qc = useQueryClient();
  const toast = useToast();
  const [probing, setProbing] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [progress, setProgress] = useState<ProbeProgress | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const stoppedRef = useRef(false);
  const graceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPatchesRef = useRef<ProbeStreamPatch[]>([]);
  const flushTimerRef = useRef<number | null>(null);

  const flushPatches = useCallback(() => {
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const patches = pendingPatchesRef.current;
    if (patches.length === 0) return;
    pendingPatchesRef.current = [];
    qc.setQueryData<NodeHealthListResponse>(queryKeys.probes.health(), (prev) =>
      applyProbeBatchToHealthCache(prev, patches),
    );
    qc.setQueriesData<InspectNodesResponseDto>({ queryKey: ['node-pools', 'inspect'] }, (prev) =>
      applyProbeBatchToInspectCache(prev, patches),
    );
  }, [qc]);

  const scheduleFlush = useCallback(
    (patch: ProbeStreamPatch) => {
      pendingPatchesRef.current.push(patch);
      if (flushTimerRef.current === null) {
        flushTimerRef.current = window.setTimeout(() => {
          flushTimerRef.current = null;
          flushPatches();
        }, STREAM_FLUSH_MS);
      }
    },
    [flushPatches],
  );

  useEffect(
    () => () => {
      // 组件卸载：先显式中止（等请求先发到服务端落库），再断流（短超时兜底）。
      const controller = controllerRef.current;
      if (controller && !stoppedRef.current) {
        stoppedRef.current = true;
        const fallbackTimer = setTimeout(() => controller.abort(), 600);
        void api
          .abortProbeRun()
          .catch(() => undefined)
          .finally(() => {
            clearTimeout(fallbackTimer);
            controller.abort();
          });
      }
      if (graceTimerRef.current !== null) clearTimeout(graceTimerRef.current);
      if (flushTimerRef.current !== null) window.clearTimeout(flushTimerRef.current);
    },
    [],
  );

  const stop = useCallback(async () => {
    const controller = controllerRef.current;
    if (!controller || stoppedRef.current) return;
    stoppedRef.current = true;
    setStopping(true);
    try {
      const res = await api.abortProbeRun();
      if (res.aborted) {
        toast.info('正在停止检测', '服务端正在保存已产出的部分结果…');
        // 不立即断流：等服务端 done{aborted:true} 帧（内含保留条数），超时再兜底断开。
        if (graceTimerRef.current === null) {
          graceTimerRef.current = setTimeout(() => {
            stoppedRef.current = true;
            controller.abort();
            toast.warn('已停止检测', '服务端收尾较慢，结果保存完成后可刷新查看');
          }, ABORT_GRACE_MS);
        }
      } else {
        stoppedRef.current = false;
        setStopping(false);
        toast.info('当前没有进行中的检测任务');
      }
    } catch (err) {
      // abort 请求本身失败：只能本地断流（服务端将视为断连、不落库）。
      stoppedRef.current = true;
      controller.abort();
      toast.error(
        '停止检测失败',
        `已断开连接，本次结果不会保存：${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }, [toast]);

  const runProbe = async (opts: ProbeRunOptions, pluginIds: string[], totalNodes: number) => {
    if (probing) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    stoppedRef.current = false;
    setProbing(true);
    setProgress({ phase: 1, completed: 0, total: opts.nodeIds?.length ?? totalNodes, alive: 0 });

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
          signal: controller.signal,
        },
        (frame) => {
          const ev = parseProbeStreamEvent(frame);
          if (!ev) return;
          if (ev.type === 'progress' || ev.type === 'liveness') {
            if (ev.result) {
              scheduleFlush({ type: ev.type, result: ev.result });
            }
            setProgress(phaseProgress(ev));
          } else if (ev.type === 'start') {
            setProgress(phaseProgress(ev));
          } else if (ev.message && ev.type === 'error') {
            toast.error('体检异常', ev.message);
          } else if (ev.aborted || (ev.alive !== undefined && ev.total !== undefined)) {
            if (ev.aborted && graceTimerRef.current !== null) {
              clearTimeout(graceTimerRef.current);
              graceTimerRef.current = null;
            }
            const msg = formatProbeDoneToast(ev);
            if (msg) {
              if (msg.level === 'warn') toast.warn(msg.title, msg.detail);
              else if (msg.level === 'info') toast.info(msg.title, msg.detail);
              else toast.success(msg.title, msg.detail);
            }
          }
        },
      );
    } catch (err) {
      if (!stoppedRef.current && !(err instanceof Error && err.name === 'AbortError')) {
        toast.error('体检启动失败', err instanceof Error ? err.message : String(err));
      }
    } finally {
      flushPatches();
      void qc.invalidateQueries({ queryKey: queryKeys.outputs.livePreviewAll() });
      void qc.invalidateQueries({ queryKey: queryKeys.probes.health() });
      void qc.invalidateQueries({ queryKey: queryKeys.templates.clientViewsAll() });
      void qc.invalidateQueries({ queryKey: queryKeys.pools.all() });
      if (graceTimerRef.current !== null) {
        clearTimeout(graceTimerRef.current);
        graceTimerRef.current = null;
      }
      controllerRef.current = null;
      stoppedRef.current = false;
      setProbing(false);
      setStopping(false);
      setProgress(null);
    }
  };

  return { probing, stopping, progress, runProbe, stop };
}
