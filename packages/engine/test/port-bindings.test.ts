import {
  DUSTINWIN_BINARY_TEMPLATE_IR,
  METACUBEX_MODERN_TEMPLATE_IR,
  OPENCLASH_GENERAL_TEMPLATE_IR,
  OPENCLASH_MULTIPORT_TEMPLATE_IR,
  OPENCLASH_ROUTER_TEMPLATE_IR,
  type ProxyNode,
  SUKKA_MINIMAL_TEMPLATE_IR,
  YOUKO_STANDARD_TEMPLATE_IR,
} from '@subdeck/shared';
import { describe, expect, it } from 'vitest';
import yaml from 'yaml';
import { compileTemplate, extractUpstreamQualityTags } from '../src';

const SAMPLE_NODES: ProxyNode[] = [
  {
    id: 'n-jp',
    name: '🇯🇵 AWS 日本 01',
    protocol: 'vless',
    server: 'jp1.example.com',
    port: 443,
    uuid: '11111111-1111-1111-1111-111111111111',
    udp: true,
    tls: { enabled: true, serverName: 'jp1.example.com', skipCertVerify: false },
  },
  {
    id: 'n-us',
    name: '🇺🇸 美国圣何塞 01',
    protocol: 'vless',
    server: 'us1.example.com',
    port: 443,
    uuid: '22222222-2222-2222-2222-222222222222',
    udp: true,
    tls: { enabled: true, serverName: 'us1.example.com', skipCertVerify: false },
  },
];

