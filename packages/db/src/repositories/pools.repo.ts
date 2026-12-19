import { and, asc, eq, notExists } from 'drizzle-orm';
import { nodePools, profiles } from '../schema';
import type { DbRuntime, DbStatement } from '../types';

export type NodePoolRow = typeof nodePools.$inferSelect;
export type NodePoolInsert = typeof nodePools.$inferInsert;
export type NodePoolUpdate = Partial<NodePoolInsert>;

export function listNodePools(runtime: DbRuntime): Promise<NodePoolRow[]> {
  return runtime.db
    .select()
    .from(nodePools)
    .orderBy(asc(nodePools.sortOrder), asc(nodePools.createdAt));
}

export function getNodePoolById(runtime: DbRuntime, id: string): Promise<NodePoolRow | undefined> {
  return runtime.db.select().from(nodePools).where(eq(nodePools.id, id)).get();
}

export function insertNodePool(runtime: DbRuntime, values: NodePoolInsert): DbStatement {
  return runtime.db.insert(nodePools).values(values);
}

export function updateNodePool(runtime: DbRuntime, id: string, set: NodePoolUpdate): DbStatement {
  return runtime.db.update(nodePools).set(set).where(eq(nodePools.id, id));
}

export function deleteNodePool(runtime: DbRuntime, id: string): DbStatement {
  return runtime.db.delete(nodePools).where(eq(nodePools.id, id));
}

export function deleteNodePoolIfUnreferenced(
  runtime: DbRuntime,
  id: string,
): Promise<Array<{ id: string }>> {
  return runtime.db
    .delete(nodePools)
    .where(
      and(
        eq(nodePools.id, id),
        notExists(
          runtime.db.select({ id: profiles.id }).from(profiles).where(eq(profiles.poolId, id)),
        ),
      ),
    )
    .returning({ id: nodePools.id });
}

export function deleteAllNodePools(runtime: DbRuntime): DbStatement {
  return runtime.db.delete(nodePools);
}
