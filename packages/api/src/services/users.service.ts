import type { SubDeckStore } from '@subdeck/db';
import { generateUuid, hashPassword, verifyPassword } from '@subdeck/shared/crypto';
import { ApiError } from '../middleware/error';
import { writeAuditLog } from './audit';

export interface AuthUserRef {
  id: string;
  username: string;
  sessionVersion: number;
}

/** 403 unless no admin account exists yet (first-run gate). */
export async function ensureAdminNotInitialized(store: SubDeckStore): Promise<void> {
  if (await store.users.hasAnyUser()) {
    throw new ApiError(403, 'Admin account has already been initialized.', 'ALREADY_INITIALIZED');
  }
}

export async function setupAdminUser(
  store: SubDeckStore,
  input: { username: string; password: string },
): Promise<AuthUserRef> {
  const now = Date.now();
  const userId = generateUuid();
  const passwordHash = await hashPassword(input.password);

  await store.users.insertUser({
    id: userId,
    username: input.username,
    passwordHash,
    role: 'admin',
    sessionVersion: 1,
    createdAt: now,
    updatedAt: now,
  });

  await writeAuditLog(store.runtime, {
    category: 'auth',
    action: 'setup',
    targetId: userId,
    level: 'info',
    detail: { username: input.username },
    createdAt: now,
  });

  return { id: userId, username: input.username, sessionVersion: 1 };
}

/** Credential check for POST /api/auth/login; audits failures, never the success path. */
export async function authenticateUser(
  store: SubDeckStore,
  input: { username: string; password: string },
): Promise<AuthUserRef> {
  const user = await store.users.getUserByUsername(input.username);

  if (!user) {
    throw new ApiError(401, 'Invalid username or password.', 'INVALID_CREDENTIALS');
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    await writeAuditLog(store.runtime, {
      category: 'auth',
      action: 'login_failed',
      targetId: user.id,
      level: 'warn',
      detail: { username: input.username },
    });
    throw new ApiError(401, 'Invalid username or password.', 'INVALID_CREDENTIALS');
  }

  return { id: user.id, username: user.username, sessionVersion: user.sessionVersion };
}

/**
 * Rotates the password and bumps `sessionVersion`. Returns `changedAt` so the caller can
 * stamp the audit row with the exact timestamp written to `updatedAt`.
 */
export async function changeUserPassword(
  store: SubDeckStore,
  userId: string,
  input: { currentPassword: string; newPassword: string },
): Promise<{ userId: string; sessionVersion: number; changedAt: number }> {
  const user = await store.users.getUserById(userId);
  if (!user) {
    throw new ApiError(404, 'User not found', 'NOT_FOUND');
  }

  const valid = await verifyPassword(input.currentPassword, user.passwordHash);
  if (!valid) {
    throw new ApiError(400, 'Current password is incorrect.', 'INVALID_PASSWORD');
  }

  const now = Date.now();
  const nextHash = await hashPassword(input.newPassword);
  const nextVersion = user.sessionVersion + 1;

  await store.users.updateUser(user.id, {
    passwordHash: nextHash,
    sessionVersion: nextVersion,
    updatedAt: now,
  });

  return { userId: user.id, sessionVersion: nextVersion, changedAt: now };
}