describe('Multi-Port Routing (portBindings) compilation', () => {
  it('compiles sub-rules (17890) and direct-proxy (27890) for Mihomo and warns on port conflicts', () => {
    const ir = {
      ...OPENCLASH_GENERAL_TEMPLATE_IR,
      portBindings: [
        {
          id: 'ai',
          name: '17890 AI 分流',
          enabled: true,
          protocol: 'mixed' as const,
          port: 17890,
          routingMode: 'sub-rules' as const,
          target: { kind: 'group' as const, groupId: 'proxy' },
          bypassLanAndCn: true,
          ruleMappings: [
            {
              ruleSetIds: ['oc-ai', '10ium-ai'],
              target: { kind: 'group' as const, groupId: 'ai' },
            },
          ],
        },
        {
          id: 'direct-node',
          name: '27890 直通',
          enabled: true,
          protocol: 'mixed' as const,
          port: 27890,
          routingMode: 'direct-proxy' as const,
          target: { kind: 'group' as const, groupId: 'ai' },
          bypassLanAndCn: false,
          ruleMappings: [],
        },
        {
          id: 'dup',
          name: '冲突端口',
          enabled: true,
          protocol: 'http' as const,
          port: 7890,
          routingMode: 'direct-proxy' as const,
          target: { kind: 'builtin' as const, target: 'DIRECT' as const },
          bypassLanAndCn: false,
          ruleMappings: [],
        },
      ],
    };

    const result = compileTemplate({ target: 'mihomo', mode: 'preview', ir, nodes: SAMPLE_NODES });
    const parsed = yaml.parse(result.content) as Record<string, unknown>;

    const listeners = parsed.listeners as Array<Record<string, unknown>>;
    expect(listeners).toHaveLength(2);
    expect(listeners[0]).toMatchObject({ name: 'port-ai', port: 17890, rule: 'sub-port-ai' });
    expect(listeners[1]).toMatchObject({ name: 'port-direct-node', port: 27890, proxy: 'AI' });

    const subRules = (parsed['sub-rules'] as Record<string, string[]>)['sub-port-ai'] ?? [];
    expect(subRules[0]).toContain('DIRECT');
    expect(subRules).toContain('RULE-SET,oc-ai,AI,no-resolve');
    expect(subRules).toContain('RULE-SET,10ium-ai,AI,no-resolve');
    expect(subRules[subRules.length - 1]).toBe('MATCH,节点选择');

    expect(result.diagnostics.some((d) => d.code === 'PORT_BINDING_CONFLICT')).toBe(true);
  });

  it('compiles sub-rules (17890) and direct-proxy (27890) for Sing-box 1.12+', () => {
    const ir = {
      ...OPENCLASH_GENERAL_TEMPLATE_IR,
      portBindings: [
        {
          id: 'ai',
          name: '17890 AI 分流',
          enabled: true,
          protocol: 'mixed' as const,
          port: 17890,
          routingMode: 'sub-rules' as const,
          target: { kind: 'group' as const, groupId: 'proxy' },
          bypassLanAndCn: true,
          ruleMappings: [],
        },
        {
          id: 'direct-node',
          name: '27890 直通',
          enabled: true,
          protocol: 'socks' as const,
          port: 27890,
          routingMode: 'direct-proxy' as const,
          target: { kind: 'group' as const, groupId: 'ai' },
          bypassLanAndCn: false,
          ruleMappings: [],
        },
      ],
    };

    const result = compileTemplate({ target: 'singbox', mode: 'preview', ir, nodes: SAMPLE_NODES });
    const parsed = JSON.parse(result.content) as Record<string, unknown>;
    const inbounds = parsed.inbounds as Array<Record<string, unknown>>;
    expect(inbounds.some((i) => i.tag === 'in-port-ai' && i.listen_port === 17890)).toBe(true);
    expect(
      inbounds.some(
        (i) => i.tag === 'in-port-direct-node' && i.listen_port === 27890 && i.type === 'socks',
      ),
    ).toBe(true);

    const routeRules = (parsed.route as Record<string, unknown>).rules as Array<
      Record<string, unknown>
    >;
    const directIdx = routeRules.findIndex(
      (r) => Array.isArray(r.inbound) && r.inbound.includes('in-port-direct-node'),
    );
    const aiPrivIdx = routeRules.findIndex(
      (r) =>
        Array.isArray(r.inbound) &&
        r.inbound.includes('in-port-ai') &&
        r.ip_is_private === true &&
        r.outbound === 'direct',
    );
    const aiCnIdx = routeRules.findIndex(
      (r) =>
        Array.isArray(r.inbound) &&
        r.inbound.includes('in-port-ai') &&
        Array.isArray(r.rule_set) &&
        r.outbound === 'direct',
    );
    expect(directIdx).toBeGreaterThan(-1);
    expect(aiPrivIdx).toBeGreaterThan(directIdx);
    expect(aiCnIdx).toBeGreaterThan(aiPrivIdx);
  });

  it('emits PORT_BINDINGS_UNSUPPORTED info diagnostic on non-multi-port clients', () => {
    const ir = {
      ...OPENCLASH_GENERAL_TEMPLATE_IR,
      portBindings: [
        {
          id: 'direct-node',
          name: '27890 直通',
          enabled: true,
          protocol: 'mixed' as const,
          port: 27890,
          routingMode: 'direct-proxy' as const,
          target: { kind: 'group' as const, groupId: 'ai' },
          bypassLanAndCn: false,
          ruleMappings: [],
        },
      ],
    };

    const res = compileTemplate({ target: 'surge', mode: 'preview', ir, nodes: SAMPLE_NODES });
    expect(
      res.diagnostics.some((d) => d.code === 'PORT_BINDINGS_UNSUPPORTED' && d.severity === 'info'),
    ).toBe(true);
  });

  it('compiles a valid Mihomo JS override script (mihomo-js) with main(config), listeners, and sub-rules', () => {
    const ir = {
      ...OPENCLASH_GENERAL_TEMPLATE_IR,
      portBindings: [
        {
          id: 'ai',
          name: '17890 AI 分流',
          enabled: true,
          protocol: 'mixed' as const,
          port: 17890,
          routingMode: 'sub-rules' as const,
          target: { kind: 'group' as const, groupId: 'proxy' },
          bypassLanAndCn: true,
          ruleMappings: [
            { ruleSetIds: ['oc-ai'], target: { kind: 'group' as const, groupId: 'ai' } },
          ],
        },
        {
          id: 'direct-node',
          name: '27890 直通',
          enabled: true,
          protocol: 'mixed' as const,
          port: 27890,
          routingMode: 'direct-proxy' as const,
          target: { kind: 'group' as const, groupId: 'ai' },
          bypassLanAndCn: false,
          ruleMappings: [],
        },
      ],
    };

    const result = compileTemplate({
      target: 'mihomo-js',
      mode: 'preview',
      ir,
      nodes: SAMPLE_NODES,
    });
    expect(result.content).toContain('function main(config)');
    expect(result.content).toContain('sub-port-ai');
    expect(result.content).toContain('27890');

    // Execute generated JS override script against a mock client config
    const runner = new Function(`${result.content}\nreturn main;`);
    const mainFn = runner() as (cfg: Record<string, unknown>) => Record<string, unknown>;
    const mockClientConfig = {
      'mixed-port': 7890,
      proxies: [
        { name: '🇯🇵 Client Node 01', type: 'vless', server: '1.1.1.1', port: 443 },
        { name: '剩余流量：100GB', type: 'ss', server: '2.2.2.2', port: 443 },
      ],
    };
    const out = mainFn(mockClientConfig);

    // Preserves client proxies without injecting SubDeck nodes
    expect(out.proxies as Array<{ name: string }>).toHaveLength(1);
    expect((out.proxies as Array<{ name: string }>)[0]?.name).toBe('🇯🇵 Client Node 01');
    expect(Array.isArray(out['proxy-groups'])).toBe(true);
    expect(Array.isArray(out.rules)).toBe(true);
    expect(Array.isArray(out.listeners)).toBe(true);
    expect((out.listeners as Array<{ port: number }>).map((l) => l.port)).toEqual([17890, 27890]);
    expect((out['sub-rules'] as Record<string, string[]>)['sub-port-ai']).toContain(
      'RULE-SET,oc-ai,AI,no-resolve',
    );
  });

  it('compiles built-in OPENCLASH_MULTIPORT_TEMPLATE_IR (7890/17890/27890, no relayGroups) for Mihomo & mihomo-js', () => {
    expect(OPENCLASH_MULTIPORT_TEMPLATE_IR.relayGroups).toEqual([]);
    expect(OPENCLASH_MULTIPORT_TEMPLATE_IR.portBindings).toHaveLength(2);

    const yamlRes = compileTemplate({
      target: 'mihomo',
      mode: 'preview',
      ir: OPENCLASH_MULTIPORT_TEMPLATE_IR,
      nodes: SAMPLE_NODES,
    });
    const doc = yaml.parse(yamlRes.content) as Record<string, unknown>;
    const listeners = doc.listeners as Array<Record<string, unknown>>;
    expect(listeners.map((l) => l.port)).toEqual([17890, 27890]);
    expect(listeners[0]?.rule).toBe('sub-port-ai');
    expect(String(listeners[1]?.proxy)).toContain('27890纯代理');
    const subRules = (doc['sub-rules'] as Record<string, string[]>)['sub-port-ai'] ?? [];
    expect(subRules.some((r) => r.includes('bm7-google') && r.includes('17890-AI'))).toBe(true);
    expect(subRules[subRules.length - 1]).toContain('17890-代理');
  });

  it('orthogonally composes queryOverrides.multiPortPack across all base presets for Mihomo YAML and Sing-box JSON', () => {
    const basePresets = [
      METACUBEX_MODERN_TEMPLATE_IR,
      DUSTINWIN_BINARY_TEMPLATE_IR,
      SUKKA_MINIMAL_TEMPLATE_IR,
      OPENCLASH_ROUTER_TEMPLATE_IR,
      YOUKO_STANDARD_TEMPLATE_IR,
    ];

    for (const presetIr of basePresets) {
      // 1. ai-scraper-dual: 17890 (sub-rules) + 27890 (direct-proxy) + Tier 5 groups at bottom
      const dualMihomo = compileTemplate({
        target: 'mihomo',
        mode: 'preview',
        ir: presetIr,
        nodes: SAMPLE_NODES,
        queryOverrides: { multiPortPack: 'ai-scraper-dual' },
      });
      const dualDoc = yaml.parse(dualMihomo.content) as {
        listeners?: Array<{ port: number; rule?: string; proxy?: string }>;
        'sub-rules'?: Record<string, string[]>;
        'proxy-groups': Array<{ name: string }>;
      };
      expect(dualDoc.listeners?.map((l) => l.port)).toEqual([17890, 27890]);
      expect(dualDoc.listeners?.[0]?.rule).toBe('sub-port-ai');
      expect(dualDoc.listeners?.[1]?.proxy).toContain('27890纯代理');
      expect(dualDoc['sub-rules']?.['sub-port-ai']?.length).toBeGreaterThan(0);

      const groupNames = dualDoc['proxy-groups'].map((g) => g.name);
      const lastFive = groupNames.slice(-5);
      expect(lastFive.some((n) => n.includes('17890-AI'))).toBe(true);
      expect(lastFive.some((n) => n.includes('17890-代理'))).toBe(true);
      expect(lastFive.some((n) => n.includes('27890纯代理'))).toBe(true);

      const dualSb = compileTemplate({
        target: 'singbox',
        mode: 'preview',
        ir: presetIr,
        nodes: SAMPLE_NODES,
        queryOverrides: { multiPortPack: 'ai-scraper-dual' },
      });
      const dualSbDoc = JSON.parse(dualSb.content) as {
        inbounds: Array<{ tag: string; listen_port?: number }>;
        outbounds: Array<{ tag: string }>;
        route: { rules: Array<{ inbound?: string[] }> };
      };
      expect(
        dualSbDoc.inbounds.some((i) => i.tag === 'in-port-ai' && i.listen_port === 17890),
      ).toBe(true);
      expect(
        dualSbDoc.inbounds.some((i) => i.tag === 'in-port-direct-node' && i.listen_port === 27890),
      ).toBe(true);
      expect(
        dualSbDoc.route.rules.some(
          (r) => Array.isArray(r.inbound) && r.inbound.includes('in-port-ai'),
        ),
      ).toBe(true);

      // 2. ai-isolated-single: single 17890 AI port with LAN/CN bypass via sub-rules
      const singleMihomo = compileTemplate({
        target: 'mihomo',
        mode: 'preview',
        ir: presetIr,
        nodes: SAMPLE_NODES,
        queryOverrides: { multiPortPack: 'ai-isolated-single' },
      });
      const singleDoc = yaml.parse(singleMihomo.content) as {
        listeners?: Array<{ port: number; rule?: string; proxy?: string }>;
        'sub-rules'?: Record<string, string[]>;
        'proxy-groups': Array<{ name: string }>;
        sniffer?: { enable: boolean };
      };
      expect(singleDoc.sniffer?.enable).toBe(true);
      expect(singleDoc.listeners?.map((l) => l.port)).toEqual([17890]);
      expect(singleDoc.listeners?.[0]?.rule).toBe('sub-port-ai');
      const singleSub = singleDoc['sub-rules']?.['sub-port-ai'] ?? [];
      expect(singleSub.some((r) => r.includes('DIRECT'))).toBe(true);
      expect(singleSub[singleSub.length - 1]).toContain('17890-AI');
      expect(singleDoc['proxy-groups'][singleDoc['proxy-groups'].length - 1]?.name).toContain(
        '17890-AI',
      );

      const singleSb = compileTemplate({
        target: 'singbox',
        mode: 'preview',
        ir: presetIr,
        nodes: SAMPLE_NODES,
        queryOverrides: { multiPortPack: 'ai-isolated-single' },
      });
      const singleSbDoc = JSON.parse(singleSb.content) as {
        inbounds: Array<{ tag: string; listen_port?: number }>;
        route: { rules: Array<{ inbound?: string[]; ip_is_private?: boolean; outbound?: string }> };
      };
      expect(
        singleSbDoc.inbounds.some((i) => i.tag === 'in-port-ai' && i.listen_port === 17890),
      ).toBe(true);
      expect(singleSbDoc.inbounds.some((i) => i.listen_port === 27890)).toBe(false);
      // Verify per-port ip_is_private direct rule comes BEFORE in-port-ai proxy routing
      const privIdx = singleSbDoc.route.rules.findIndex(
        (r) =>
          Array.isArray(r.inbound) &&
          r.inbound.includes('in-port-ai') &&
          r.ip_is_private === true &&
          r.outbound === 'direct',
      );
      const aiProxyIdx = singleSbDoc.route.rules.findIndex(
        (r) =>
          Array.isArray(r.inbound) &&
          r.inbound.includes('in-port-ai') &&
          r.outbound?.includes('17890-AI'),
      );
      expect(privIdx).toBeGreaterThan(-1);
      expect(aiProxyIdx).toBeGreaterThan(privIdx);
    }

    // 3. multiPortPack: 'none' strips Tier 5 port groups & listeners from a multi-port preset
    const stripped = compileTemplate({
      target: 'mihomo',
      mode: 'preview',
      ir: OPENCLASH_MULTIPORT_TEMPLATE_IR,
      nodes: SAMPLE_NODES,
      queryOverrides: { multiPortPack: 'none' },
    });
    const strippedDoc = yaml.parse(stripped.content) as {
      listeners?: unknown[];
      'sub-rules'?: unknown;
      'proxy-groups': Array<{ name: string }>;
    };
    expect(strippedDoc.listeners).toBeUndefined();
    expect(strippedDoc['sub-rules']).toBeUndefined();
    expect(strippedDoc['proxy-groups'].some((g) => g.name.includes('17890-AI'))).toBe(false);
    expect(strippedDoc['proxy-groups'].some((g) => g.name.includes('27890纯代理'))).toBe(false);

    // 4. multiPortEnabled: false still disables all portBindings even alongside multiPortPack
    const disabled = compileTemplate({
      target: 'mihomo',
      mode: 'preview',
      ir: METACUBEX_MODERN_TEMPLATE_IR,
      nodes: SAMPLE_NODES,
      queryOverrides: { multiPortPack: 'ai-scraper-dual', multiPortEnabled: false },
    });
    const disabledDoc = yaml.parse(disabled.content) as {
      listeners?: unknown[];
      'sub-rules'?: unknown;
    };
    expect(disabledDoc.listeners).toBeUndefined();
    expect(disabledDoc['sub-rules']).toBeUndefined();
  });

  it('reuses native binary CN providers in Mihomo sub-rules and resolves Sing-box singboxApprox on OpenClash multiport', () => {
    const mcxDual = compileTemplate({
      target: 'mihomo',
      mode: 'preview',
      ir: METACUBEX_MODERN_TEMPLATE_IR,
      nodes: SAMPLE_NODES,
      queryOverrides: { multiPortPack: 'ai-scraper-dual' },
    });
    const mcxDoc = yaml.parse(mcxDual.content) as {
      'sub-rules': Record<string, string[]>;
      'proxy-groups': Array<{ name: string }>;
    };
    const sub = mcxDoc['sub-rules']['sub-port-ai'] ?? [];
    expect(sub).toContain('RULE-SET,mcx-cn,DIRECT,no-resolve');
    expect(sub).toContain('RULE-SET,mcx-cn-ip,DIRECT,no-resolve');
    expect(sub).not.toContain('GEOSITE,CN,DIRECT');
    expect(mcxDoc['proxy-groups'].some((g) => g.name.includes('17890-刮削'))).toBe(false);

    const ocSb = compileTemplate({
      target: 'singbox',
      mode: 'preview',
      ir: OPENCLASH_MULTIPORT_TEMPLATE_IR,
      nodes: SAMPLE_NODES,
    });
    const ocSbDoc = JSON.parse(ocSb.content) as {
      outbounds: Array<{ tag: string; type: string; tolerance?: number }>;
      route: { rules: Array<{ inbound?: string[]; rule_set?: string[]; outbound?: string }> };
    };
    const aiRule = ocSbDoc.route.rules.find(
      (r) =>
        Array.isArray(r.inbound) &&
        r.inbound.includes('in-port-ai') &&
        r.outbound?.includes('17890-AI'),
    );
    expect(aiRule?.rule_set).toContain('acl-ai');
    const aiUsOutbound = ocSbDoc.outbounds.find((o) => o.tag === 'AI-美国自动');
    expect(aiUsOutbound?.type).toBe('urltest');
    expect(aiUsOutbound?.tolerance).toBeGreaterThanOrEqual(500);
  });

  it('enforces maxMultiplier default=1 (low-rate <=0.5x), strips Hangul-Filler blank pseudo-nodes, preserves [赔钱机场], and expands mihomo-js region regexes', () => {
    const richNodes: ProxyNode[] = [
      {
        id: 'n-us-low',
        name: '🇺🇸 美国 01 [赔钱机场] 0.1x',
        protocol: 'vless',
        server: 'us-low.example.com',
        port: 443,
        uuid: '11111111-1111-1111-1111-111111111111',
      },
      {
        id: 'n-us-1x-a',
        name: '🇺🇸 美国 02 [bigme]',
        protocol: 'vless',
        server: 'us-1xa.example.com',
        port: 443,
        uuid: '22222222-2222-2222-2222-222222222222',
      },
      {
        id: 'n-blank',
        name: '🇦🇶 ㅤㅤ',
        protocol: 'vless',
        server: 'blank.example.com',
        port: 443,
        uuid: '55555555-5555-5555-5555-555555555555',
      },
    ];

    const compiled = compileTemplate({
      target: 'mihomo',
      mode: 'preview',
      ir: METACUBEX_MODERN_TEMPLATE_IR,
      nodes: richNodes,
      cleaningConfig: {
        stripInfoNodes: true,
        stripDeadNodes: false,
        dedupIp: false,
        maxRate: 0,
        regions: [],
        renameStyle: 'raw',
        preserveManualName: true,
      },
    });
    const doc = yaml.parse(compiled.content) as {
      proxies: Array<{ name: string }>;
      'proxy-groups': Array<{ name: string; proxies: string[] }>;
    };
    expect(doc.proxies.some((p) => p.name.includes('赔钱机场'))).toBe(true);
    expect(doc.proxies.some((p) => p.name.includes('🇦🇶'))).toBe(false);

    const lowRate = doc['proxy-groups'].find((g) => g.name === '低倍省流');
    expect(lowRate?.proxies).toEqual(['🇺🇸 美国 01 [赔钱机场] 0.1x']);

    const jsOut = compileTemplate({
      target: 'mihomo-js',
      mode: 'preview',
      ir: METACUBEX_MODERN_TEMPLATE_IR,
      nodes: richNodes,
    });
    expect(jsOut.content).toContain('美国');
    expect(jsOut.content).toContain('香港');

    // redactCredentials strips UUID/password secrets on MCP previews
    const redacted = compileTemplate({
      target: 'mihomo',
      mode: 'preview',
      ir: METACUBEX_MODERN_TEMPLATE_IR,
      nodes: richNodes,
      redactCredentials: true,
    });
    expect(redacted.content).not.toContain('11111111-1111-1111-1111-111111111111');
    expect(redacted.content).toContain('00000000-0000-0000-0000-000000000000');

    // extractUpstreamQualityTags must NOT treat GPT✗/Claude✗/GM✗/NF✗ as ok:true
    const failedTags = extractUpstreamQualityTags('🇺🇸 US 01 | GPT✗ Claude✗ GM✗ NF✗');
    expect(failedTags.checks).toEqual({});
    const okTags = extractUpstreamQualityTags('🇺🇸 US 01 | GPT⁺ Claude GM NF');
    expect(okTags.checks.openai?.ok).toBe(true);
    expect(okTags.checks.claude?.ok).toBe(true);
    expect(okTags.checks.gemini?.ok).toBe(true);
    expect(okTags.checks.netflix?.ok).toBe(true);
  });
});
