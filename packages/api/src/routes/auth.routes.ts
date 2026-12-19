import {
  type AuthStatusDto,
  ChangePasswordRequestSchema,
  LoginRequestSchema,
  SetupAdminRequestSchema,
} from '@subdeck/shared/models';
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
import { resolveStore } from '../services/store';
import {
  authenticateUser,
  changeUserPassword,
  ensureAdminNotInitialized,
  setupAdminUser,
} from '../services/users.service';
import type { AppDeps, AppHonoEnv } from '../types';

export function createAuthRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const store = resolveStore(deps);
  const router = new Hono<AppHonoEnv>();
  const loginLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 20,
    keyPrefix: 'auth-login',
  });

  router.get('/status', async (c) => {
    if (deps.testNoAuth) {
      const sessionUser = await readSessionUser(c, deps);
      const dto: AuthStatusDto = {
        initialized: true,
        authenticated: true,
        testNoAuth: true,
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
    }

    const initialized = await store.users.hasAnyUser();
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
    await ensureAdminNotInitialized(store);

    const body = SetupAdminRequestSchema.parse(await parseJsonBody(c));
    const user = await setupAdminUser(store, body);

    await issueSessionCookie(c, deps, { id: user.id, sessionVersion: user.sessionVersion });
    return c.json({ ok: true, user: { id: user.id, username: user.username } }, 201);
  });

  router.post('/login', loginLimiter, async (c) => {
    const body = LoginRequestSchema.parse(await parseJsonBody(c));
    const user = await authenticateUser(store, body);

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
    if (deps.testNoAuth && sessionUser.id === 'test-no-auth') {
      throw new ApiError(403, '免密测试模式下不可修改密码', 'TEST_NO_AUTH_MODE');
    }

    const body = ChangePasswordRequestSchema.parse(await parseJsonBody(c));
    const result = await changeUserPassword(store, sessionUser.id, body);

    await issueSessionCookie(c, deps, {
      id: result.userId,
      sessionVersion: result.sessionVersion,
    });
    await writeAuditLog(deps.dbRuntime, {
      category: 'auth',
      action: 'password_changed',
      targetId: result.userId,
      level: 'info',
      createdAt: result.changedAt,
    });

    return c.json({ ok: true });
  });

  return router;
}
