import type { MiddlewareHandler } from 'hono';
import { ApiError } from './error';

interface Bucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix?: string;
}): MiddlewareHandler {
  const buckets = new Map<string, Bucket>();
  const prefix = options.keyPrefix ?? 'rl';

  return async (c, next) => {
    const now = Date.now();
    const ip =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';
    const key = `${prefix}:${ip}`;

    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
    } else {
      existing.count += 1;
      if (existing.count > options.maxRequests) {
        throw new ApiError(429, 'Too many requests, please try again later.', 'RATE_LIMITED');
      }
    }

    if (buckets.size > 500) {
      for (const [k, v] of buckets) {
        if (v.resetAt <= now) buckets.delete(k);
      }
    }

    await next();
  };
}
