import type { NodeHealthDto, NodeHealthListResponse, SourceHealthScorecard } from '@subdeck/shared';
import type { InspectNodesResponseDto } from '@/api/endpoints/v3.api';

export interface ProbeStreamPatch {
  type: 'liveness' | 'progress';
  result: NodeHealthDto;
}

function mergeNodeHealth(prevHealth: NodeHealthDto | null, patch: ProbeStreamPatch): NodeHealthDto {
  const { result } = patch;
  if (patch.type === 'liveness') {
    if (!result.alive) {
      return prevHealth
        ? {
            ...prevHealth,
            alive: false,
            latencyMs: null,
            checks: result.checks,
            checkedAt: result.checkedAt,
          }
        : result;
    }
    if (prevHealth) {
      // Pass 1 测活存活时仅刷新存活/延迟/时间，100% 保留既有深度探测徽章避免闪白。
      return {
        ...prevHealth,
        alive: true,
        latencyMs: result.latencyMs,
        checkedAt: result.checkedAt,
      };
    }
    return result;
  }

  // Pass 2 深度探测：若本次未测速（speedKbps 为 null），保留历史有效测速值。
  if (result.speedKbps === null && prevHealth?.speedKbps != null) {
    return {
      ...result,
      speedKbps: prevHealth.speedKbps,
    };
  }
  return result;
}

function computeScorecardsFromNodes(
  nodes: NodeHealthListResponse['nodes'],
): SourceHealthScorecard[] {
  const bySource = new Map<
    string,
    {
      sourceName: string;
      total: number;
      checked: number;
      alive: number;
      ai: number;
      streaming: number;
      residential: number;
      latencySum: number;
      latencyCount: number;
      lastCheckedAt: number | null;
    }
  >();

  for (const node of nodes) {
    let agg = bySource.get(node.sourceId);
    if (!agg) {
      agg = {
        sourceName: node.sourceName,
        total: 0,
        checked: 0,
        alive: 0,
        ai: 0,
        streaming: 0,
        residential: 0,
        latencySum: 0,
        latencyCount: 0,
        lastCheckedAt: null,
      };
      bySource.set(node.sourceId, agg);
    }
    agg.total += 1;
    const h = node.health;
    if (!h) continue;
    agg.checked += 1;
    if (h.alive) agg.alive += 1;
    if (h.checks.openai?.ok || h.checks.claude?.ok || h.checks.gemini?.ok) agg.ai += 1;
    if (h.checks.netflix?.ok || h.checks.disney?.ok || h.checks.youtube?.ok) agg.streaming += 1;
    if (h.ispType === 'residential') agg.residential += 1;
    if (h.latencyMs !== null && h.latencyMs > 0) {
      agg.latencySum += h.latencyMs;
      agg.latencyCount += 1;
    }
    if (agg.lastCheckedAt === null || h.checkedAt > agg.lastCheckedAt) {
      agg.lastCheckedAt = h.checkedAt;
    }
  }

  return [...bySource.entries()].map(([sourceId, agg]) => ({
    sourceId,
    sourceName: agg.sourceName,
    totalNodes: agg.total,
    checkedNodes: agg.checked,
    aliveNodes: agg.alive,
    aiUnlockedNodes: agg.ai,
    streamingUnlockedNodes: agg.streaming,
    residentialNodes: agg.residential,
    avgLatencyMs: agg.latencyCount > 0 ? Math.round(agg.latencySum / agg.latencyCount) : null,
    lastCheckedAt: agg.lastCheckedAt,
  }));
}

/**
 * 将 SSE 批次帧中的 `result` 合并进 `queryKeys.probes.health()` 缓存，并同步重算 `scorecards`。
 */
export function applyProbeBatchToHealthCache(
  prev: NodeHealthListResponse | undefined,
  patches: readonly ProbeStreamPatch[],
): NodeHealthListResponse | undefined {
  if (!prev || patches.length === 0) return prev;

  const byKey = new Map<string, ProbeStreamPatch[]>();
  for (const patch of patches) {
    const list = byKey.get(patch.result.dedupKey);
    if (list) list.push(patch);
    else byKey.set(patch.result.dedupKey, [patch]);
  }

  let changed = false;
  const nextNodes = prev.nodes.map((node) => {
    const nodePatches = byKey.get(node.dedupKey);
    if (!nodePatches || nodePatches.length === 0) return node;
    changed = true;
    let nextHealth = node.health;
    for (const patch of nodePatches) {
      nextHealth = mergeNodeHealth(nextHealth, patch);
    }
    return {
      ...node,
      region: nextHealth?.exitRegion ?? node.region,
      health: nextHealth,
    };
  });

  if (!changed) return prev;
  return {
    ...prev,
    nodes: nextNodes,
    scorecards: computeScorecardsFromNodes(nextNodes),
  };
}

/**
 * 将 SSE 批次帧中的 `result` 实时合并进 V3 `/api/pools/inspect` 缓存，
 * 让节点池列表在测活期间逐批刷新延迟、IP 属性与解锁徽章，无需等到任务结束。
 */
export function applyProbeBatchToInspectCache(
  prev: InspectNodesResponseDto | undefined,
  patches: readonly ProbeStreamPatch[],
): InspectNodesResponseDto | undefined {
  if (!prev || patches.length === 0) return prev;

  const byKey = new Map<string, ProbeStreamPatch[]>();
  for (const patch of patches) {
    const list = byKey.get(patch.result.dedupKey);
    if (list) list.push(patch);
    else byKey.set(patch.result.dedupKey, [patch]);
  }

  let changed = false;
  const nextItems = prev.items.map((item) => {
    const key = item.dedupKey ?? item.health?.dedupKey;
    if (!key) return item;
    const nodePatches = byKey.get(key);
    if (!nodePatches || nodePatches.length === 0) return item;
    changed = true;
    let nextHealth: NodeHealthDto | null = item.health ?? null;
    for (const patch of nodePatches) {
      nextHealth = mergeNodeHealth(nextHealth, patch);
    }
    return {
      ...item,
      region: nextHealth?.exitRegion ?? item.region,
      health: nextHealth ?? undefined,
    };
  });

  if (!changed) return prev;
  return { ...prev, items: nextItems };
}
