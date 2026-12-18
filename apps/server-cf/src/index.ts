import { createApp } from '@subdeck/api';
import { seedBuiltinTemplates } from '@subdeck/db';
import { createD1DbRuntime, type D1Binding } from '@subdeck/db/d1';

export interface Env {
  DB: D1Binding;
  APP_SECRET: string;
  PROBE_INGEST_TOKEN?: string;
  PUBLIC_BASE_URL?: string;
  ASSETS?: {
    fetch(request: Request): Promise<Response>;
  };
}

let seedPromise: Promise<void> | null = null;

async function ensureSeeded(d1: D1Binding): Promise<void> {
  if (!seedPromise) {
    const dbRuntime = createD1DbRuntime(d1);
    seedPromise = seedBuiltinTemplates(dbRuntime).catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  await seedPromise;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (!env.APP_SECRET) {
      return new Response('APP_SECRET secret binding is required.', { status: 500 });
    }

    const url = new URL(request.url);
    const isBackendRoute =
      url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/sub/') ||
      url.pathname.startsWith('/ruleset/') ||
      url.pathname.startsWith('/.well-known/');

    if (!isBackendRoute && env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      if (assetRes.status !== 404) {
        return assetRes;
      }
      if (request.method === 'GET') {
        return env.ASSETS.fetch(new Request(new URL('/index.html', url.origin), request));
      }
    }

    await ensureSeeded(env.DB);
    const dbRuntime = createD1DbRuntime(env.DB);

    const app = createApp({
      dbRuntime,
      appSecret: env.APP_SECRET,
      probeIngestToken: env.PROBE_INGEST_TOKEN?.trim() || undefined,
      runtime: 'cloudflare-workers',
      version: '0.1.0',
      publicBaseUrl: env.PUBLIC_BASE_URL?.trim() || undefined,
      waitUntil(promise) {
        ctx.waitUntil(promise);
      },
    });

    return app.fetch(request, env, ctx);
  },
};
