import { generateUuid } from '@subdeck/shared/crypto';
import { desc, eq, inArray } from 'drizzle-orm';
import { mcpSnapshots } from '../schema';
import type { DbRuntime, DbStatement } from '../types';

export type McpSnapshotRow = typeof mcpSnapshots.$inferSelect;
export type McpSnapshotInsert = typeof mcpSnapshots.$inferInsert;

/** Maximum number of configuration snapshots retained in `mcp_snapshots`. */
export const MCP_SNAPSHOT_MAX_KEEP = 20;

export function listMcpSnapshots(
  runtime: DbRuntime,
  limit = MCP_SNAPSHOT_MAX_KEEP,
): Promise<McpSnapshotRow[]> {
  return runtime.db
    .select()
    .from(mcpSnapshots)
    .orderBy(desc(mcpSnapshots.createdAt), desc(mcpSnapshots.id))
    .limit(limit);
}

export function getMcpSnapshotById(
  runtime: DbRuntime,
  id: string,
): Promise<McpSnapshotRow | undefined> {
  return runtime.db.select().from(mcpSnapshots).where(eq(mcpSnapshots.id, id)).get();
}

export function insertMcpSnapshot(runtime: DbRuntime, values: McpSnapshotInsert): DbStatement {
  return runtime.db.insert(mcpSnapshots).values(values);
}

/** Delete snapshots beyond the newest `keep` entries. */
export async function pruneOldMcpSnapshots(
  runtime: DbRuntime,
  keep = MCP_SNAPSHOT_MAX_KEEP,
): Promise<number> {
  const rows = await runtime.db
    .select({ id: mcpSnapshots.id })
    .from(mcpSnapshots)
    .orderBy(desc(mcpSnapshots.createdAt), desc(mcpSnapshots.id));
  if (rows.length <= keep) return 0;
  const staleIds = rows.slice(keep).map((row) => row.id);
  await runtime.db.delete(mcpSnapshots).where(inArray(mcpSnapshots.id, staleIds));
  return staleIds.length;
}

/**
 * Insert a new configuration snapshot and immediately prune history to at most `keep` entries.
 */
export async function createMcpSnapshotAndPrune(
  runtime: DbRuntime,
  input: {
    id?: string;
    toolName: string;
    summary: string;
    payloadJson: string;
    createdAt?: number;
    keep?: number;
  },
): Promise<McpSnapshotRow> {
  const row: McpSnapshotInsert = {
    id: input.id ?? generateUuid(),
    toolName: input.toolName,
    summary: input.summary,
    payloadJson: input.payloadJson,
    createdAt: input.createdAt ?? Date.now(),
  };
  await insertMcpSnapshot(runtime, row);
  await pruneOldMcpSnapshots(runtime, input.keep ?? MCP_SNAPSHOT_MAX_KEEP);
  return row;
}

export function deleteMcpSnapshotById(runtime: DbRuntime, id: string): DbStatement {
  return runtime.db.delete(mcpSnapshots).where(eq(mcpSnapshots.id, id));
}

export function deleteAllMcpSnapshots(runtime: DbRuntime): DbStatement {
  return runtime.db.delete(mcpSnapshots);
}
