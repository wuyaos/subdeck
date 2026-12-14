import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp, runScheduledHealthProbe } from '@subdeck/api';
import { seedBuiltinTemplates } from '@subdeck/db';
import { createLocalDbRuntime } from '@subdeck/db/local';
import { createManagedCoreProbeAdapter } from '@subdeck/engine-adapters';
import { generateRandomToken } from '@subdeck/shared/crypto';
import { Cron } from 'croner';
import { ProxyAgent, fetch as undiciFetch } from 'undici';

function resolveAppSecret(dbPath: string): string {
  const envSecret = process.env.APP_SECRET?.trim();
  if (envSecret) {
    if (envSecret.length < 16) {
      console.warn('[subdeck] WARNING: APP_SECRET is shorter than 16 characters.');
    }
    return envSecret;
  }

  if (dbPath !== ':memory:') {
    const secretFile = resolve(dirname(dbPath), '.app_secret');
    if (existsSync(secretFile)) {
      const existing = readFileSync(secretFile, 'utf8').trim();
      if (existing) {
        console.warn(
          `[subdeck] APP_SECRET env not set; loaded persisted dev secret from ${secretFile}`,
        );
        return existing;
      }
    }
    try {
      mkdirSync(dirname(secretFile), { recursive: true });
      const generated = generateRandomToken(32);
      writeFileSync(secretFile, `${generated}\n`, { mode: 0o600 });
      console.warn(
        `[subdeck] APP_SECRET env not set; generated persistent secret at ${secretFile}. Set APP_SECRET explicitly in production.`,
      );
      return generated;
    } catch {
      // Fall back to ephemeral secret below
    }
  }

  console.warn(
    '[subdeck] WARNING: APP_SECRET env not set; using ephemeral secret (sessions/encrypted data will not survive restart).',
  );
  return generateRandomToken(32);
}

function resolveWebDistDir(): string | null {
  const envDir = process.env.WEB_DIST_DIR?.trim();
  if (envDir && existsSync(resolve(envDir, 'index.html'))) {
    return envDir;
  }

  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, '../../web/dist'),
    resolve(here, '../../../apps/web/dist'),
    resolve(process.cwd(), 'apps/web/dist'),
    resolve(process.cwd(), '../web/dist'),
  ];

  for (const dir of candidates) {
    if (existsSync(resolve(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

function createProxyFetchFactory(): (proxyUrl: string) => typeof fetch {
  const agents = new Map<string, ProxyAgent>();
  return (proxyUrl: string) => {
    let agent = agents.get(proxyUrl);
    if (!agent) {
      agent = new ProxyAgent(proxyUrl);
      agents.set(proxyUrl, agent);
    }
    return ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) =>
      undiciFetch(
        input as Parameters<typeof undiciFetch>[0],
        {
          ...(init ? (init as Record<string, unknown>) : {}),
          dispatcher: agent,
        } as Parameters<typeof undiciFetch>[1],
      ) as unknown as Promise<Response>) as typeof fetch;
  };
}

async function main(): Promise<void> {
  const port = Number(process.env.PORT || '3000');
  const hostname = process.env.HOST || '0.0.0.0';
  const dbPath = process.env.DB_PATH || './data/subdeck.db';
  const appSecret = resolveAppSecret(dbPath);

  const dbRuntime = createLocalDbRuntime({ dbPath, autoMigrate: true });
  await seedBuiltinTemplates(dbRuntime);

  const probeAdapter = createManagedCoreProbeAdapter();
  const app = createApp({
    dbRuntime,
    appSecret,
    probeIngestToken: process.env.PROBE_INGEST_TOKEN?.trim() || undefined,
    runtime: typeof (globalThis as { Bun?: unknown }).Bun !== 'undefined' ? 'bun' : 'node',
    version: process.env.npm_package_version ?? '0.1.0',
    createProxyFetch: createProxyFetchFactory(),
    probeAdapter,
    publicBaseUrl: process.env.PUBLIC_BASE_URL?.trim() || undefined,
    waitUntil(promise) {
      promise.catch((err) => {
        console.error('[subdeck] background task error:', err);
      });
    },
  });

  const webDistDir = resolveWebDistDir();
  if (webDistDir) {
    const indexHtml = readFileSync(resolve(webDistDir, 'index.html'), 'utf8');
    app.use('/*', serveStatic({ root: webDistDir }));
    app.get('*', (c) => {
      const path = c.req.path;
      if (path.startsWith('/api/') || path.startsWith('/sub/') || path.startsWith('/ruleset/')) {
        return c.json({ error: 'Not Found', code: 'NOT_FOUND' }, 404);
      }
      return c.html(indexHtml);
    });
  } else {
    app.get('/', (c) =>
      c.text('SubDeck API server is running. Build apps/web to serve the management UI.'),
    );
  }

  const server = serve(
    {
      fetch: app.fetch,
      port,
      hostname,
    },
    (info) => {
      console.log(
        `[subdeck] server-node listening on http://${hostname}:${info.port} (db: ${dbPath})`,
      );
    },
  );

  const probeCronExpr = process.env.PROBE_CRON?.trim() || '0 */6 * * *';
  const probeCronJob =
    probeCronExpr !== 'off' && probeCronExpr !== 'false' && probeAdapter.getStatus().available
      ? new Cron(probeCronExpr, { protect: true }, async () => {
          try {
            const summary = await runScheduledHealthProbe({
              dbRuntime,
              appSecret,
              createProxyFetch: createProxyFetchFactory(),
              probeAdapter,
            });
            if (summary.skippedBusy) {
              console.log('[subdeck] scheduled probe skipped: another probe run is in progress');
              return;
            }
            console.log(
              `[subdeck] scheduled probe finished: ${summary.alive}/${summary.total} alive` +
                (summary.skippedDirtyWrite ? ' (skipped dirty write)' : ''),
            );
          } catch (err) {
            console.error('[subdeck] scheduled probe error:', err);
          }
        })
      : null;
  const shutdown = () => {
    probeCronJob?.stop();
    server.close(() => {
      dbRuntime.close?.();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[subdeck] fatal startup error:', err);
  process.exit(1);
});
