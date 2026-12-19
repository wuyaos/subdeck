import { seedBuiltinTemplates } from '@subdeck/db';
import { createLocalDbRuntime } from '@subdeck/db/local';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';

const VALID_YAML = `
proxies:
  - name: "HK 01"
    type: vless
    server: hk1.example.com
    port: 443
    uuid: 11111111-1111-1111-1111-111111111111
  - name: "JP 01"
    type: trojan
    server: jp1.example.com
    port: 443
    password: secret-password-1
  - name: "US 01"
    type: trojan
    server: us1.example.com
    port: 443
    password: secret-password-2
`;

const INFO_ONLY_YAML = `
proxies:
  - name: "剩余流量：0GB"
    type: vless
    server: info.example.com
    port: 443
    uuid: 11111111-1111-1111-1111-111111111111
  - name: "官网维护中：请稍后重试"
    type: vless
    server: info2.example.com
    port: 443
    uuid: 22222222-2222-2222-2222-222222222222
`;

describe('subscription sync failure snapshot preservation', () => {
  it('preserves previous valid snapshot when upstream fails with HTTP 500, HTTP 200 HTML/empty, or info-only placeholders', async () => {
    const dbRuntime = createLocalDbRuntime({ dbPath: ':memory:', autoMigrate: true });
    await seedBuiltinTemplates(dbRuntime);

    let mode: 'valid' | 'http500' | 'html200' | 'infoOnly200' = 'valid';
    const fetchFn: typeof fetch = async () => {
      if (mode === 'valid') {
        return new Response(VALID_YAML, { status: 200, headers: { 'Content-Type': 'text/yaml' } });
      }
      if (mode === 'http500') {
        return new Response('Internal Server Error', { status: 500 });
      }
      if (mode === 'html200') {
        return new Response('<html><body>Just a moment...</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      return new Response(INFO_ONLY_YAML, {
        status: 200,
        headers: { 'Content-Type': 'text/yaml' },
      });
    };

    const app = createApp({
      dbRuntime,
      appSecret: 'test-sync-fallback-secret-0123456789abcd',
      runtime: 'node',
      fetchFn,
    });

    const setupRes = await app.request('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'StrongPassword#2026' }),
    });
    expect(setupRes.status).toBe(201);
    const cookie = (setupRes.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    const headers = { Cookie: cookie, 'Content-Type': 'application/json' };

    // 1. Initial create & valid sync -> 3 nodes
    const createRes = await app.request('/api/sources', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'TestAirport',
        kind: 'subscription',
        url: 'https://sub.example.com/sub',
        enabled: true,
        syncIntervalMin: 360,
        useUpstreamProxy: false,
        sortOrder: 0,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      id: string;
      nodeCount: number;
      lastStatus: string;
    };
    expect(created.nodeCount).toBe(3);
    expect(created.lastStatus).toBe('ok');

    // 2. HTTP 500 -> fallback, keeps 3 nodes
    mode = 'http500';
    const r500 = await app.request(`/api/sources/${created.id}/sync`, { method: 'POST', headers });
    expect(r500.status).toBe(200);
    const j500 = (await r500.json()) as { status: string; nodeCount: number; changed: boolean };
    expect(j500.status).toBe('fallback');
    expect(j500.nodeCount).toBe(3);
    expect(j500.changed).toBe(false);

    // 3. HTTP 200 Cloudflare HTML challenge (0 parsed nodes) -> fallback, keeps 3 nodes
    mode = 'html200';
    const rHtml = await app.request(`/api/sources/${created.id}/sync`, { method: 'POST', headers });
    expect(rHtml.status).toBe(200);
    const jHtml = (await rHtml.json()) as {
      status: string;
      nodeCount: number;
      error: string | null;
    };
    expect(jHtml.status).toBe('fallback');
    expect(jHtml.nodeCount).toBe(3);
    expect(jHtml.error).toContain('0 valid nodes');

    // 4. HTTP 200 maintenance info-only placeholders -> fallback, keeps 3 nodes
    mode = 'infoOnly200';
    const rInfo = await app.request(`/api/sources/${created.id}/sync`, { method: 'POST', headers });
    expect(rInfo.status).toBe(200);
    const jInfo = (await rInfo.json()) as {
      status: string;
      nodeCount: number;
      error: string | null;
    };
    expect(jInfo.status).toBe('fallback');
    expect(jInfo.nodeCount).toBe(3);
    expect(jInfo.error).toContain('0 usable proxies');

    // Verify snapshot nodes are STILL the original 3 valid proxies
    const nodesRes = await app.request(`/api/sources/${created.id}/nodes`, { headers });
    expect(nodesRes.status).toBe(200);
    const nodesJson = (await nodesRes.json()) as { items: Array<{ name: string }> };
    expect(nodesJson.items.map((n) => n.name)).toEqual(['HK 01', 'JP 01', 'US 01']);
  });
});
