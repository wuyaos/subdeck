import {
  BackupExportRequestSchema,
  BackupInspectRequestSchema,
  BackupRestoreRequestSchema,
} from '@subdeck/shared/models';
import { Hono } from 'hono';
import { parseJsonBody } from '../middleware/error';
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

  return router;
}
