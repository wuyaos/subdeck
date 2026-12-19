import {
  createDefaultTemplateIR,
  OPENCLASH_GENERAL_TEMPLATE_IR,
  type ProxyNode,
  type TemplateIRv1,
} from '@subdeck/shared';
import { describe, expect, it } from 'vitest';
import yaml from 'yaml';
import { compileTemplate, validateTemplateIR } from '../src/index';

function sampleNodes(): ProxyNode[] {
  return [
    {
      id: 'n-hk-1',
      name: '香港 01',
      protocol: 'vless',
      server: 'hk1.example.com',
      port: 443,
      uuid: '11111111-1111-1111-1111-111111111111',
      flow: 'xtls-rprx-vision',
      tls: { enabled: true, serverName: 'hk1.example.com', fingerprint: 'chrome' },
      transport: { type: 'tcp' },
      meta: { sourceId: 's1', sourceName: 'Airport1', isManual: false },
    },
    {
      id: 'n-hk-2',
      name: '香港 02',
      protocol: 'trojan',
      server: 'hk2.example.com',
      port: 443,
      password: 'pw2',
      tls: { enabled: true, serverName: 'hk2.example.com' },
      meta: { sourceId: 's1', sourceName: 'Airport1', isManual: false },
    },
    {
      id: 'n-jp-1',
      name: '日本 01',
      protocol: 'ss',
      server: 'jp1.example.com',
      port: 8388,
      cipher: 'aes-256-gcm',
      password: 'pw3',
      meta: { sourceId: 's1', sourceName: 'Airport1', isManual: false },
    },
    {
      id: 'n-us-1',
      name: '美国 01',
      protocol: 'hysteria2',
      server: 'us1.example.com',
      port: 443,
      password: 'pw4',
      upMbps: 100,
      downMbps: 200,
      tls: { enabled: true, serverName: 'us1.example.com' },
      meta: { sourceId: 's1', sourceName: 'Airport1', isManual: false },
    },
    {
      id: 'n-xhttp',
      name: '新加坡 XHTTP',
      protocol: 'vless',
      server: 'sg1.example.com',
      port: 443,
      uuid: '22222222-2222-2222-2222-222222222222',
      tls: { enabled: true, serverName: 'sg1.example.com' },
      transport: { type: 'xhttp', path: '/xh', mode: 'auto' },
      meta: { sourceId: 's1', sourceName: 'Airport1', isManual: false },
    },
  ];
}

