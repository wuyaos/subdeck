import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp, runScheduledHealthProbe, runScheduledSourceSync } from '@subdeck/api';
import {
  getProbeConfig,
  getSystemSetting,
  PROBE_CONFIG_KEY,
  saveProbeConfig,
  seedBuiltinTemplates,
} from '@subdeck/db';
import { createLocalDbRuntime } from '@subdeck/db/local';
import { createManagedCoreProbeAdapter } from '@subdeck/engine-adapters';
import { generateRandomToken } from '@subdeck/shared/crypto';
import { Cron } from 'croner';
import { ProxyAgent, fetch as undiciFetch } from 'undici';
import { resolveBindConfig } from './auth-mode';
import {
  createProbeScheduler,
  createSourceSyncScheduler,
  DEFAULT_SOURCE_SYNC_CRON,
} from './scheduler';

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

const MAX_PROXY_AGENTS = 16;

function createProxyFetchFactory(): (proxyUrl: string) => typeof fetch {
  const agents = new Map<string, ProxyAgent>();
  return (proxyUrl: string) => {
    let agent = agents.get(proxyUrl);
    if (agent) {
      // Refresh LRU insertion order
      agents.delete(proxyUrl);
      agents.set(proxyUrl, agent);
    } else {
      if (agents.size >= MAX_PROXY_AGENTS) {
        const oldestKey = agents.keys().next().value;
        if (oldestKey !== undefined) {
          const evicted = agents.get(oldestKey);
          agents.delete(oldestKey);
          void evicted?.close().catch(() => {});
        }
      }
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

async function resolveStartupProbeConfig(
  dbRuntime: ReturnType<typeof createLocalDbRuntime>,
): Promise<{ config: Awaited<ReturnType<typeof getProbeConfig>>; seededFromEnv: boolean }> {
  const existingRow = await getSystemSetting(dbRuntime, PROBE_CONFIG_KEY);
  const config = await getProbeConfig(dbRuntime);
  if (existingRow) return { config, seededFromEnv: false };

  // 库中尚无记录：用 PROBE_CRON env 播种（'off'/'false' → enabled=false，否则为 cron 表达式）。
  const envExpr = process.env.PROBE_CRON?.trim();
  if (envExpr === 'off' || envExpr === 'false') {
    config.enabled = false;
  } else if (envExpr) {
    try {
      new Cron(envExpr, { paused: true });
      config.cron = envExpr;
    } catch {
      console.warn(
        `[subdeck] PROBE_CRON "${envExpr}" is not a valid croner expression; keeping default schedule.`,
      );
    }
  }
  await dbRuntime.runBatch([saveProbeConfig(dbRuntime, config)]);
  return { config, seededFromEnv: true };
}

async function main(): Promise<void> {
  const port = Number(process.env.PORT || '3000');
  const { hostname, testNoAuth } = resolveBindConfig(process.env);
  if (testNoAuth) {
    console.warn(
      `[subdeck] WARNING: TEST_NO_AUTH=true active on loopback (${hostname}:${port}) — console authentication is bypassed for local testing.`,
    );
  }
  const dbPath = process.env.DB_PATH || './data/subdeck.db';
  const appSecret = resolveAppSecret(dbPath);

  const dbRuntime = createLocalDbRuntime({ dbPath, autoMigrate: true });
  await seedBuiltinTemplates(dbRuntime);

  const probeAdapter = createManagedCoreProbeAdapter();
  const proxyFetchFactory = createProxyFetchFactory();
  const allowPrivateUpstream = process.env.ALLOW_PRIVATE_UPSTREAM === 'true';
  const probeScheduler = createProbeScheduler({
    isCoreAvailable: () => probeAdapter.getStatus().available,
    runNow: () =>
      runScheduledHealthProbe({
        dbRuntime,
        appSecret,
        createProxyFetch: proxyFetchFactory,
        probeAdapter,
        allowPrivateUpstream,
      }),
    logger: console,
  });
  const sourceSyncScheduler = createSourceSyncScheduler({
    runNow: () =>
      runScheduledSourceSync({
        dbRuntime,
        appSecret,
        createProxyFetch: proxyFetchFactory,
        allowPrivateUpstream,
      }),
    logger: console,
  });
  const { config: startupProbeConfig, seededFromEnv } = await resolveStartupProbeConfig(dbRuntime);

  const app = createApp({
    dbRuntime,
    appSecret,
    probeIngestToken: process.env.PROBE_INGEST_TOKEN?.trim() || undefined,
    runtime: typeof (globalThis as { Bun?: unknown }).Bun !== 'undefined' ? 'bun' : 'node',
    version: process.env.npm_package_version ?? '0.1.0',
    allowPrivateUpstream,
    ...(testNoAuth ? { testNoAuth: true } : {}),
    createProxyFetch: proxyFetchFactory,
    probeAdapter,
    probeScheduler,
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
      if (
        path.startsWith('/api/') ||
        path.startsWith('/sub/') ||
        path.startsWith('/ruleset/') ||
        path.startsWith('/.well-known/')
      ) {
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

  // 持久化配置驱动定时任务（env 仅用于首次播种，之后以库内配置为准、可经 PUT 热更新）。
  probeScheduler.start(startupProbeConfig);
  sourceSyncScheduler.start(process.env.SOURCE_SYNC_CRON?.trim() || DEFAULT_SOURCE_SYNC_CRON);
  if (seededFromEnv) {
    console.log(
      `[subdeck] seeded probe config from PROBE_CRON env: enabled=${startupProbeConfig.enabled} cron="${startupProbeConfig.cron}"`,
    );
  }

  const shutdown = () => {
    probeScheduler.stop();
    sourceSyncScheduler.stop();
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
