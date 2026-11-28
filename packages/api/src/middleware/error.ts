import type { Context } from 'hono';
import { ZodError } from 'zod';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, message: string, code = 'API_ERROR', details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function handleError(err: unknown, c: Context): Response {
  if (err instanceof ApiError) {
    return c.json(
      {
        error: err.message,
        code: err.code,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
      err.status as 400 | 401 | 403 | 404 | 409 | 429 | 500 | 502,
    );
  }

  if (err instanceof ZodError) {
    return c.json(
      {
        error: 'Validation error',
        code: 'VALIDATION_ERROR',
        details: err.issues,
      },
      400,
    );
  }

  const message = err instanceof Error ? err.message : 'Internal server error';
  return c.json(
    {
      error: message,
      code: 'INTERNAL_ERROR',
    },
    500,
  );
}

export async function parseJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new ApiError(400, 'Invalid JSON request body', 'INVALID_JSON');
  }
}
