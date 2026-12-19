import { seedBuiltinTemplates } from '@subdeck/db';
import { createLocalDbRuntime } from '@subdeck/db/local';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';

describe('testNoAuth local test mode', () => {
  it('stays strictly authenticated by default when testNoAuth is omitted', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:', autoMigrate: true });
    try {
      await seedBuiltinTemplates(dbRuntime);
      const app = createApp({
        dbRuntime,
        appSecret: 'test-default-auth-secret-1234',
        runtime: 'node',
      });

      const statusRes = await app.request('/api/auth/status');
      expect(statusRes.status).toBe(200);
      expect(await statusRes.json()).toEqual({
        initialized: false,
        authenticated: false,
      });

      const sourcesRes = await app.request('/api/sources');
      expect(sourcesRes.status).toBe(401);
    } finally {
      dbRuntime.close?.();
    }
  });

  it('bypasses console login on fresh DB when testNoAuth=true and blocks password change', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:', autoMigrate: true });
    try {
      await seedBuiltinTemplates(dbRuntime);
      const app = createApp({
        dbRuntime,
        appSecret: 'test-no-auth-secret-123456',
        runtime: 'node',
        testNoAuth: true,
      });

      const statusRes = await app.request('/api/auth/status');
      expect(statusRes.status).toBe(200);
      expect(await statusRes.json()).toEqual({
        initialized: true,
        authenticated: true,
        testNoAuth: true,
        user: {
          id: 'test-no-auth',
          username: 'test-admin',
        },
      });

      const sourcesRes = await app.request('/api/sources');
      expect(sourcesRes.status).toBe(200);

      const pwRes = await app.request('/api/auth/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: 'old-password-123',
          newPassword: 'new-password-12345',
        }),
      });
      expect(pwRes.status).toBe(403);
      const pwJson = (await pwRes.json()) as { code?: string };
      expect(pwJson.code).toBe('TEST_NO_AUTH_MODE');
    } finally {
      dbRuntime.close?.();
    }
  });
});
