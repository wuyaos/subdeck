import { users } from '@subdeck/db';
import { generateUuid, hashPassword, verifyPassword } from '@subdeck/shared/crypto';
import {
  ChangePasswordRequestSchema,
  LoginRequestSchema,
  SetupAdminRequestSchema,
  type AuthStatusDto,
} from '@subdeck/shared/models';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  clearSessionCookie,
  createAuthMiddleware,
  issueSessionCookie,
  readSessionUser,
} from '../middleware/auth';
import { ApiError, parseJsonBody } from '../middleware/error';
import { createRateLimiter } from '../middleware/rate-limit';
import { writeAuditLog } from '../services/audit';
import type { AppDeps, AppHonoEnv } from '../types';

export function createAuthRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();
  const loginLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 20,
    keyPrefix: 'auth-login',
  });

  router.get('/status', async (c) => {
    const anyUser = await deps.dbRuntime.db.select({ id: users.id }).from(users).limit(1).get();
    const initialized = Boolean(anyUser);
    const sessionUser = initialized ? await readSessionUser(c, deps) : null;

    const dto: AuthStatusDto = {
      initialized,
      authenticated: Boolean(sessionUser),
      ...(sessionUser
        ? {
            user: {
              id: sessionUser.id,
              username: sessionUser.username,
            },
          }
        : {}),
    };
    return c.json(dto);
  });

  router.post('/setup', async (c) => {
    const existing = await deps.dbRuntime.db.select({ id: users.id }).from(users).limit(1).get();
    if (existing) {
      throw new ApiError(403, 'Admin account has already been initialized.', 'ALREADY_INITIALIZED');
    }

    const body = SetupAdminRequestSchema.parse(await parseJsonBody(c));
    const now = Date.now();
    const userId = generateUuid();
    const passwordHash = await hashPassword(body.password);

    await deps.dbRuntime.db.insert(users).values({
      id: userId,
      username: body.username,
      passwordHash,
      role: 'admin',
      sessionVersion: 1,
      createdAt: now,
      updatedAt: now,
    });

    await writeAuditLog(deps.dbRuntime, {
      category: 'auth',
      action: 'setup',
      targetId: userId,
      level: 'info',
      detail: { username: body.username },
      createdAt: now,
    });

    await issueSessionCookie(c, deps, { id: userId, sessionVersion: 1 });
    return c.json({ ok: true, user: { id: userId, username: body.username } }, 201);
  });

  router.post('/login', loginLimiter, async (c) => {
    const body = LoginRequestSchema.parse(await parseJsonBody(c));
    const user = await deps.dbRuntime.db
      .select()
      .from(users)
      .where(eq(users.username, body.username))
      .get();

    if (!user) {
      throw new ApiError(401, 'Invalid username or password.', 'INVALID_CREDENTIALS');
    }

    const valid = await verifyPassword(body.password, user.passwordHash);
    if (!valid) {
      await writeAuditLog(deps.dbRuntime, {
        category: 'auth',
        action: 'login_failed',
        targetId: user.id,
        level: 'warn',
        detail: { username: body.username },
      });
      throw new ApiError(401, 'Invalid username or password.', 'INVALID_CREDENTIALS');
    }

    await issueSessionCookie(c, deps, { id: user.id, sessionVersion: user.sessionVersion });
    await writeAuditLog(deps.dbRuntime, {
      category: 'auth',
      action: 'login',
      targetId: user.id,
      level: 'info',
      detail: { username: user.username },
    });

    return c.json({ ok: true, user: { id: user.id, username: user.username } });
  });

  router.post('/logout', (c) => {
    clearSessionCookie(c);
    return c.json({ ok: true });
  });

  router.put('/password', createAuthMiddleware(deps), async (c) => {
    const sessionUser = c.get('user');
    if (!sessionUser) {
      throw new ApiError(401, 'Authentication required', 'UNAUTHORIZED');
    }

    const body = ChangePasswordRequestSchema.parse(await parseJsonBody(c));
    const user = await deps.dbRuntime.db
      .select()
      .from(users)
      .where(eq(users.id, sessionUser.id))
      .get();

    if (!user) {
      throw new ApiError(404, 'User not found', 'NOT_FOUND');
    }

    const valid = await verifyPassword(body.currentPassword, user.passwordHash);
    if (!valid) {
      throw new ApiError(400, 'Current password is incorrect.', 'INVALID_PASSWORD');
    }

    const now = Date.now();
    const nextHash = await hashPassword(body.newPassword);
    const nextVersion = user.sessionVersion + 1;

    await deps.dbRuntime.db
      .update(users)
      .set({
        passwordHash: nextHash,
        sessionVersion: nextVersion,
        updatedAt: now,
      })
      .where(eq(users.id, user.id));

    await issueSessionCookie(c, deps, { id: user.id, sessionVersion: nextVersion });
    await writeAuditLog(deps.dbRuntime, {
      category: 'auth',
      action: 'password_changed',
      targetId: user.id,
      level: 'info',
      createdAt: now,
    });

    return c.json({ ok: true });
  });

  return router;
}
