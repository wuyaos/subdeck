import { generateUuid } from '@subdeck/shared/crypto';
import { desc, sql } from 'drizzle-orm';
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

/** Newest first, paged (admin audit log viewer). */
export function listAuditLogs(
  runtime: DbRuntime,
  page: { limit: number; offset: number },
): Promise<AuditLogRow[]> {
  return runtime.db
    .select()
    .from(auditLogs)
    .orderBy(desc(auditLogs.createdAt))
    .limit(page.limit)
    .offset(page.offset);
}

export async function countAuditLogs(runtime: DbRuntime): Promise<number> {
  const row = await runtime.db.select({ count: sql<number>`count(*)` }).from(auditLogs).get();
  return Number(row?.count ?? 0);
}
