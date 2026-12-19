import type { ProxyNode } from '@subdeck/shared';
import { describe, expect, it } from 'vitest';
import { computeNodeHealthKey, deduplicateNodes } from '../src/pipeline/dedup.js';

function makeVlessWsNode(overrides: Partial<ProxyNode> = {}): ProxyNode {
  return {
    id: 'node-1',
    name: 'VLESS WS Node',
    protocol: 'vless',
    server: 'cdn.example.com',
    port: 443,
    uuid: '11111111-1111-1111-1111-111111111111',
    tls: {
      enabled: true,
      serverName: 'host1.example.com',
    },
    transport: {
      type: 'ws',
      path: '/ws1',
      headers: { Host: 'host1.example.com' },
    },
    ...overrides,
  };
}

const defaultOptions = {
  enabled: true,
  strategy: 'server_port_type_creds' as const,
  keep: 'first' as const,
};

describe('deduplicateNodes (server_port_type_creds)', () => {
  it('keeps two VLESS WS nodes with same server, port, uuid when ws.path differs', () => {
    const n1 = makeVlessWsNode({ id: 'n1', name: 'Node 1' });
    const n2 = makeVlessWsNode({
      id: 'n2',
      name: 'Node 2',
      transport: {
        type: 'ws',
        path: '/ws2',
        headers: { Host: 'host1.example.com' },
      },
    });

    const res = deduplicateNodes([n1, n2], defaultOptions);
    expect(res.nodes).toHaveLength(2);
    expect(res.dedupedCount).toBe(0);
  });

  it('keeps two VLESS WS nodes with same server, port, uuid when tls.serverName differs', () => {
    const n1 = makeVlessWsNode({ id: 'n1', name: 'Node 1' });
    const n2 = makeVlessWsNode({
      id: 'n2',
      name: 'Node 2',
      tls: {
        enabled: true,
        serverName: 'host2.example.com',
      },
    });

    const res = deduplicateNodes([n1, n2], defaultOptions);
    expect(res.nodes).toHaveLength(2);
    expect(res.dedupedCount).toBe(0);
  });

  it('keeps two VLESS WS nodes with same server, port, uuid when ws.headers.Host differs', () => {
    const n1 = makeVlessWsNode({ id: 'n1', name: 'Node 1' });
    const n2 = makeVlessWsNode({
      id: 'n2',
      name: 'Node 2',
      transport: {
        type: 'ws',
        path: '/ws1',
        headers: { Host: 'alt.example.com' },
      },
    });

    const res = deduplicateNodes([n1, n2], defaultOptions);
    expect(res.nodes).toHaveLength(2);
    expect(res.dedupedCount).toBe(0);
  });

  it('deduplicates two truly identical VLESS WS nodes to 1', () => {
    const n1 = makeVlessWsNode({ id: 'n1', name: 'Node A' });
    const n2 = makeVlessWsNode({
      id: 'n2',
      name: 'Node B',
      server: ' CDN.EXAMPLE.COM ',
      tls: {
        enabled: true,
        serverName: ' HOST1.EXAMPLE.COM ',
      },
      transport: {
        type: 'ws',
        path: '/ws1',
        headers: { host: 'host1.example.com' },
      },
    });

    const res = deduplicateNodes([n1, n2], defaultOptions);
    expect(res.nodes).toHaveLength(1);
    expect(res.dedupedCount).toBe(1);
    expect(res.nodes[0]?.id).toBe('n1');
  });

  it('keeps nodes differing by gRPC serviceName, httpupgrade, xhttp, http, reality, obfs, ports, or plugin', () => {
    const grpc1 = makeVlessWsNode({
      id: 'g1',
      transport: { type: 'grpc', serviceName: 'svc1' },
    });
    const grpc2 = makeVlessWsNode({
      id: 'g2',
      transport: { type: 'grpc', serviceName: 'svc2' },
    });
    const http1 = makeVlessWsNode({
      id: 'h1',
      transport: { type: 'http', host: ['a.example.com'], path: '/p1' },
    });
    const http2 = makeVlessWsNode({
      id: 'h2',
      transport: { type: 'http', host: ['b.example.com'], path: '/p1' },
    });
    const hu1 = makeVlessWsNode({
      id: 'hu1',
      transport: { type: 'httpupgrade', host: 'a.example.com', path: '/up' },
    });
    const hu2 = makeVlessWsNode({
      id: 'hu2',
      transport: { type: 'httpupgrade', host: 'b.example.com', path: '/up' },
    });
    const xh1 = makeVlessWsNode({
      id: 'xh1',
      transport: { type: 'xhttp', host: 'a.example.com', path: '/x', mode: 'auto' },
    });
    const xh2 = makeVlessWsNode({
      id: 'xh2',
      transport: { type: 'xhttp', host: 'a.example.com', path: '/x', mode: 'stream-one' },
    });
    const r1 = makeVlessWsNode({
      id: 'r1',
      transport: { type: 'tcp' },
      tls: { enabled: true, reality: { publicKey: 'pk1', shortId: 'aa' } },
    });
    const r2 = makeVlessWsNode({
      id: 'r2',
      transport: { type: 'tcp' },
      tls: { enabled: true, reality: { publicKey: 'pk1', shortId: 'bb' } },
    });
    const hy1: ProxyNode = {
      id: 'hy1',
      name: 'Hy2 1',
      protocol: 'hysteria2',
      server: 'hy.example.com',
      port: 443,
      password: 'secret',
      obfs: { type: 'salamander', password: 'obfs1' },
      ports: '10000-20000',
    };
    const hy2: ProxyNode = {
      ...hy1,
      id: 'hy2',
      obfs: { type: 'salamander', password: 'obfs2' },
    };
    const hy3: ProxyNode = {
      ...hy1,
      id: 'hy3',
      ports: '20001-30000',
    };
    const ss1: ProxyNode = {
      id: 'ss1',
      name: 'SS 1',
      protocol: 'ss',
      server: 'ss.example.com',
      port: 8388,
      password: 'pass',
      plugin: 'obfs-local',
    };
    const ss2: ProxyNode = {
      ...ss1,
      id: 'ss2',
      plugin: 'v2ray-plugin',
    };

    const all = [grpc1, grpc2, http1, http2, hu1, hu2, xh1, xh2, r1, r2, hy1, hy2, hy3, ss1, ss2];
    const res = deduplicateNodes(all, defaultOptions);
    expect(res.nodes).toHaveLength(all.length);
    expect(res.dedupedCount).toBe(0);
  });
});

describe('dedup — credential & rename health fingerprint', () => {
  it('distinguishes residential proxies with same password but different usernames', () => {
    const a = {
      id: 'n1',
      name: 'US Home A',
      protocol: 'http' as const,
      server: '198.51.100.10',
      port: 8080,
      username: 'userA',
      password: 'shared-password',
    };
    const b = {
      ...a,
      id: 'n2',
      name: 'US Home B',
      username: 'userB',
    };
    const renamedA = {
      ...a,
      id: 'n3',
      name: '🇺🇸 家宽 2x [Renamed]',
    };
    expect(computeNodeHealthKey(a)).not.toBe(computeNodeHealthKey(b));
    expect(computeNodeHealthKey(a)).toBe(computeNodeHealthKey(renamedA));
  });
});
