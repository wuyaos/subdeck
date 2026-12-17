import {
  BackupExportRequestSchema,
  BackupInspectRequestSchema,
  BackupRestoreRequestSchema,
} from '@subdeck/shared/models';
import { Hono } from 'hono';
import { parseJsonBody } from '../middleware/error';
import {
  exportGlobalConfigV3,
  importGlobalConfigV3,
} from '../services/backup/config-v3.service';
import { exportFullBackup } from '../services/backup/export.service';
import { inspectBackupEnvelope, restoreFullBackup } from '../services/backup/restore.service';
import type { AppDeps, AppHonoEnv } from '../types';

export function createBackupRoutes(deps: AppDeps): Hono<AppHonoEnv> {
  const router = new Hono<AppHonoEnv>();

  router.post('/export', async (c) => {
    const body = BackupExportRequestSchema.parse(await parseJsonBody(c));
    const envelope = await exportFullBackup(deps, body);
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `subdeck-backup-${stamp}.subdeck-backup.json`;

    return new Response(JSON.stringify(envelope, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      },
    });
  });

  router.post('/inspect', async (c) => {
    const body = BackupInspectRequestSchema.parse(await parseJsonBody(c));
    const info = await inspectBackupEnvelope(body.backup, body.passphrase);
    return c.json(info);
  });

  router.post('/restore', async (c) => {
    const body = BackupRestoreRequestSchema.parse(await parseJsonBody(c));
    const counts = await restoreFullBackup(deps, body.backup, body.passphrase);
    return c.json({ ok: true, counts });
  });


  router.post('/config-v3/export', async (c) => {
    let maskSecrets = true;
    try {
      const raw = (await c.req.json()) as { maskSecrets?: unknown };
      if (typeof raw?.maskSecrets === 'boolean') maskSecrets = raw.maskSecrets;
    } catch {
      // Optional body defaults to maskSecrets = true
    }
    const payload = await exportGlobalConfigV3(deps, { maskSecrets });
    return c.json(payload);
  });

  router.post('/config-v3/import', async (c) => {
    const body = (await parseJsonBody(c)) as {
      config?: unknown;
      mode?: 'merge' | 'replace';
    };
    const mode = body.mode === 'replace' ? 'replace' : 'merge';
    const result = await importGlobalConfigV3(deps, { config: body.config, mode });
    return c.json(result);
  });

  return router;
}
