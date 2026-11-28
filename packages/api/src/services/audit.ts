import { auditLogs, type AppBatchItem, type DbRuntime } from '@subdeck/db';
import { generateUuid } from '@subdeck/shared/crypto';

export interface AuditLogInput {
  category: string;
  action: string;
  targetId?: string | null;
  level?: 'info' | 'warn' | 'error';
  detail?: Record<string, unknown>;
  createdAt?: number;
}

export function createAuditLogStatement(runtime: DbRuntime, input: AuditLogInput): AppBatchItem {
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
  await runtime.db.insert(auditLogs).values({
    id: generateUuid(),
    category: input.category,
    action: input.action,
    targetId: input.targetId ?? null,
    level: input.level ?? 'info',
    detailJson: JSON.stringify(input.detail ?? {}),
    createdAt: input.createdAt ?? Date.now(),
  });
}
