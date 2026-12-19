import { manualNodes, sourceSnapshots, sources } from '@subdeck/db';
import { decryptAesGcm } from '@subdeck/shared/crypto';
import type { Diagnostic, ProxyNode } from '@subdeck/shared/models';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { AppDeps } from '../types';

export interface GatheredNodesResult {
  nodes: ProxyNode[];
  sourceRows: Array<typeof sources.$inferSelect>;
  snapshotHashes: string[];
  /** Per-source display metadata (`id:name:prefixTag`) so renaming or clearing prefixTag invalidates ETags. */
  sourceLabels: string[];
  manualVersions: Array<[string, number, string | null, string]>;
  diagnostics: Diagnostic[];
}

export async function gatherNodesForCompile(
  deps: AppDeps,
  options: {
    sourceIds: readonly string[];
    includeAllManualNodes: boolean;
    manualNodeIds: readonly string[];
  },
): Promise<GatheredNodesResult> {
  const nodes: ProxyNode[] = [];
  const diagnostics: Diagnostic[] = [];
  const snapshotHashes: string[] = [];
  const sourceLabels: string[] = [];
  let sourceRows: Array<typeof sources.$inferSelect> = [];

  if (options.sourceIds.length > 0) {
    const rawSources = await deps.dbRuntime.db
      .select()
      .from(sources)
      .where(and(inArray(sources.id, [...options.sourceIds]), eq(sources.enabled, 1)));

    const byId = new Map(rawSources.map((s) => [s.id, s]));
    sourceRows = options.sourceIds
      .map((id) => byId.get(id))
      .filter((s): s is typeof sources.$inferSelect => Boolean(s));

    const enabledIds = sourceRows.map((s) => s.id);
    if (enabledIds.length > 0) {
      const snaps = await deps.dbRuntime.db
        .select()
        .from(sourceSnapshots)
        .where(
          and(inArray(sourceSnapshots.sourceId, enabledIds), eq(sourceSnapshots.isCurrent, 1)),
        );

      const snapBySource = new Map(snaps.map((sn) => [sn.sourceId, sn]));

      for (const src of sourceRows) {
        const snap = snapBySource.get(src.id);
        if (!snap) continue;
        snapshotHashes.push(`${src.id}:${snap.contentHash}`);
        sourceLabels.push(`${src.id}:${src.name}:${src.prefixTag ?? ''}`);

        if (src.lastStatus === 'fallback') {
          diagnostics.push({
            code: 'SNAPSHOT_FALLBACK',
            severity: 'warn',
            stage: 'parse',
            entityType: 'source',
            entityId: src.id,
            message: `Source "${src.name}" last sync failed (${src.lastError ?? 'unknown error'}); using cached snapshot.`,
          });
        }

        const decrypted = await decryptAesGcm(snap.payloadEnc, deps.appSecret);
        const parsed = JSON.parse(decrypted) as ProxyNode[];
        for (const node of parsed) {
          nodes.push({
            ...node,
            meta: {
              sourceId: src.id,
              sourceName: src.name,
              prefixTag: src.prefixTag?.trim() || undefined,
              isManual: false,
              detectedRegion: node.meta?.detectedRegion,
              detectedMultiplier: node.meta?.detectedMultiplier,
            },
          });
        }
      }
    }
  }

  let manualRows: Array<typeof manualNodes.$inferSelect> = [];
  if (options.includeAllManualNodes) {
    manualRows = await deps.dbRuntime.db
      .select()
      .from(manualNodes)
      .where(eq(manualNodes.enabled, 1))
      .orderBy(asc(manualNodes.sortOrder), asc(manualNodes.createdAt), asc(manualNodes.id));
  } else if (options.manualNodeIds.length > 0) {
    const rawManual = await deps.dbRuntime.db
      .select()
      .from(manualNodes)
      .where(and(inArray(manualNodes.id, [...options.manualNodeIds]), eq(manualNodes.enabled, 1)));
    const byId = new Map(rawManual.map((m) => [m.id, m]));
    manualRows = options.manualNodeIds
      .map((id) => byId.get(id))
      .filter((m): m is typeof manualNodes.$inferSelect => Boolean(m));
  }

  for (const row of manualRows) {
    const decrypted = await decryptAesGcm(row.nodeConfigEnc, deps.appSecret);
    const parsed = JSON.parse(decrypted) as ProxyNode;
    nodes.push({
      ...parsed,
      id: row.id,
      meta: {
        sourceId: row.sourceId ?? 'manual',
        sourceName: 'Manual',
        prefixTag: parsed.meta?.prefixTag,
        isManual: true,
        detectedRegion: parsed.meta?.detectedRegion,
        detectedMultiplier: parsed.meta?.detectedMultiplier,
      },
    });
  }

  return {
    nodes,
    sourceRows,
    snapshotHashes,
    sourceLabels,
    manualVersions: manualRows.map((row) => [
      row.id,
      row.updatedAt,
      row.sourceId ?? null,
      row.nodeConfigEnc.slice(0, 24),
    ]),
    diagnostics,
  };
}

export function aggregateSubscriptionUserinfo(
  sourceRows: ReadonlyArray<typeof sources.$inferSelect>,
): string | null {
  let hasAny = false;
  let upload = 0;
  let download = 0;
  let total = 0;
  let minExpire: number | null = null;

  for (const row of sourceRows) {
    if (
      row.userinfoUpload === null &&
      row.userinfoDownload === null &&
      row.userinfoTotal === null &&
      row.userinfoExpire === null
    ) {
      continue;
    }
    hasAny = true;
    upload += row.userinfoUpload ?? 0;
    download += row.userinfoDownload ?? 0;
    total += row.userinfoTotal ?? 0;
    if (row.userinfoExpire !== null && row.userinfoExpire > 0) {
      minExpire = minExpire === null ? row.userinfoExpire : Math.min(minExpire, row.userinfoExpire);
    }
  }

  if (!hasAny) return null;

  const parts = [`upload=${upload}`, `download=${download}`, `total=${total}`];
  if (minExpire !== null) {
    parts.push(`expire=${minExpire}`);
  }
  return parts.join('; ');
}

export function computeUpdateIntervalHours(
  sourceRows: ReadonlyArray<typeof sources.$inferSelect>,
): number {
  let minHours: number | null = null;
  for (const row of sourceRows) {
    if (row.kind !== 'subscription' || row.syncIntervalMin <= 0) continue;
    const hours = Math.max(1, Math.round(row.syncIntervalMin / 60));
    minHours = minHours === null ? hours : Math.min(minHours, hours);
  }
  return minHours ?? 12;
}
