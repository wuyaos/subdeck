import { DEFAULT_PROBE_PLUGIN_IDS } from '@subdeck/shared';
import { ProbeRunRequestSchema } from '@subdeck/shared/models';
import type { Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import { ApiError, parseJsonBody } from '../../middleware/error';
import type { AppDeps, AppHonoEnv, ProbeTargetItem } from '../../types';
import { scheduleAlertEvaluation } from '../alerts/dispatch';
import { writeAuditLog } from '../audit';
import { gatherNodesForCompile } from '../compile';
import { resolveStore } from './../store';
import { createDbIpCachePort } from './ip-cache';
import {
  consumeExplicitAbort,
  persistProbeResults,
  registerActiveRun,
  releaseProbeLock,
  tryAcquireProbeLock,
  unregisterActiveRun,
} from './store';
import { attachRelayDialersForProbing, dedupeProbeTargets } from './targets';

/**
 * POST /api/probes/run — gathers targets, acquires the global probe mutex, streams
 * progress as SSE and persists results. The mutex is held until the stream closes.
 */
export async function handleProbeRun(c: Context<AppHonoEnv>, deps: AppDeps): Promise<Response> {
  const adapter = deps.probeAdapter;
  const body = ProbeRunRequestSchema.parse(await parseJsonBody(c));
  if (!adapter?.getStatus().available) {
    throw new ApiError(
      503,
      'Mihomo probe core is unavailable in this runtime. Use Node.js deployment or POST /api/probes/ingest.',
      'PROBE_CORE_UNAVAILABLE',
    );
  }

  if (!tryAcquireProbeLock(adapter)) {
    throw new ApiError(409, '当前已有节点体检任务正在执行', 'PROBE_ALREADY_RUNNING');
  }

  let targetList: ProbeTargetItem[] = [];
  let pluginIds: string[] = [];
  try {
    const store = resolveStore(deps);
    const probeConfig = await store.settings.getProbeConfig();
    const enabledSources = await store.sources.listEnabledSourceIds();
    const targetSourceIds =
      body.sourceIds && body.sourceIds.length > 0
        ? body.sourceIds
        : enabledSources.map((s) => s.id);

    const [gathered, allEnabledGathered] = await Promise.all([
      gatherNodesForCompile(deps, {
        sourceIds: targetSourceIds,
        includeAllManualNodes: body.includeManualNodes,
        manualNodeIds: [],
      }),
      gatherNodesForCompile(deps, {
        sourceIds: enabledSources.map((s) => s.id),
        includeAllManualNodes: true,
        manualNodeIds: [],
      }),
    ]);

    let candidates = gathered.nodes;
    if (body.nodeIds && body.nodeIds.length > 0) {
      const allow = new Set(body.nodeIds);
      candidates = candidates.filter((n) => allow.has(n.id));
    }

    targetList = await attachRelayDialersForProbing(
      deps,
      allEnabledGathered.nodes,
      dedupeProbeTargets(candidates),
    );
    pluginIds =
      body.pluginIds && body.pluginIds.length > 0
        ? body.pluginIds
        : [
            ...(probeConfig.enabledPlugins.length > 0
              ? probeConfig.enabledPlugins
              : DEFAULT_PROBE_PLUGIN_IDS),
          ];
  } catch (err) {
    releaseProbeLock(adapter);
    throw err;
  }

  return streamSSE(c, async (stream) => {
    const abortCtrl = new AbortController();
    registerActiveRun(adapter, abortCtrl);
    stream.onAbort(() => {
      abortCtrl.abort();
    });

    try {
      await stream.writeSSE({
        event: 'start',
        data: JSON.stringify({ total: targetList.length, pluginIds }),
      });

      const results = await adapter.runProbe({
        nodes: targetList,
        pluginIds,
        concurrency: body.concurrency,
        timeoutMs: body.timeoutMs,
        speedTest: body.speedTest,
        speedTestDownloadMb: body.speedTestDownloadMb,
        ipCache: createDbIpCachePort(deps.dbRuntime),
        signal: abortCtrl.signal,
        onProgress: (ev) => {
          if (!abortCtrl.signal.aborted) {
            void stream.writeSSE({
              event: ev.type,
              data: JSON.stringify(ev),
            });
          }
        },
      });

      // 契约 C1：显式中止（POST /api/probes/abort）时适配器以已收集的部分结果 resolve ——
      // 照常落库并发 `done` 帧（aborted: true）；客户端断开导致的 abort 维持现状（不落库不发帧）。
      const explicitAbort = abortCtrl.signal.aborted && consumeExplicitAbort(adapter);
      if (abortCtrl.signal.aborted && !explicitAbort) {
        return;
      }

      const { written, skippedDirtyWrite } = await persistProbeResults(deps.dbRuntime, results, {
        executedPluginIds: pluginIds,
        isPartial: Boolean(body.pluginIds && body.pluginIds.length > 0),
      });
      const aliveCount = results.filter((r) => r.alive).length;
      await writeAuditLog(deps.dbRuntime, {
        category: 'probe',
        action: explicitAbort ? 'probe.manual.aborted' : 'probe.manual.done',
        level: skippedDirtyWrite ? 'warn' : 'info',
        detail: {
          total: results.length,
          alive: aliveCount,
          written,
          skippedDirtyWrite,
          plugins: pluginIds,
        },
      });

      await stream.writeSSE({
        event: 'done',
        data: JSON.stringify({
          total: results.length,
          alive: aliveCount,
          written,
          skippedDirtyWrite,
          ...(explicitAbort ? { aborted: true } : {}),
        }),
      });

      // 手动体检 done（含显式中止且有部分结果）后评估告警；后台执行，不影响 SSE 收尾。
      scheduleAlertEvaluation(deps, 'manual_probe');
    } catch (err) {
      if (!abortCtrl.signal.aborted) {
        await stream.writeSSE({
          event: 'error',
          data: JSON.stringify({
            message: err instanceof Error ? err.message : String(err),
          }),
        });
      }
    } finally {
      unregisterActiveRun(adapter);
      releaseProbeLock(adapter);
    }
  });
}
