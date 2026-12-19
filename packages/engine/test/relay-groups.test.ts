import type { TemplateIRv1 } from '@subdeck/shared';
import { createDefaultTemplateIR, type ProxyNode } from '@subdeck/shared';
import { describe, expect, it } from 'vitest';
import yaml from 'yaml';
import { compileTemplate, getRelayExitGroupId, validateTemplateIR } from '../src';
import { expandRelayGroups } from '../src/graph/relay';

const sampleNodes: ProxyNode[] = [
  {
    id: 'hk-1',
    name: '香港 BGP-01',
    protocol: 'vless',
    server: 'hk1.example.com',
    port: 443,
    uuid: '11111111-1111-1111-1111-111111111111',
    tls: { enabled: true, serverName: 'hk1.example.com' },
  },
  {
    id: 'sg-1',
    name: '新加坡 BGP-01',
    protocol: 'vless',
    server: 'sg1.example.com',
    port: 443,
    uuid: '22222222-2222-2222-2222-222222222222',
    tls: { enabled: true, serverName: 'sg1.example.com' },
  },
  {
    id: 'us-home-1',
    name: '美国家宽住宅-01',
    protocol: 'socks5',
    server: 'home1.us.example.com',
    port: 1080,
    username: 'u1',
    password: 'p1',
  },
];