describe('Graph Resolution, DAG, Threshold Folding, Chain Cloning & Compilers', () => {
  it('detects member+dialer DAG cycle in validate/preview and breaks it in distribute', () => {
    const cyclicIr: TemplateIRv1 = createDefaultTemplateIR({
      groups: [
        {
          id: 'g-a',
          name: 'Group A',
          type: 'select',
          hidden: false,
          members: [{ kind: 'group', groupId: 'g-b' }],
          dialer: null,
          foldWhenWeak: false,
          isFoldableRegionGroup: false,
          isFallbackOtherGroup: false,
        },
        {
          id: 'g-b',
          name: 'Group B',
          type: 'select',
          hidden: false,
          members: [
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
          dialer: { kind: 'group', groupId: 'g-a' },
          foldWhenWeak: false,
          isFoldableRegionGroup: false,
          isFallbackOtherGroup: false,
        },
      ],
      finalTarget: { kind: 'group', groupId: 'g-a' },
    });

    const validation = validateTemplateIR(cyclicIr);
    expect(validation.valid).toBe(false);
    expect(validation.diagnostics.some((d) => d.code === 'CHAIN_CYCLE_DETECTED')).toBe(true);

    const dist = compileTemplate({
      ir: cyclicIr,
      nodes: sampleNodes(),
      target: 'mihomo',
      mode: 'distribute',
    });
    expect(dist.diagnostics.some((d) => d.code === 'CHAIN_CYCLE_BROKEN')).toBe(true);
    expect(dist.topology.nodes.some((n) => n.inCycle)).toBe(true);
  });

  it('folds weak region groups when threshold > 0 and prunes empty latency groups bottom-up', () => {
    const res = compileTemplate({
      ir: OPENCLASH_GENERAL_TEMPLATE_IR,
      nodes: sampleNodes(), // 2 HK, 1 JP, 1 US, 1 SG, 0 TW, 0 CN
      target: 'mihomo',
      mode: 'preview',
      queryOverrides: { threshold: 2 },
    });

    // JP (1 < 2), US (1 < 2), SG (1 < 2), TW (0 < 2) folded into auto-other; HK (2) and CN (includes 2 HK) stay!
    expect(res.stats.foldedGroupCount).toBe(4);
    expect(res.diagnostics.some((d) => d.code === 'WEAK_GROUP_FOLDED')).toBe(true);

    const parsed = yaml.parse(res.content) as Record<string, unknown>;
    const groups = parsed['proxy-groups'] as Array<{ name: string; proxies: string[] }>;
    expect(groups.every((g) => g.proxies.length > 0)).toBe(true);
    expect(groups.some((g) => g.name.includes('台湾自动'))).toBe(false);
    expect(groups.some((g) => g.name.includes('香港自动'))).toBe(true);
    expect(groups.some((g) => g.name.includes('中国自动'))).toBe(true);
  });

  it('normalizes group names when groupEmoji=false (incl. no日本->非日本 and -2 disambiguation)', () => {
    const customIr: TemplateIRv1 = createDefaultTemplateIR({
      groupDefaults: {
        ...OPENCLASH_GENERAL_TEMPLATE_IR.groupDefaults,
        groupEmoji: false,
      },
      groups: [
        ...OPENCLASH_GENERAL_TEMPLATE_IR.groups,
        {
          id: 'dup-proxy',
          name: '🔥 节点选择', // collides with proxy -> 节点选择-2
          type: 'select',
          hidden: false,
          members: [{ kind: 'builtin', target: 'DIRECT' }],
          dialer: null,
          foldWhenWeak: false,
          isFoldableRegionGroup: false,
          isFallbackOtherGroup: false,
        },
      ],
      finalTarget: { kind: 'group', groupId: 'final' },
    });

    const res = compileTemplate({
      ir: customIr,
      nodes: sampleNodes(),
      target: 'mihomo',
      mode: 'preview',
    });

    const parsed = yaml.parse(res.content) as Record<string, unknown>;
    const groups = parsed['proxy-groups'] as Array<{ name: string }>;
    const names = groups.map((g) => g.name);
    expect(names).toContain('节点选择');
    expect(names).toContain('节点选择-2');
    expect(names).toContain('负载均衡 非日本');
    expect(names).toContain('刮削日本');
  });

  it('clones leaf nodes for chain-proxy dialer in both Mihomo (dialer-proxy) and Sing-box (detour)', () => {
    const chainIr = createDefaultTemplateIR({
      groups: [
        {
          id: 'relay',
          name: '🇭🇰 中转',
          type: 'select',
          hidden: false,
          members: [{ kind: 'node', nodeId: 'n-hk-1' }],
          dialer: null,
          foldWhenWeak: false,
          isFoldableRegionGroup: false,
          isFallbackOtherGroup: false,
        },
        {
          id: 'landing',
          name: '🇺🇸 落地',
          type: 'select',
          hidden: false,
          members: [{ kind: 'node', nodeId: 'n-us-1' }],
          dialer: { kind: 'group', groupId: 'relay' },
          foldWhenWeak: false,
          isFoldableRegionGroup: false,
          isFallbackOtherGroup: false,
        },
      ],
      finalTarget: { kind: 'group', groupId: 'landing' },
    });

    const mihomoRes = compileTemplate({
      ir: chainIr,
      nodes: sampleNodes(),
      target: 'mihomo',
      mode: 'preview',
    });
    expect(mihomoRes.stats.chainedVirtualNodeCount).toBe(1);
    const mihomoDoc = yaml.parse(mihomoRes.content) as { proxies: Array<Record<string, unknown>> };
    const chainedMihomo = mihomoDoc.proxies.find((p) => p['dialer-proxy'] === '🇭🇰 中转');
    expect(chainedMihomo).toBeDefined();
    expect(String(chainedMihomo?.name)).toContain('⇢ 🇭🇰 中转');

    const sbRes = compileTemplate({
      ir: chainIr,
      nodes: sampleNodes(),
      target: 'singbox',
      mode: 'preview',
    });
    const sbDoc = JSON.parse(sbRes.content) as { outbounds: Array<Record<string, unknown>> };
    const chainedSb = sbDoc.outbounds.find((o) => o.detour === '🇭🇰 中转');
    expect(chainedSb).toBeDefined();
    expect(String(chainedSb?.tag)).toContain('⇢ 🇭🇰 中转');
  });

  it('emits Mihomo anti-leak DNS, places 1.1.1.1/32 & doh.dns.sb after adblock and before oc-pt, and skips builtin-final provider', () => {
    const res = compileTemplate({
      ir: OPENCLASH_GENERAL_TEMPLATE_IR,
      nodes: sampleNodes(),
      target: 'mihomo',
      mode: 'distribute',
    });

    const doc = yaml.parse(res.content) as {
      dns: Record<string, unknown>;
      'rule-providers': Record<string, unknown>;
      rules: string[];
    };

    expect(doc.dns['respect-rules']).toBe(true);
    expect(doc.dns['fake-ip-filter']).toContain('msftconnecttest.com');
    expect(doc['rule-providers']['builtin-final']).toBeUndefined();
    expect(doc['rule-providers']['loyal-applications']).toMatchObject({
      format: 'yaml',
      behavior: 'classical',
    });

    const idxAd = doc.rules.findIndex((r) => r.startsWith('RULE-SET,awavenue-ads,'));
    const idx1111 = doc.rules.findIndex((r) => r.startsWith('IP-CIDR,1.1.1.1/32,'));
    const idxDohSb = doc.rules.findIndex((r) => r.startsWith('DOMAIN,doh.dns.sb,'));
    const idxPt = doc.rules.findIndex((r) => r.startsWith('RULE-SET,oc-pt,'));
    const idxGeoipCn = doc.rules.findIndex((r) => r.startsWith('GEOIP,CN,'));
    const idxMatch = doc.rules.findIndex((r) => r.startsWith('MATCH,'));

    expect(idxAd).toBeGreaterThanOrEqual(0);
    expect(idx1111).toBeGreaterThan(idxAd);
    expect(idxDohSb).toBeGreaterThan(idxAd);
    expect(idxPt).toBeGreaterThan(idx1111);
    expect(idxPt).toBeGreaterThan(idxDohSb);
    expect(idxGeoipCn).toBeGreaterThan(idxPt);
    expect(idxMatch).toBe(doc.rules.length - 1);
  });

  it('emits strict Sing-box 1.12+ schema with zero deprecated fields and live converter URLs', () => {
    const res = compileTemplate({
      ir: OPENCLASH_GENERAL_TEMPLATE_IR,
      nodes: sampleNodes(),
      target: 'singbox',
      mode: 'distribute',
      publicBaseUrl: 'https://sub.example.com/',
    });

    const doc = JSON.parse(res.content) as {
      dns: { servers: Array<Record<string, unknown>>; rules: Array<Record<string, unknown>> };
      outbounds: Array<Record<string, unknown>>;
      route: {
        default_domain_resolver: string;
        rules: Array<Record<string, unknown>>;
        rule_set: Array<Record<string, unknown>>;
      };
    };

    // Zero deprecated fields
    for (const s of doc.dns.servers) {
      expect(s.address).toBeUndefined();
      expect(s.type).toBeDefined();
    }
    for (const o of doc.outbounds) {
      expect(o.type).not.toBe('block');
      expect(o.type).not.toBe('dns');
    }
    for (const r of doc.route.rules) {
      expect(r.geoip).toBeUndefined();
      expect(r.geosite).toBeUndefined();
    }

    expect(doc.route.default_domain_resolver).toBe('dns-local');
    expect(doc.route.rules[0]).toEqual({ action: 'sniff' });
    expect(doc.route.rules[1]).toEqual({ protocol: 'dns', action: 'hijack-dns' });
    expect(doc.route.rules.some((r) => r.action === 'reject')).toBe(true);
    expect(
      doc.route.rule_set.some((rs) => rs.url === 'https://sub.example.com/ruleset/oc-ai.json'),
    ).toBe(true);
    expect(res.diagnostics.some((d) => d.code === 'SINGBOX_GROUP_TYPE_DEGRADED')).toBe(true);
    expect(res.diagnostics.some((d) => d.code === 'NODE_PROTOCOL_UNSUPPORTED')).toBe(true); // xhttp skipped on Sing-box

    // Without publicBaseUrl, liveConverter rulesets emit SINGBOX_RULESET_MISSING
    const resNoBase = compileTemplate({
      ir: OPENCLASH_GENERAL_TEMPLATE_IR,
      nodes: sampleNodes(),
      target: 'singbox',
      mode: 'preview',
    });
    expect(resNoBase.diagnostics.some((d) => d.code === 'SINGBOX_RULESET_MISSING')).toBe(true);
  });

  it('prunes empty latency groups and emits CAPABILITY_DOWNGRADE on P1 targets', () => {
    const emptyIr = createDefaultTemplateIR({
      groups: [
        {
          id: 'empty-auto',
          name: 'Empty Auto',
          type: 'url-test',
          hidden: false,
          members: [
            {
              kind: 'dynamic',
              matcher: {
                includeAll: false,
                regions: ['AQ'],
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
          id: 'empty-select',
          name: 'Empty Select',
          type: 'select',
          hidden: false,
          members: [{ kind: 'group', groupId: 'empty-auto' }],
          dialer: null,
          foldWhenWeak: false,
          isFoldableRegionGroup: false,
          isFallbackOtherGroup: false,
        },
      ],
      finalTarget: { kind: 'group', groupId: 'empty-select' },
    });

    for (const target of ['base64', 'surge', 'loon', 'shadowrocket', 'quanx'] as const) {
      const res = compileTemplate({
        ir: emptyIr,
        nodes: sampleNodes(),
        target,
        mode: 'preview',
      });
      expect(res.diagnostics.some((d) => d.code === 'EMPTY_GROUP_PRUNED')).toBe(true);
      expect(res.diagnostics.some((d) => d.code === 'EMPTY_GROUP_FALLBACK_DIRECT')).toBe(true);
      expect(res.diagnostics.some((d) => d.code === 'CAPABILITY_DOWNGRADE')).toBe(true);
      expect(res.content.length).toBeGreaterThan(0);
    }
  });

  it('previewNodes matches target emissions (omits chained clones & unserializable URIs for non-chain targets, empty for mihomo-js, hidden on distribute/redact)', () => {
    const baseIr = createDefaultTemplateIR();
    const relayIr: TemplateIRv1 = {
      ...baseIr,
      groups: [
        {
          id: 'front',
          name: 'Front',
          type: 'select',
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
          isFoldableRegionGroup: false,
          isFallbackOtherGroup: false,
        },
        {
          id: 'relay-jp',
          name: 'Relay JP',
          type: 'select',
          hidden: false,
          members: [
            {
              kind: 'dynamic',
              matcher: {
                includeAll: false,
                regions: ['JP'],
                excludeRegions: [],
                keywords: [],
                excludeKeywords: [],
                sourceIds: [],
                protocols: [],
              },
            },
          ],
          dialer: { kind: 'group', groupId: 'front' },
          foldWhenWeak: false,
          isFoldableRegionGroup: false,
          isFallbackOtherGroup: false,
        },
      ],
      finalTarget: { kind: 'group', groupId: 'relay-jp' },
    };

    const nodes = sampleNodes();
    const mihomoPreview = compileTemplate({
      ir: relayIr,
      nodes,
      target: 'mihomo',
      mode: 'preview',
    });
    expect(mihomoPreview.previewNodes?.length).toBeGreaterThan(2);

    const base64Preview = compileTemplate({
      ir: relayIr,
      nodes,
      target: 'base64',
      mode: 'preview',
    });
    const decodedLines = Buffer.from(base64Preview.content, 'base64')
      .toString('utf8')
      .split('\n')
      .filter(Boolean);
    expect(base64Preview.previewNodes?.length).toBe(decodedLines.length);

    const surgePreview = compileTemplate({
      ir: relayIr,
      nodes,
      target: 'surge',
      mode: 'preview',
    });
    expect(surgePreview.previewNodes?.length).toBe(surgePreview.stats.survivingNodeCount);

    const jsPreview = compileTemplate({
      ir: relayIr,
      nodes,
      target: 'mihomo-js',
      mode: 'preview',
    });
    expect(jsPreview.previewNodes).toEqual([]);

    const distribute = compileTemplate({
      ir: relayIr,
      nodes,
      target: 'mihomo',
      mode: 'distribute',
    });
    expect(distribute.previewNodes).toBeUndefined();

    const redacted = compileTemplate({
      ir: relayIr,
      nodes,
      target: 'mihomo',
      mode: 'preview',
      redactCredentials: true,
    });
    expect(redacted.previewNodes).toBeUndefined();
  });
});
