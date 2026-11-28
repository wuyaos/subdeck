import { users } from '@subdeck/db';
import { signSessionToken, verifySessionToken } from '@subdeck/shared/crypto';
import { eq } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppDeps, AppHonoEnv, AuthenticatedUser } from '../types';
import { isSecureRequest } from '../utils/http';
import { ApiError } from './error';

export const SESSION_COOKIE_NAME = 'subdeck_session';
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

export async function readSessionUser(
  c: Context<AppHonoEnv>,
  deps: AppDeps,
): Promise<AuthenticatedUser | null> {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  if (!token) return null;

  const payload = await verifySessionToken(token, deps.appSecret);
  if (!payload) return null;

  const user = await deps.dbRuntime.db
    .select({
      id: users.id,
      username: users.username,
      role: users.role,
      sessionVersion: users.sessionVersion,
    })
    .from(users)
    .where(eq(users.id, payload.sub))
    .get();

  if (!user || user.sessionVersion !== payload.ver) {
    return null;
  }

  return user;
}

export async function issueSessionCookie(
  c: Context,
  deps: AppDeps,
  user: { id: string; sessionVersion: number },
): Promise<void> {
  const nowSec = Math.floor(Date.now() / 1000);
  const token = await signSessionToken(
    {
      sub: user.id,
      ver: user.sessionVersion,
      iat: nowSec,
      exp: nowSec + SESSION_TTL_SECONDS,
    },
    deps.appSecret,
  );

  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
    secure: isSecureRequest(c),
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    secure: isSecureRequest(c),
  });
}

export function createAuthMiddleware(deps: AppDeps): MiddlewareHandler<AppHonoEnv> {
  return async (c, next) => {
    const user = await readSessionUser(c, deps);
    if (!user) {
      throw new ApiError(401, 'Authentication required', 'UNAUTHORIZED');
    }
    c.set('user', user);
    await next();
  };
}
