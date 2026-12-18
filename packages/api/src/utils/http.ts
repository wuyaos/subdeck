import type { ProxyNode, RedactedProxyNode } from '@subdeck/shared/models';
import type { Context } from 'hono';
import type { AppDeps } from '../types';

export function isSecureRequest(c: Context): boolean {
  const forwardedProto = c.req.header('x-forwarded-proto');
  if (forwardedProto) {
    return forwardedProto.split(',')[0]?.trim().toLowerCase() === 'https';
  }
  try {
    return new URL(c.req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function getPublicBaseUrl(c: Context, deps: AppDeps): string {
  if (deps.publicBaseUrl) {
    return deps.publicBaseUrl.replace(/\/+$/g, '');
  }
  const rawForwardedHost = c.req.header('x-forwarded-host');
  const forwardedHost = rawForwardedHost?.split(',')[0]?.trim();
  const forwardedProto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim();
  if (
    forwardedHost &&
    /^[a-zA-Z0-9.-]+(?::\d{1,5})?$|^\[[0-9a-fA-F:]+\](?::\d{1,5})?$/.test(forwardedHost)
  ) {
    const proto =
      forwardedProto === 'https' || forwardedProto === 'http'
        ? forwardedProto
        : isSecureRequest(c)
          ? 'https'
          : 'http';
    return `${proto}://${forwardedHost}`.replace(/\/+$/g, '');
  }
  try {
    const url = new URL(c.req.url);
    return url.origin;
  } catch {
    return 'http://localhost:3000';
  }
}

export function redactProxyUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.username || u.password) {
      u.username = u.username ? '***' : '';
      u.password = u.password ? '***' : '';
    }
    return u.toString();
  } catch {
    return '***';
  }
}

export function redactProxyNode(node: ProxyNode): RedactedProxyNode {
  const { uuid, password, username, wg, ...rest } = node;
  return {
    ...rest,
    hasCredentials: Boolean(uuid || password || username || wg?.privateKey),
  };
}

export function parseJsonArray<T>(raw: string | null | undefined, fallback: T[] = []): T[] {
  if (!raw) return fallback;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export function parseJsonObject<T extends Record<string, unknown>>(
  raw: string | null | undefined,
  fallback: T,
): T {
  if (!raw) return fallback;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as T)
      : fallback;
  } catch {
    return fallback;
  }
}

export function scheduleBackground(c: Context, deps: AppDeps, promise: PromiseLike<unknown>): void {
  const safePromise = Promise.resolve(promise).catch(() => undefined);
  if (deps.waitUntil) {
    deps.waitUntil(safePromise);
    return;
  }
  try {
    const ctx = c.executionCtx;
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(safePromise);
      return;
    }
  } catch {
    // Not running on Cloudflare Workers
  }
}
