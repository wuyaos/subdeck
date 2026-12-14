import { sources } from '@subdeck/db';
import { DEFAULT_PROBE_PLUGIN_IDS } from '@subdeck/shared';
import { eq } from 'drizzle-orm';
import type { AppDeps } from '../../types';
import { gatherNodesForCompile } from '../compile';
import { createDbIpCachePort } from './ip-cache';
import { releaseProbeLock, tryAcquireProbeLock, upsertNodeHealthBatch } from './store';
import { attachRelayDialersForProbing, dedupeProbeTargets } from './targets';

export async function runScheduledHealthProbe(
  deps: Pick<AppDeps, 'dbRuntime' | 'appSecret' | 'createProxyFetch' | 'probeAdapter'>,
): Promise<{ total: number; alive: number; skippedDirtyWrite: boolean; skippedBusy?: boolean }> {
  if (!deps.probeAdapter || !deps.probeAdapter.getStatus().available) {
    return { total: 0, alive: 0, skippedDirtyWrite: false };
  }

  if (!tryAcquireProbeLock(deps.probeAdapter)) {
    return { total: 0, alive: 0, skippedDirtyWrite: false, skippedBusy: true };
  }

  try {
    const enabledSources = await deps.dbRuntime.db
      .select({ id: sources.id })
      .from(sources)
      .where(eq(sources.enabled, 1));
    const targetSourceIds = enabledSources.map((s) => s.id);
    if (targetSourceIds.length === 0) {
      return { total: 0, alive: 0, skippedDirtyWrite: false };
    }

    const gathered = await gatherNodesForCompile(deps as AppDeps, {
      sourceIds: targetSourceIds,
      includeAllManualNodes: true,
      manualNodeIds: [],
    });

    const targetList = await attachRelayDialersForProbing(
      deps,
      gathered.nodes,
      dedupeProbeTargets(gathered.nodes),
    );
    if (targetList.length === 0) {
      return { total: 0, alive: 0, skippedDirtyWrite: false };
    }

    const results = await deps.probeAdapter.runProbe({
      nodes: targetList,
      pluginIds: [...DEFAULT_PROBE_PLUGIN_IDS],
      concurrency: 8,
      timeoutMs: 8000,
      speedTest: false,
      speedTestDownloadMb: 5,
      ipCache: createDbIpCachePort(deps.dbRuntime),
    });

    const aliveCount = results.filter((r) => r.alive).length;
    const { skippedDirtyWrite } = await upsertNodeHealthBatch(deps.dbRuntime, results);

    return { total: results.length, alive: aliveCount, skippedDirtyWrite };
  } finally {
    releaseProbeLock(deps.probeAdapter);
  }
}
