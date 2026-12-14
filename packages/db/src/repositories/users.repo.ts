import { eq } from 'drizzle-orm';
import { users } from '../schema';
import type { DbRuntime, DbStatement } from '../types';

export type UserRow = typeof users.$inferSelect;
export type UserInsert = typeof users.$inferInsert;
/** Column subset accepted by `updateUser`; only the supplied keys are written. */
export type UserUpdate = Partial<UserInsert>;

/** Session-verification projection (no `passwordHash` leaves the repository). */
export type SessionUserRow = Pick<UserRow, 'id' | 'username' | 'role' | 'sessionVersion'>;

/** Whether the admin account has been initialized. */
export async function hasAnyUser(runtime: DbRuntime): Promise<boolean> {
  const row = await runtime.db.select({ id: users.id }).from(users).limit(1).get();
  return Boolean(row);
}

export function getUserByUsername(
  runtime: DbRuntime,
  username: string,
): Promise<UserRow | undefined> {
  return runtime.db.select().from(users).where(eq(users.username, username)).get();
}

export function getUserById(runtime: DbRuntime, id: string): Promise<UserRow | undefined> {
  return runtime.db.select().from(users).where(eq(users.id, id)).get();
}

export function getSessionUserById(
  runtime: DbRuntime,
  id: string,
): Promise<SessionUserRow | undefined> {
  return runtime.db
    .select({
      id: users.id,
      username: users.username,
      role: users.role,
      sessionVersion: users.sessionVersion,
    })
    .from(users)
    .where(eq(users.id, id))
    .get();
}

export function insertUser(runtime: DbRuntime, values: UserInsert): DbStatement {
  return runtime.db.insert(users).values(values);
}

export function updateUser(runtime: DbRuntime, id: string, set: UserUpdate): DbStatement {
  return runtime.db.update(users).set(set).where(eq(users.id, id));
}