describe('First-class Relay Groups & ClientViewSnapshot', () => {
  it('compiles relayGroups into Mihomo dialer-proxy & Sing-box detour and isolates landing nodes', () => {
    const relayId = 'relay-us-home';
    const exitId = getRelayExitGroupId(relayId);

    const ir = createDefaultTemplateIR({
      groups: [
        {
          id: 'main',
          name: '🚀 节点选择',
          type: 'select',
          hidden: false,
          members: [
            { kind: 'group', groupId: 'hk-auto' },
            { kind: 'group', groupId: exitId },
            {
              kind: 'dynamic',
              matcher: {
                includeAll: true,
                regions: [],
                excludeRegions: [],
                keywords: [],
                excludeKeywords: [],
                sourceIds: [],
                protocols: [],
              },
            },
          ],
          dialer: null,
          foldWhenWeak: false,
          isFoldableRegionGroup: false,
          isFallbackOtherGroup: false,
        },
        {
          id: 'hk-auto',
          name: '🇭🇰 香港自动',
          type: 'url-test',
          hidden: false,
          members: [
            {
              kind: 'dynamic',
              matcher: {
                includeAll: false,
                regions: ['HK'],
                excludeRegions: [],
                keywords: [],
                excludeKeywords: [],
                sourceIds: [],
                protocols: [],
              },
            },
          ],
          dialer: null,
          foldWhenWeak: false,
          isFoldableRegionGroup: true,
          isFallbackOtherGroup: false,
        },
      ],
      relayGroups: [
        {
          id: relayId,
          name: '🔗 美国家宽中转',
          type: 'select',
          enabled: true,
          relayMembers: [{ kind: 'group', groupId: 'hk-auto' }],
          landingMembers: [
            {
              kind: 'dynamic',
              matcher: {
                includeAll: false,
                regions: [],
                excludeRegions: [],
                keywords: ['住宅'],
                excludeKeywords: [],
                sourceIds: [],
                protocols: [],
              },
            },
          ],
          isolateLandingNodes: true,
        },
      ],
      customRules: [
        {
          id: 'r-ip',
          enabled: true,
          position: 'top',
          type: 'DOMAIN',
          value: 'ip.sb',
          target: { kind: 'group', groupId: exitId },
        },
      ],
      finalTarget: { kind: 'group', groupId: 'main' },
    });

    const validation = validateTemplateIR(ir);
    expect(validation.valid).toBe(true);

    // Mihomo compilation
    const mihomoRes = compileTemplate({
      ir,
      nodes: sampleNodes,
      target: 'mihomo',
      mode: 'preview',
    });
    const doc = yaml.parse(mihomoRes.content) as {
      proxies: Array<Record<string, unknown>>;
      'proxy-groups': Array<{ name: string; proxies: string[] }>;
      rules: string[];
    };

    // Unchained landing node is omitted when isolated; chained clone carries dialer-proxy
    const rawUnchained = doc.proxies.find((p) => p.name === '🇺🇸 美国家宽住宅-01');
    expect(rawUnchained).toBeUndefined();

    const chainedProxy = doc.proxies.find(
      (p) =>
        String(p.name).includes('美国家宽住宅-01') && String(p.name).includes('🔗 美国家宽中转'),
    );
    expect(chainedProxy).toBeDefined();
    expect(chainedProxy?.['dialer-proxy']).toBe('🔗 美国家宽中转');

    // Main select group should NOT leak raw unchained landing node
    const mainGroup = doc['proxy-groups'].find((g) => g.name === '🚀 节点选择');
    expect(mainGroup?.proxies).toContain('🔗 美国家宽中转 落地');
    expect(mainGroup?.proxies.some((p) => p === '🇺🇸 美国家宽住宅-01')).toBe(false);

    // Custom rule points to exit group
    expect(doc.rules.some((r) => r === 'DOMAIN,ip.sb,🔗 美国家宽中转 落地')).toBe(true);

    // ClientView snapshot accuracy
    expect(
      mihomoRes.clientView.groups.some(
        (g) => g.editorKind === 'relay-exit' && g.relayChain?.entryName === '🔗 美国家宽中转',
      ),
    ).toBe(true);
    const exitCard = mihomoRes.clientView.groups.find((g) => g.id === exitId);
    expect(exitCard?.boundRules.map((r) => r.label)).toContain('DOMAIN,ip.sb');
    expect(exitCard?.members[0]?.dialerTarget).toBe('🔗 美国家宽中转');

    // Sing-box 1.12+ compilation
    const sbRes = compileTemplate({
      ir,
      nodes: sampleNodes,
      target: 'singbox',
      mode: 'preview',
    });
    const sbDoc = JSON.parse(sbRes.content) as {
      outbounds: Array<Record<string, unknown>>;
      route: { rules: Array<Record<string, unknown>> };
    };
    const sbChained = sbDoc.outbounds.find(
      (o) => String(o.tag).includes('美国家宽住宅-01') && String(o.tag).includes('🔗 美国家宽中转'),
    );
    expect(sbChained?.detour).toBe('🔗 美国家宽中转');
    expect(
      sbDoc.route.rules.some(
        (r) =>
          Array.isArray(r.domain) &&
          r.domain[0] === 'ip.sb' &&
          r.outbound === '🔗 美国家宽中转 落地',
      ),
    ).toBe(true);
  });

  it('prunes empty relay groups cleanly and reports them in clientView.prunedGroups', () => {
    const ir = createDefaultTemplateIR({
      groups: [
        {
          id: 'main',
          name: '🚀 节点选择',
          type: 'select',
          hidden: false,
          members: [{ kind: 'builtin', target: 'DIRECT' }],
          dialer: null,
          foldWhenWeak: false,
          isFoldableRegionGroup: false,
          isFallbackOtherGroup: false,
        },
      ],
      relayGroups: [
        {
          id: 'relay-empty',
          name: '🔗 空落地中转',
          type: 'select',
          enabled: true,
          relayMembers: [{ kind: 'builtin', target: 'DIRECT' }],
          landingMembers: [
            {
              kind: 'dynamic',
              matcher: {
                includeAll: false,
                regions: [],
                excludeRegions: [],
                keywords: ['不存在的节点'],
                excludeKeywords: [],
                sourceIds: [],
                protocols: [],
              },
            },
          ],
          isolateLandingNodes: true,
        },
      ],
      finalTarget: { kind: 'group', groupId: 'main' },
    });

    const res = compileTemplate({
      ir,
      nodes: sampleNodes,
      target: 'mihomo',
      mode: 'preview',
    });

    expect(res.clientView.groups.some((g) => g.editorId === 'relay-empty')).toBe(false);
    expect(res.clientView.prunedGroups.some((p) => p.editorId === 'relay-empty')).toBe(true);
  });
});

