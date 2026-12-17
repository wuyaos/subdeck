import {
  DEFAULT_IN_PLACE_CLEANING_CONFIG,
  OPENCLASH_MULTIPORT_TEMPLATE_IR,
  type NodeHealthDto,
  type ProxyNode,
  type TemplateIRv1,
  YOUKO_STANDARD_TEMPLATE_IR,
} from '@subdeck/shared';
import { describe, expect, it } from 'vitest';
import yaml from 'yaml';
import {
  applyVirtualNodePoolFilter,
  compileRulesFlat,
  compileTemplate,
  computeNodeHealthKey,
  resolveTemplateGraph,
  runInPlaceCleaning,
  simulateRoute,
} from '../src/index';

function makeNode(overrides: Partial<ProxyNode> & { id: string; name: string; server: string }): ProxyNode {
  return {
    protocol: 'vless',
    port: 443,
    uuid: '11111111-1111-1111-1111-111111111111',
    tls: { enabled: true, serverName: overrides.server },
    transport: { type: 'tcp' },
    meta: { sourceId: 'src-1', sourceName: 'AirportA', isManual: false },
    ...overrides,
  };
}

function makeHealth(node: ProxyNode, overrides: Partial<NodeHealthDto> = {}): NodeHealthDto {
  return {
    dedupKey: computeNodeHealthKey(node),
    alive: true,
    latencyMs: 55,
    uptimeScore: 100,
    exitIp: null,
    exitRegion: null,
    cfStatus: null,
    cfRegion: null,
    cnRedirect: false,
    ispType: null,
    isNativeIp: null,
    fraudScore: null,
    speedKbps: null,
    checks: {},
    checkedAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe('V3 Stage 1B: dual-path cleaning, dedupIp, and onlyQuality pool filtering', () => {
  it('dedupIp merges same exitIp but NEVER merges distinct unprobed/null-exitIp nodes', () => {
    const n1 = makeNode({ id: 'n1', name: 'HK 01', server: 'hk1.example.com' });
    const n2 = makeNode({ id: 'n2', name: 'HK 02', server: 'hk2.example.com' });
    const n3 = makeNode({ id: 'n3', name: 'JP 01', server: 'jp1.example.com' });
    const n4 = makeNode({ id: 'n4', name: 'US 01', server: 'us1.example.com' });
    const n4Dup = makeNode({ id: 'n4-dup', name: 'US 01 dup', server: 'us1.example.com' });

    const healthMap = new Map<string, NodeHealthDto>([
      [computeNodeHealthKey(n1), makeHealth(n1, { exitIp: '1.2.3.4' })],
      [computeNodeHealthKey(n2), makeHealth(n2, { exitIp: '1.2.3.4' })],
      [computeNodeHealthKey(n3), makeHealth(n3, { exitIp: null })],
      // n4 is completely unprobed (missing from healthMap)
    ]);

    const res = runInPlaceCleaning(
      [n1, n2, n3, n4, n4Dup],
      { ...DEFAULT_IN_PLACE_CLEANING_CONFIG, dedupIp: true, renameStyle: 'raw' },
      healthMap,
    );

    expect(res.available.map((n) => n.id)).toEqual(['n1', 'n3', 'n4']);
    expect(res.dedupedCount).toBe(2);
    expect(res.blocked.some((b) => b.node.id === 'n2' && b.reason === 'dedup_exit_ip:1.2.3.4')).toBe(
      true,
    );
    expect(res.blocked.some((b) => b.node.id === 'n4-dup' && b.reason === 'dedup_endpoint')).toBe(
      true,
    );
  });

  it('strictly excludes subscription nodes without ispType under onlyQuality while keeping manual nodes and emitting diagnostic warning', () => {
    const subNoHealth = makeNode({ id: 'sub-1', name: 'JP 01', server: 'jp1.example.com' });
    const subHosting = makeNode({ id: 'sub-2', name: 'JP 02', server: 'jp2.example.com' });
    const subResi = makeNode({ id: 'sub-3', name: 'JP 03', server: 'jp3.example.com' });
    const manual = makeNode({
      id: 'man-1',
      name: 'My Home US',
      server: 'home.example.com',
      meta: { sourceId: 'manual', sourceName: 'Manual', isManual: true },
    });

    const healthMap = new Map<string, NodeHealthDto>([
      [computeNodeHealthKey(subHosting), makeHealth(subHosting, { ispType: 'hosting' })],
      [computeNodeHealthKey(subResi), makeHealth(subResi, { ispType: 'residential' })],
    ]);

    const res = applyVirtualNodePoolFilter(
      [subNoHealth, subHosting, subResi, manual],
      { onlyQuality: true, includeAllManualNodes: true },
      healthMap,
    );

    expect(res.nodes.map((n) => n.id)).toEqual(['sub-3', 'man-1']);
    expect(res.missingHealthCount).toBe(1);
    expect(res.diagnostics.some((d) => d.code === 'POOL_QUALITY_MISSING_HEALTH')).toBe(true);
  });

  it('keeps global cleaning and template nodePipeline mutually exclusive and reports cleaningSource', () => {
    const infoNode = makeNode({ id: 'info-1', name: '剩余流量：100GB', server: 'info.example.com' });
    const goodNode = makeNode({ id: 'hk-1', name: '香港 01', server: 'hk1.example.com' });

    // Template explicitly sets excludeInfoNodes: false; global cleaning sets stripInfoNodes: true
    const ir: TemplateIRv1 = {
      ...YOUKO_STANDARD_TEMPLATE_IR,
      nodePipeline: {
        ...YOUKO_STANDARD_TEMPLATE_IR.nodePipeline,
        filters: {
          ...YOUKO_STANDARD_TEMPLATE_IR.nodePipeline.filters,
          excludeInfoNodes: false,
        },
      },
    };

    const legacyRes = compileTemplate({
      ir,
      nodes: [infoNode, goodNode],
      target: 'mihomo',
      mode: 'preview',
    });
    expect(legacyRes.cleaningSource).toBe('template');
    expect(legacyRes.stats.survivingNodeCount).toBe(2);

    const globalRes = compileTemplate({
      ir,
      nodes: [infoNode, goodNode],
      target: 'mihomo',
      mode: 'preview',
      cleaningConfig: { ...DEFAULT_IN_PLACE_CLEANING_CONFIG, stripInfoNodes: true },
    });
    expect(globalRes.cleaningSource).toBe('global');
    expect(globalRes.stats.survivingNodeCount).toBe(1);
  });
});

describe('V3 Stage 1B: excludedItems, unified ruleOrder, rules-flat, and shadowrocket-conf', () => {
  function buildCustomIr(): TemplateIRv1 {
    const base = structuredClone(YOUKO_STANDARD_TEMPLATE_IR);
    base.ruleSets = [
      {
        id: 'rs-ai',
        name: 'AI Services',
        category: 'ai',
        enabled: true,
        target: { kind: 'group', groupId: base.groups[0]?.id ?? 'proxy' },
        noResolve: true,
        useLiveConverter: false,
        excludedItems: ['DOMAIN-SUFFIX,direct-ai.example.com', '10.20.30.0/24'],
        sources: {
          mihomo: {
            url: 'https://example.com/ai.yaml',
            behavior: 'classical',
            format: 'yaml',
            intervalSec: 86400,
          },
          inlineRules: ['DOMAIN-SUFFIX,example.com'],
        },
      },
      {
        id: 'rs-cn',
        name: 'China Direct',
        category: 'china',
        enabled: true,
        target: { kind: 'builtin', target: 'DIRECT' },
        noResolve: true,
        useLiveConverter: false,
        excludedItems: ['blocked-cn.example.cn'],
        sources: {
          mihomo: {
            url: 'https://example.com/cn.yaml',
            behavior: 'classical',
            format: 'yaml',
            intervalSec: 86400,
          },
          inlineRules: ['DOMAIN-SUFFIX,example.cn'],
        },
      },
    ];
    base.customRules = [
      {
        id: 'cr-mid',
        enabled: true,
        position: 'before-final',
        type: 'DOMAIN',
        value: 'mid.example.com',
        target: { kind: 'builtin', target: 'REJECT' },
      },
    ];
    base.ruleOrder = [
      { kind: 'ruleset', id: 'rs-ai' },
      { kind: 'custom', id: 'cr-mid' },
      { kind: 'ruleset', id: 'rs-cn' },
    ];
    return base;
  }

  it('emits excludedItems bypasses and unified ruleOrder identically across Mihomo, Sing-box, rules-flat, and simulateRoute', () => {
    const ir = buildCustomIr();
    const nodes = [makeNode({ id: 'n1', name: 'HK 01', server: 'hk1.example.com' })];

    // 1. Mihomo YAML
    const mihomoOut = compileTemplate({ ir, nodes, target: 'mihomo', mode: 'preview' });
    const doc = yaml.parse(mihomoOut.content) as { rules: string[] };
    const idxExAi = doc.rules.indexOf('DOMAIN-SUFFIX,direct-ai.example.com,DIRECT');
    const idxRsAi = doc.rules.findIndex((r) => r.startsWith('RULE-SET,rs-ai,'));
    const idxCrMid = doc.rules.indexOf('DOMAIN,mid.example.com,REJECT');
    const idxExCn = doc.rules.findIndex((r) => r.startsWith('DOMAIN-SUFFIX,blocked-cn.example.cn,'));
    const idxRsCn = doc.rules.findIndex((r) => r.startsWith('RULE-SET,rs-cn,'));
    expect(idxExAi).toBeGreaterThanOrEqual(0);
    expect(idxExAi).toBeLessThan(idxRsAi);
    expect(idxRsAi).toBeLessThan(idxCrMid);
    expect(idxCrMid).toBeLessThan(idxExCn);
    expect(idxExCn).toBeLessThan(idxRsCn);

    // 2. Sing-box JSON
    const sbOut = compileTemplate({ ir, nodes, target: 'singbox', mode: 'preview' });
    const sbDoc = JSON.parse(sbOut.content) as { route: { rules: Array<Record<string, unknown>> } };
    const sbRules = sbDoc.route.rules;
    const sbExAi = sbRules.findIndex(
      (r) => Array.isArray(r.domain_suffix) && r.domain_suffix.includes('direct-ai.example.com'),
    );
    const sbCrMid = sbRules.findIndex(
      (r) => Array.isArray(r.domain) && r.domain.includes('mid.example.com'),
    );
    const sbExCn = sbRules.findIndex(
      (r) => Array.isArray(r.domain_suffix) && r.domain_suffix.includes('blocked-cn.example.cn'),
    );
    expect(sbExAi).toBeGreaterThanOrEqual(0);
    expect(sbExAi).toBeLessThan(sbCrMid);
    expect(sbCrMid).toBeLessThan(sbExCn);

    // 3. rules-flat
    const plan = resolveTemplateGraph({ ir, nodes, mode: 'preview' });
    const flat = compileRulesFlat(plan);
    expect(flat.entries.some((e) => e.source === 'ruleset-exclude')).toBe(true);
    expect(flat.text).toContain('DOMAIN-SUFFIX,direct-ai.example.com,DIRECT');

    // 4. simulateRoute hits excludedItems bypass BEFORE ruleset
    const simBypass = simulateRoute({
      ir,
      input: 'sub.direct-ai.example.com',
      ruleSetContents: { 'rs-ai': 'DOMAIN-SUFFIX,example.com' },
    });
    expect(simBypass.matchSource).toBe('ruleset-exclude');
    expect(simBypass.targetKind).toBe('builtin');
    expect(simBypass.targetId).toBe('DIRECT');

    // 5. simulateRoute respects unified ruleOrder (rs-ai runs BEFORE cr-mid even if both match)
    const simOrder = simulateRoute({
      ir,
      input: 'mid.example.com',
      ruleSetContents: { 'rs-ai': 'DOMAIN-SUFFIX,example.com' },
    });
    expect(simOrder.matchSource).toBe('ruleset');
    expect(simOrder.ruleSetId).toBe('rs-ai');
  });

  it('adds shadowrocket-conf target with full INI sections while leaving legacy shadowrocket pure URI unchanged', () => {
    const ir = buildCustomIr();
    const nodes = [makeNode({ id: 'n1', name: 'HK 01', server: 'hk1.example.com' })];

    const legacySr = compileTemplate({ ir, nodes, target: 'shadowrocket', mode: 'preview' });
    expect(legacySr.fileExtension).toBe('txt');
    expect(legacySr.content).not.toContain('[General]');
    expect(legacySr.content).toContain('vless://');

    const confSr = compileTemplate({ ir, nodes, target: 'shadowrocket-conf', mode: 'preview' });
    expect(confSr.fileExtension).toBe('conf');
    expect(confSr.content).toContain('[General]');
    expect(confSr.content).toContain('[Proxy]');
    expect(confSr.content).toContain('[Proxy Group]');
    expect(confSr.content).toContain('[Rule]');
    expect(confSr.content).toContain('DOMAIN-SUFFIX,direct-ai.example.com,DIRECT');
    expect(confSr.content).toContain('RULE-SET,https://example.com/ai.yaml,');
    expect(confSr.content).toContain('FINAL,');
  });

  it('applies queryOverrides dnsMode and multiPortEnabled=false', () => {
    const nodes = [makeNode({ id: 'n1', name: 'HK 01', server: 'hk1.example.com' })];
    const out = compileTemplate({
      ir: OPENCLASH_MULTIPORT_TEMPLATE_IR,
      nodes,
      target: 'mihomo',
      mode: 'preview',
      queryOverrides: { dnsMode: 'redir-host', multiPortEnabled: false },
    });
    const doc = yaml.parse(out.content) as {
      dns?: { 'enhanced-mode'?: string };
      listeners?: unknown[];
      'sub-rules'?: unknown;
    };
    expect(doc.dns?.['enhanced-mode']).toBe('redir-host');
    expect(doc.listeners).toBeUndefined();
    expect(doc['sub-rules']).toBeUndefined();
  });

  it('shadowrocket-conf emits VLESS Reality/WS & WireGuard fields, skips binary .mrs, and converts YAML via /ruleset/*.list when publicBaseUrl is provided', () => {
    const ir = structuredClone(YOUKO_STANDARD_TEMPLATE_IR);
    ir.ruleSets = [
      {
        id: 'mcx-openai',
        catalogId: 'mcx-openai',
        name: 'OpenAI MRS',
        category: 'ai',
        enabled: true,
        target: { kind: 'group', groupId: ir.groups[0]?.id ?? 'proxy' },
        noResolve: true,
        useLiveConverter: false,
        sources: {
          mihomo: {
            url: 'https://github.com/MetaCubeX/meta-rules-dat/raw/refs/heads/meta/geo/geosite/openai.mrs',
            behavior: 'domain',
            format: 'mrs',
            intervalSec: 86400,
          },
        },
      },
      {
        id: 'mcx-cn-ip',
        catalogId: 'mcx-cn-ip',
        name: 'CN IP MRS',
        category: 'china',
        enabled: true,
        target: { kind: 'builtin', target: 'DIRECT' },
        noResolve: true,
        useLiveConverter: false,
        sources: {
          mihomo: {
            url: 'https://github.com/MetaCubeX/meta-rules-dat/raw/refs/heads/meta/geo/geoip/cn.mrs',
            behavior: 'ipcidr',
            format: 'mrs',
            intervalSec: 86400,
          },
        },
      },
      {
        id: 'vpsdance-cursor',
        catalogId: 'vpsdance-cursor',
        name: 'Cursor YAML',
        category: 'ai',
        enabled: true,
        target: { kind: 'group', groupId: ir.groups[0]?.id ?? 'proxy' },
        noResolve: true,
        useLiveConverter: true,
        sources: {
          mihomo: {
            url: 'https://raw.githubusercontent.com/VPSDance/ai-proxy-rules/main/rules/clash/cursor.yaml',
            behavior: 'classical',
            format: 'yaml',
            intervalSec: 86400,
          },
        },
      },
    ];
    const nodes: ProxyNode[] = [
      makeNode({
        id: 'vless-reality',
        name: 'US Reality',
        server: 'reality.example.com',
        flow: 'xtls-rprx-vision',
        tls: {
          enabled: true,
          serverName: 'www.microsoft.com',
          reality: { publicKey: 'PUBKEY123', shortId: 'abcd' },
        },
      }),
      makeNode({
        id: 'vless-ws',
        name: 'JP WS',
        server: 'ws.example.com',
        transport: { type: 'ws', path: '/ws', headers: { Host: 'cdn.example.com' } },
      }),
      {
        id: 'wg-1',
        name: 'Home WG',
        protocol: 'wireguard',
        server: 'wg.example.com',
        port: 51820,
        wg: {
          privateKey: 'PRIV',
          publicKey: 'PUB',
          preSharedKey: 'PSK',
          ip: '10.66.66.2/32',
          mtu: 1280,
          reserved: [1, 2, 3],
        },
        meta: { sourceId: 'manual', sourceName: 'Manual', isManual: true },
      },
    ];

    const out = compileTemplate({
      ir,
      nodes,
      target: 'shadowrocket-conf',
      mode: 'distribute',
      publicBaseUrl: 'https://sub.example.com',
    });

    // Reality + WS + WireGuard fields preserved
    expect(out.content).toContain('pbk=PUBKEY123');
    expect(out.content).toContain('sid=abcd');
    expect(out.content).toContain('obfs=websocket');
    expect(out.content).toContain('path=/ws');
    expect(out.content).toContain('obfsParam=cdn.example.com');
    expect(out.content).toContain('self-ip=10.66.66.2/32');
    expect(out.content).toContain('preshared-key=PSK');
    expect(out.content).toContain('mtu=1280');
    expect(out.content).toContain('reserved=1,2,3');

    // Binary .mrs never emitted verbatim; known geoip mapped; YAML uses .list converter
    expect(out.content).not.toContain('.mrs');
    expect(out.content).toContain('GEOIP,CN,DIRECT,no-resolve');
    expect(out.content).toContain('RULE-SET,https://sub.example.com/ruleset/vpsdance-cursor.list,');
    expect(out.diagnostics.some((d) => d.code === 'CAPABILITY_DOWNGRADE')).toBe(true);
  });
});
