import { generateUuid } from '@subdeck/shared/crypto';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { auditLogs } from '../schema';
import type { DbRuntime, DbStatement } from '../types';

export type AuditLogRow = typeof auditLogs.$inferSelect;

export interface AuditLogInput {
  category: string;
  action: string;
  targetId?: string | null;
  level?: 'info' | 'warn' | 'error';
  detail?: Record<string, unknown>;
  createdAt?: number;
}

/** Statement form so callers can append it to the same atomic batch as the audited write. */
export function createAuditLogStatement(runtime: DbRuntime, input: AuditLogInput): DbStatement {
  return runtime.db.insert(auditLogs).values({
    id: generateUuid(),
    category: input.category,
    action: input.action,
    targetId: input.targetId ?? null,
    level: input.level ?? 'info',
    detailJson: JSON.stringify(input.detail ?? {}),
    createdAt: input.createdAt ?? Date.now(),
  });
}

export async function writeAuditLog(runtime: DbRuntime, input: AuditLogInput): Promise<void> {
  await createAuditLogStatement(runtime, input);
}

/** Newest first, paged (admin audit log viewer & MCP query). */
export function listAuditLogs(
  runtime: DbRuntime,
  page: { limit: number; offset: number; categories?: readonly string[] },
): Promise<AuditLogRow[]> {
  const base = runtime.db.select().from(auditLogs);
  const filtered =
    page.categories && page.categories.length > 0
      ? base.where(inArray(auditLogs.category, [...page.categories]))
      : base;
  return filtered.orderBy(desc(auditLogs.createdAt)).limit(page.limit).offset(page.offset);
}

export async function countAuditLogs(
  runtime: DbRuntime,
  categories?: readonly string[],
): Promise<number> {
  const base = runtime.db.select({ count: sql<number>`count(*)` }).from(auditLogs);
  const filtered =
    categories && categories.length > 0
      ? base.where(inArray(auditLogs.category, [...categories]))
      : base;
  const row = await filtered.get();
  return Number(row?.count ?? 0);
}

export function getLatestAuditLogByCategoryAndTarget(
  runtime: DbRuntime,
  category: string,
  targetId: string,
): Promise<AuditLogRow | undefined> {
  return runtime.db
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.category, category), eq(auditLogs.targetId, targetId)))
    .orderBy(desc(auditLogs.createdAt))
    .limit(1)
    .get();
}

export function deleteAllAuditLogs(runtime: DbRuntime): DbStatement {
  return runtime.db.delete(auditLogs);
}