describe('autoChainMatch — same-region relay/landing synthesis', () => {
  it('pairs landing nodes with same-region relays, falls back to global, and respects manual precedence', () => {
    const nodes: ProxyNode[] = [
      {
        id: 'relay-hk',
        name: 'HK IEPL',
        protocol: 'trojan',
        server: 'hk-relay.example.com',
        port: 443,
        password: 'pw',
        meta: {
          sourceId: 's-relay',
          sourceName: 'Relay',
          isManual: false,
          detectedRegion: 'HK',
          chainRole: 'relay',
        },
      },
      {
        id: 'relay-us',
        name: 'US Transit',
        protocol: 'trojan',
        server: 'us-relay.example.com',
        port: 443,
        password: 'pw',
        meta: {
          sourceId: 's-relay',
          sourceName: 'Relay',
          isManual: false,
          detectedRegion: 'US',
          chainRole: 'relay',
        },
      },
      {
        id: 'land-hk',
        name: 'HK Residential',
        protocol: 'socks5',
        server: '203.0.113.10',
        port: 1080,
        meta: {
          sourceId: 's-land',
          sourceName: 'Landing',
          isManual: true,
          detectedRegion: 'HK',
          chainRole: 'landing',
        },
      },
      {
        id: 'land-jp',
        name: 'JP Residential',
        protocol: 'socks5',
        server: '203.0.113.20',
        port: 1080,
        meta: {
          sourceId: 's-land',
          sourceName: 'Landing',
          isManual: true,
          detectedRegion: 'JP',
          chainRole: 'landing',
        },
      },
    ];

    const expanded = expandRelayGroups(
      {
        version: 1,
        name: 'test',
        groups: [],
        rules: [],
        relayGroups: [],
      } as unknown as TemplateIRv1,
      nodes,
      undefined,
      { autoChainMatch: true },
    );

    const hkEntry = expanded.effectiveGroups.find((g) => g.id === 'auto-relay-hk');
    const hkExit = expanded.effectiveGroups.find((g) => g.id === 'auto-relay-hk:exit');
    const globalEntry = expanded.effectiveGroups.find((g) => g.id === 'auto-relay-global');
    const globalExit = expanded.effectiveGroups.find((g) => g.id === 'auto-relay-global:exit');

    expect(hkEntry?.members).toEqual([{ kind: 'node', nodeId: 'relay-hk' }]);
    expect(hkExit?.members).toEqual([{ kind: 'node', nodeId: 'land-hk' }]);
    expect(hkExit?.dialer).toEqual({ kind: 'group', groupId: 'auto-relay-hk' });

    // JP has no JP relay -> falls back to global relays
    expect(globalEntry?.members).toEqual([
      { kind: 'node', nodeId: 'relay-hk' },
      { kind: 'node', nodeId: 'relay-us' },
    ]);
    expect(globalExit?.members).toEqual([{ kind: 'node', nodeId: 'land-jp' }]);
    expect(expanded.isolatedLandingNodeIds.has('land-hk')).toBe(true);
    expect(expanded.isolatedLandingNodeIds.has('land-jp')).toBe(true);
  });
});

describe('autoChainMatch — UDP protocol compatibility & ID collision avoidance', () => {
  it('separates UDP landings from incompatible HTTP relays and avoids existing group IDs', () => {
    const nodes: ProxyNode[] = [
      {
        id: 'relay-http',
        name: 'HK HTTP Relay',
        protocol: 'http',
        server: 'http-relay.example.com',
        port: 8080,
        meta: {
          sourceId: 's1',
          sourceName: 'R',
          isManual: false,
          detectedRegion: 'HK',
          chainRole: 'relay',
        },
      },
      {
        id: 'relay-trojan',
        name: 'HK Trojan Relay',
        protocol: 'trojan',
        server: 'trojan-relay.example.com',
        port: 443,
        password: 'pw',
        meta: {
          sourceId: 's1',
          sourceName: 'R',
          isManual: false,
          detectedRegion: 'HK',
          chainRole: 'relay',
        },
      },
      {
        id: 'land-tcp',
        name: 'HK VMess',
        protocol: 'vmess',
        server: 'land-tcp.example.com',
        port: 443,
        uuid: '11111111-1111-1111-1111-111111111111',
        meta: {
          sourceId: 's2',
          sourceName: 'L',
          isManual: true,
          detectedRegion: 'HK',
          chainRole: 'landing',
        },
      },
      {
        id: 'land-udp',
        name: 'HK Hy2',
        protocol: 'hysteria2',
        server: 'land-udp.example.com',
        port: 443,
        password: 'pw',
        meta: {
          sourceId: 's2',
          sourceName: 'L',
          isManual: true,
          detectedRegion: 'HK',
          chainRole: 'landing',
        },
      },
    ];

    const expanded = expandRelayGroups(
      {
        version: 1,
        name: 'test',
        groups: [{ id: 'auto-relay-hk', name: 'Existing', type: 'select', members: [] }],
        rules: [],
        relayGroups: [],
      } as unknown as TemplateIRv1,
      nodes,
      undefined,
      { autoChainMatch: true },
    );

    // TCP bucket avoids colliding with existing 'auto-relay-hk' -> gets 'auto-relay-hk-2'
    const tcpEntry = expanded.effectiveGroups.find((g) => g.id === 'auto-relay-hk-2');
    expect(tcpEntry?.members).toEqual([
      { kind: 'node', nodeId: 'relay-http' },
      { kind: 'node', nodeId: 'relay-trojan' },
    ]);

    // UDP bucket excludes HTTP relay -> only 'relay-trojan'
    const udpEntry = expanded.effectiveGroups.find((g) => g.id === 'auto-relay-hk-udp');
    expect(udpEntry?.members).toEqual([{ kind: 'node', nodeId: 'relay-trojan' }]);
  });
});
