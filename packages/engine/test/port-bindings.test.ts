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
import {
  compileRulesFlat,
  compileTemplate,
  extractUpstreamQualityTags,
  resolveTemplateGraph,
  simulateRoute,
} from '../src';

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
              ruleSetIds: ['oc-ai', 'mcx-category-ai-chat-not-cn'],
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
    expect(subRules).toContain('RULE-SET,mcx-category-ai-chat-not-cn,AI,no-resolve');
    expect(subRules).toContain('DOMAIN-SUFFIX,bing.com.cn,DIRECT');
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
    expect(subRules.some((r) => r.includes('vpsdance-google-ai') && r.includes('17890-AI'))).toBe(
      true,
    );
    expect(subRules.some((r) => r.includes('bm7-google') && r.includes('17890-AI'))).toBe(false);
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
    expect(sub).toContain('RULE-SET,mcx-cn-ip,DIRECT');
    expect(sub).toContain('GEOIP,CN,DIRECT');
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
    expect(aiRule?.rule_set).toContain('oc-ai');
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

  it('applies OpenClash AI adaptations: binary AI ruleset, oc-ai exclusions, 4-region AI fallback, QUIC toggle, and DNS/TLS sniffer hardening', () => {
    const aiNodes: ProxyNode[] = [
      ...SAMPLE_NODES,
      {
        id: 'n-tw',
        name: '🇹🇼 台湾 01 | 原生家宽 AI全',
        protocol: 'trojan',
        server: 'tw.example.com',
        port: 443,
        password: 'pw-tw',
        meta: { sourceId: 's1', sourceName: 'SubA', isManual: false },
      },
      {
        id: 'n-sg',
        name: '🇸🇬 新加坡 01 | AI全',
        protocol: 'trojan',
        server: 'sg.example.com',
        port: 443,
        password: 'pw-sg',
        meta: { sourceId: 's1', sourceName: 'SubA', isManual: false },
      },
      {
        id: 'n-us-low',
        name: '🇺🇸 美国 02 0.2x | AI全',
        protocol: 'trojan',
        server: 'us-low.example.com',
        port: 443,
        password: 'pw-us-low',
        meta: { sourceId: 's1', sourceName: 'SubA', isManual: false },
      },
    ];

    const compiledDefault = compileTemplate({
      target: 'mihomo',
      mode: 'preview',
      ir: OPENCLASH_GENERAL_TEMPLATE_IR,
      nodes: aiNodes,
      queryOverrides: { multiPortPack: 'ai-scraper-dual' },
    });
    const doc = yaml.parse(compiledDefault.content) as {
      dns: {
        'direct-nameserver'?: string[];
        'nameserver-policy'?: Record<string, string[]>;
      };
      sniffer: {
        sniff: { TLS?: { 'override-destination'?: boolean } };
      };
      'proxy-groups': Array<{
        name: string;
        type: string;
        url?: string;
        interval?: number;
        'max-failed-times'?: number;
        proxies?: string[];
      }>;
      rules: string[];
      'sub-rules': Record<string, string[]>;
    };

    // 1. DNS + TLS sniffer hardening (and no YAML anchors that break OpenClash Ruby YAML loaders)
    expect(compiledDefault.content).not.toMatch(/(?:&|\*)a\d+/);
    expect(doc.dns['direct-nameserver']).toBeDefined();
    expect(doc.dns['nameserver-policy']?.['geosite:category-ai-!cn']).toBeDefined();
    expect(doc.sniffer.sniff.TLS?.['override-destination']).toBe(true);

    // 2. Four-region AI fallback groups with Cloudflare 204 health check (180s / 2 fails)
    for (const groupName of ['AI-美国自动', 'AI-日本自动', 'AI-台湾自动', 'AI-狮城自动']) {
      const grp = doc['proxy-groups'].find((g) => g.name === groupName);
      expect(grp?.type).toBe('fallback');
      expect(grp?.url).toBe('https://cp.cloudflare.com/generate_204');
      expect(grp?.interval).toBe(180);
      expect(grp?.['max-failed-times']).toBe(2);
    }

    // 3. Binary AI ruleset + oc-ai exclusions (bing.com.cn -> DIRECT, api.github.com -> 开发 / 17890-代理)
    const idxLan = doc.rules.indexOf('RULE-SET,acl-lan,全球直连,no-resolve');
    const idxQuic = doc.rules.indexOf('AND,((NETWORK,UDP),(DST-PORT,443)),REJECT-DROP');
    const idxBing = doc.rules.indexOf('DOMAIN-SUFFIX,bing.com.cn,DIRECT');
    const idxOcAi = doc.rules.indexOf('RULE-SET,oc-ai,AI,no-resolve');
    expect(idxLan).toBeGreaterThanOrEqual(0);
    expect(idxQuic).toBeGreaterThan(idxLan);
    expect(idxBing).toBeGreaterThanOrEqual(0);
    expect(idxBing).toBeLessThan(idxOcAi);
    expect(doc.rules).toContain('DOMAIN,api.github.com,开发');
    expect(doc.rules).toContain('RULE-SET,acl-china-ip,全球直连');
    expect(doc.rules).toContain('GEOIP,CN,全球直连');
    expect(doc.rules).not.toContain('GEOIP,CN,全球直连,no-resolve');
    const finalGrp = doc['proxy-groups'].find((g) => g.name === 'Final兜底');
    expect(finalGrp?.proxies?.[0]).toBe('节点选择');
    expect(doc.rules).toContain('RULE-SET,mcx-category-ai-chat-not-cn,AI,no-resolve');
    expect(doc.rules).not.toContain('RULE-SET,10ium-ai,AI,no-resolve');

    const sub17890 = doc['sub-rules']['sub-port-ai'] ?? [];
    expect(sub17890).toContain('AND,((NETWORK,UDP),(DST-PORT,443)),REJECT-DROP');
    expect(sub17890).toContain('DOMAIN-SUFFIX,bing.com.cn,DIRECT');
    expect(sub17890).toContain('DOMAIN,api.github.com,🎯 17890-代理');
    expect(sub17890).toContain('RULE-SET,mcx-category-ai-chat-not-cn,🎯 17890-AI,no-resolve');
    expect(sub17890).toContain('RULE-SET,acl-china-ip,DIRECT');
    expect(sub17890).toContain('GEOIP,CN,DIRECT');

    // 4. QUIC blocking can be disabled via queryOverrides.blockQuic = false (Mihomo + Sing-box)
    const compiledNoQuic = compileTemplate({
      target: 'mihomo',
      mode: 'preview',
      ir: OPENCLASH_GENERAL_TEMPLATE_IR,
      nodes: aiNodes,
      queryOverrides: { multiPortPack: 'ai-scraper-dual', blockQuic: false },
    });
    const noQuicDoc = yaml.parse(compiledNoQuic.content) as {
      rules: string[];
      'sub-rules': Record<string, string[]>;
    };
    expect(noQuicDoc.rules).not.toContain('AND,((NETWORK,UDP),(DST-PORT,443)),REJECT-DROP');
    expect(noQuicDoc['sub-rules']['sub-port-ai']).not.toContain(
      'AND,((NETWORK,UDP),(DST-PORT,443)),REJECT-DROP',
    );

    const sbDefault = JSON.parse(
      compileTemplate({
        target: 'singbox',
        mode: 'preview',
        ir: OPENCLASH_GENERAL_TEMPLATE_IR,
        nodes: aiNodes,
        queryOverrides: { multiPortPack: 'ai-scraper-dual' },
      }).content,
    ) as {
      dns: { rules: Array<Record<string, unknown>> };
      route: { rules: Array<Record<string, unknown>> };
    };
    expect(
      sbDefault.dns.rules.some(
        (r) => Array.isArray(r.rule_set) && r.rule_set.includes('geosite-category-ai-!cn'),
      ),
    ).toBe(true);
    expect(sbDefault.route.rules.some((r) => r.protocol === 'quic' && r.action === 'reject')).toBe(
      true,
    );
    expect(
      sbDefault.route.rules.some(
        (r) =>
          Array.isArray(r.inbound) &&
          r.inbound.includes('in-port-ai') &&
          Array.isArray(r.domain_suffix) &&
          r.domain_suffix.includes('bing.com.cn') &&
          r.outbound === 'direct',
      ),
    ).toBe(true);

    const sbNoQuic = JSON.parse(
      compileTemplate({
        target: 'singbox',
        mode: 'preview',
        ir: OPENCLASH_GENERAL_TEMPLATE_IR,
        nodes: aiNodes,
        queryOverrides: { blockQuic: false },
      }).content,
    ) as { route: { rules: Array<Record<string, unknown>> } };
    expect(sbNoQuic.route.rules.some((r) => r.protocol === 'quic')).toBe(false);

    // 5. Shadowrocket (.conf) aligns AI fallback healthCheck, .mrs AI text fallback, and QUIC toggle
    const srDefault = compileTemplate({
      target: 'shadowrocket-conf',
      mode: 'preview',
      ir: OPENCLASH_GENERAL_TEMPLATE_IR,
      nodes: aiNodes,
    });
    expect(srDefault.content).toContain('AI-台湾自动 = fallback,');
    expect(srDefault.content).toContain('url=https://cp.cloudflare.com/generate_204, interval=180');
    expect(srDefault.content).toContain('RULE-SET,https://ruleset.skk.moe/Clash/non_ip/ai.txt,AI');
    expect(srDefault.content).toContain('AND,((PROTOCOL,UDP),(DEST-PORT,443)),REJECT-NO-DROP');
    expect(srDefault.diagnostics.some((d) => d.code === 'CAPABILITY_DOWNGRADE')).toBe(false);

    const srNoQuic = compileTemplate({
      target: 'shadowrocket-conf',
      mode: 'preview',
      ir: OPENCLASH_GENERAL_TEMPLATE_IR,
      nodes: aiNodes,
      queryOverrides: { blockQuic: false },
    });
    expect(srNoQuic.content).not.toContain('AND,((PROTOCOL,UDP),(DEST-PORT,443)),REJECT-NO-DROP');

    // 6. Surge aligns fallback type, AI healthCheck, and QUIC toggle
    const surgeDefault = compileTemplate({
      target: 'surge',
      mode: 'preview',
      ir: OPENCLASH_GENERAL_TEMPLATE_IR,
      nodes: aiNodes,
    });
    expect(surgeDefault.content).toContain('AI-台湾自动 = fallback,');
    expect(surgeDefault.content).toContain(
      'url=https://cp.cloudflare.com/generate_204, interval=180',
    );
    expect(surgeDefault.content).toContain('AND,((PROTOCOL,UDP),(DEST-PORT,443)),REJECT-NO-DROP');

    const surgeNoQuic = compileTemplate({
      target: 'surge',
      mode: 'preview',
      ir: OPENCLASH_GENERAL_TEMPLATE_IR,
      nodes: aiNodes,
      queryOverrides: { blockQuic: false },
    });
    expect(surgeNoQuic.content).not.toContain(
      'AND,((PROTOCOL,UDP),(DEST-PORT,443)),REJECT-NO-DROP',
    );

    // 7. mihomo-js runtime sandbox: enforces low-rate <=0.5x, excludes 送中/2x/3x, prunes empty missing-region groups, and preserves find-process-mode on router
    const jsRouterOut = compileTemplate({
      target: 'mihomo-js',
      mode: 'preview',
      ir: OPENCLASH_GENERAL_TEMPLATE_IR,
      nodes: aiNodes,
      queryOverrides: { platform: 'router', multiPortPack: 'ai-scraper-dual' },
    });
    const runJs = new Function(`${jsRouterOut.content}
return main;`)() as (cfg: Record<string, unknown>) => {
      'find-process-mode'?: string;
      'proxy-groups': Array<{ name: string; proxies?: string[]; 'include-all'?: boolean }>;
      rules: string[];
      'sub-rules'?: Record<string, string[]>;
    };

    // Mock third-party subscription with NO TW/SG nodes, a 0.2x low-rate node, a 2x node, and a 送中 US node
    const jsResult = runJs({
      proxies: [
        { name: '🇺🇸 美国 01 0.2x | AI全', type: 'vless', server: 'u1.test', port: 443 },
        { name: '🇺🇸 美国 02 1x | AI全', type: 'vless', server: 'u2.test', port: 443 },
        { name: '🇺🇸 美国 03 2x | AI全', type: 'vless', server: 'u3.test', port: 443 },
        { name: '🇺🇸 美国 04 | 送中', type: 'vless', server: 'u4.test', port: 443 },
        { name: '🇯🇵 日本 01 | AI全', type: 'vless', server: 'j1.test', port: 443 },
      ],
    });
    expect(jsResult['find-process-mode']).toBe('off');

    // Every emitted group must be non-empty (TW/SG/HK groups pruned cleanly instead of crashing Mihomo)
    for (const g of jsResult['proxy-groups']) {
      expect(g.proxies && g.proxies.length > 0).toBe(true);
    }
    const groupNames = new Set(jsResult['proxy-groups'].map((g) => g.name));
    expect(groupNames.has('AI-美国自动')).toBe(true);
    expect(groupNames.has('AI-日本自动')).toBe(true);
    expect(groupNames.has('AI-台湾自动')).toBe(false);
    expect(groupNames.has('AI-狮城自动')).toBe(false);

    // AI group must not contain pruned group refs or 送中 nodes
    const jsAi = jsResult['proxy-groups'].find((g) => g.name === 'AI');
    expect(jsAi?.proxies).not.toContain('AI-台湾自动');
    expect(jsAi?.proxies).not.toContain('🇺🇸 美国 04 | 送中');

    // AI-美国自动 excludes 送中
    const jsAiUs = jsResult['proxy-groups'].find((g) => g.name === 'AI-美国自动');
    expect(jsAiUs?.proxies).not.toContain('🇺🇸 美国 04 | 送中');

    // 低倍省流 ONLY includes <=0.5x nodes (excludes 1x and 2x!)
    const jsLowRate = jsResult['proxy-groups'].find((g) => g.name === '低倍省流');
    expect(jsLowRate?.proxies).toEqual(['🇺🇸 美国 01 0.2x | AI全']);

    // 美国自动 (<=1.5x, minSurvivingNodes=2) excludes 2x node since >=2 <=1.5x nodes exist
    const jsAutoUs = jsResult['proxy-groups'].find((g) => g.name === '美国自动');
    expect(jsAutoUs?.proxies).not.toContain('🇺🇸 美国 03 2x | AI全');

    // Subscription with NO low-rate nodes prunes 低倍省流 cleanly (never stuffs 1x/2x nodes into it)
    const jsNoLowRate = runJs({
      proxies: [
        { name: '🇯🇵 日本 01 1x | AI全', type: 'vless', server: 'j1.test', port: 443 },
        { name: '🇯🇵 日本 02 2x | AI全', type: 'vless', server: 'j2.test', port: 443 },
      ],
    });
    expect(jsNoLowRate['proxy-groups'].some((g) => g.name === '低倍省流')).toBe(false);
    for (const g of jsNoLowRate['proxy-groups']) {
      expect(g.proxies && g.proxies.length > 0).toBe(true);
    }

    // Hybrid proxies + proxy-providers keeps include-all intact (does NOT strip provider nodes)
    // and appends 送中/CF拦 to exclude-filter for provider passthrough
    const jsHybrid = runJs({
      proxies: [{ name: '🇯🇵 自建 01', type: 'vless', server: 'self.test', port: 443 }],
      'proxy-providers': { sub: { type: 'http', url: 'https://example.com' } },
    });
    const hybridAiUs = jsHybrid['proxy-groups'].find((g) => g.name === 'AI-美国自动') as
      | { 'include-all'?: boolean; 'exclude-filter'?: string }
      | undefined;
    expect(hybridAiUs?.['include-all']).toBe(true);
    expect(hybridAiUs?.['exclude-filter']).toContain('送中');

    // Graceful risk relaxation in mihomo-js: when all US nodes carry 送中, AI-美国自动 relaxes instead of pruning to empty
    const jsRelaxed = runJs({
      proxies: [
        { name: '🇺🇸 美国 01 | 送中', type: 'vless', server: 'u1.test', port: 443 },
        { name: '🇺🇸 美国 02 | 送中', type: 'vless', server: 'u2.test', port: 443 },
      ],
    });
    const relaxedAiUs = jsRelaxed['proxy-groups'].find((g) => g.name === 'AI-美国自动');
    expect(relaxedAiUs?.proxies).toEqual(['🇺🇸 美国 01 | 送中', '🇺🇸 美国 02 | 送中']);

    // RE2 (?i) prefix in rawRegex still works in mihomo-js compileSafeRegex
    const re2Ir = structuredClone(OPENCLASH_GENERAL_TEMPLATE_IR);
    const re2Grp = re2Ir.groups.find((g) => g.id === 'ai-us');
    const re2Dyn = re2Grp?.members.find((m) => m.kind === 'dynamic');
    if (re2Dyn && re2Dyn.kind === 'dynamic') {
      re2Dyn.matcher.rawRegex = '(?i)special-us';
    }
    const re2Js = compileTemplate({
      target: 'mihomo-js',
      mode: 'preview',
      ir: re2Ir,
      nodes: [
        ...aiNodes,
        {
          id: 'n-special',
          name: '🇺🇸 special-us 01',
          protocol: 'vless',
          server: 'sp.test',
          port: 443,
          uuid: '55555555-5555-5555-5555-555555555555',
        },
      ],
    });
    const runRe2Js = new Function(`${re2Js.content}
return main;`)() as (cfg: Record<string, unknown>) => {
      'proxy-groups': Array<{ name: string; proxies?: string[] }>;
    };
    const re2Out = runRe2Js({
      proxies: [
        { name: '🇺🇸 special-us 01', type: 'vless', server: 'sp.test', port: 443 },
        { name: '🇺🇸 other-us 02', type: 'vless', server: 'ot.test', port: 443 },
      ],
    });
    const re2AiUs = re2Out['proxy-groups'].find((g) => g.name === 'AI-美国自动');
    expect(re2AiUs?.proxies).toEqual(['🇺🇸 special-us 01']);
  });

  it('keeps inline IP/CIDR no-resolve valid across shadowrocket-conf and rules-flat, aligns QUIC order & disabled rulesets across compilers/simulator', () => {
    const ir = structuredClone(OPENCLASH_GENERAL_TEMPLATE_IR);
    // Add an inline custom ruleset with IP-CIDR + no-resolve
    ir.ruleSets.unshift({
      id: 'custom-inline-cidr',
      name: '内联内网测试',
      category: 'custom',
      enabled: true,
      target: { kind: 'group', groupId: 'proxy' },
      noResolve: true,
      useLiveConverter: false,
      sources: {
        inlineRules: ['IP-CIDR,10.20.0.0/16,no-resolve', 'DOMAIN-SUFFIX,corp.example.com'],
      },
    });
    // Disable vpsdance-windsurf to verify secondary ports skip disabled rulesets everywhere
    const wsRs = ir.ruleSets.find((r) => r.id === 'vpsdance-windsurf');
    if (wsRs) wsRs.enabled = false;

    // 1. shadowrocket-conf & rules-flat relocate ,no-resolve AFTER target
    const srOut = compileTemplate({
      target: 'shadowrocket-conf',
      mode: 'preview',
      ir,
      nodes: SAMPLE_NODES,
    });
    expect(srOut.content).toContain('IP-CIDR,10.20.0.0/16,节点选择,no-resolve');
    expect(srOut.content).not.toContain('10.20.0.0/16,no-resolve,节点选择');

    const flatPlan = resolveTemplateGraph({ ir, nodes: SAMPLE_NODES, mode: 'preview' });
    const flatOn = compileRulesFlat(flatPlan);
    expect(flatOn.text).toContain('IP-CIDR,10.20.0.0/16,节点选择,no-resolve');
    expect(flatOn.text).not.toContain('10.20.0.0/16,no-resolve,节点选择');
    expect(flatOn.text).toContain('AND,((NETWORK,UDP),(DST-PORT,443)),REJECT-DROP');

    const flatOffPlan = resolveTemplateGraph({
      ir,
      nodes: SAMPLE_NODES,
      mode: 'preview',
      queryOverrides: { blockQuic: false },
    });
    expect(compileRulesFlat(flatOffPlan).text).not.toContain('DST-PORT,443');

    // 2. Sing-box places blockQuic AFTER top custom rules (so top rules can override QUIC)
    const sbDoc = JSON.parse(
      compileTemplate({
        target: 'singbox',
        mode: 'preview',
        ir,
        nodes: SAMPLE_NODES,
        queryOverrides: { multiPortPack: 'ai-scraper-dual' },
      }).content,
    ) as { route: { rules: Array<Record<string, unknown>> } };
    const idxGithub = sbDoc.route.rules.findIndex(
      (r) => !r.inbound && Array.isArray(r.domain) && r.domain.includes('api.github.com'),
    );
    const idxQuic = sbDoc.route.rules.findIndex((r) => !r.inbound && r.protocol === 'quic');
    expect(idxGithub).toBeGreaterThanOrEqual(0);
    expect(idxQuic).toBeGreaterThan(idxGithub);

    // 3. Disabled rulesets are omitted from secondary port 17890 in Mihomo, Sing-box, and ClientView
    const mihomoDual = compileTemplate({
      target: 'mihomo',
      mode: 'preview',
      ir,
      nodes: SAMPLE_NODES,
      queryOverrides: { multiPortPack: 'ai-scraper-dual' },
    });
    const mhDoc = yaml.parse(mihomoDual.content) as {
      'rule-providers': Record<string, unknown>;
      'sub-rules': Record<string, string[]>;
    };
    expect(mhDoc['rule-providers']['vpsdance-windsurf']).toBeUndefined();
    expect(
      (mhDoc['sub-rules']['sub-port-ai'] ?? []).some((l) => l.includes('vpsdance-windsurf')),
    ).toBe(false);
    const cv17890 = mihomoDual.clientView.ports.find((p) => p.port === 17890);
    expect(cv17890?.rules.some((r) => r.detail?.includes('vpsdance-windsurf'))).toBe(false);
    expect(
      cv17890?.rules.some((r) => r.detail?.includes('oc-ai') && r.detail?.includes('排除 1')),
    ).toBe(true);

    // 4. simulateRoute on port 17890 respects oc-ai excludedItems (bing.com.cn -> DIRECT) and skips disabled rulesets
    const dualIr = resolveTemplateGraph({
      ir,
      nodes: SAMPLE_NODES,
      mode: 'preview',
      queryOverrides: { multiPortPack: 'ai-scraper-dual' },
    }).ir;
    const simBing = simulateRoute({
      ir: dualIr,
      input: 'www.bing.com.cn',
      portId: 'ai',
      ruleSetContents: {
        'oc-ai': 'DOMAIN-SUFFIX,bing.com.cn\nDOMAIN-SUFFIX,openai.com',
        'vpsdance-windsurf': 'DOMAIN-SUFFIX,windsurf.com',
      },
    });
    expect(simBing.matchSource).toBe('ruleset-exclude');
    expect(simBing.targetId).toBe('DIRECT');

    const simDisabled = simulateRoute({
      ir: dualIr,
      input: 'app.windsurf.com',
      portId: 'ai',
      ruleSetContents: {
        'vpsdance-windsurf': 'DOMAIN-SUFFIX,windsurf.com',
      },
    });
    expect(simDisabled.ruleSetId).not.toBe('vpsdance-windsurf');
  });
});

describe('Wave 2A: Youko CN bypass rulesets, per-ruleset no-resolve, Surge LAN rule, YAML 1.1', () => {
  it('reuses youko-geosite-cn-domain / youko-geo-routing-asia-china-geoip for bypassLanAndCn secondary ports (Mihomo + Sing-box) without ,no-resolve', () => {
    const mihomoOut = compileTemplate({
      target: 'mihomo',
      mode: 'preview',
      ir: YOUKO_STANDARD_TEMPLATE_IR,
      nodes: SAMPLE_NODES,
      queryOverrides: { multiPortPack: 'ai-scraper-dual' },
    });
    const mihomoDoc = yaml.parse(mihomoOut.content) as {
      'sub-rules'?: Record<string, string[]>;
      'rule-providers': Record<string, unknown>;
    };
    const sub = mihomoDoc['sub-rules']?.['sub-port-ai'] ?? [];
    expect(mihomoDoc['rule-providers']['youko-geosite-cn-domain']).toBeDefined();
    // noResolve: false -> no ,no-resolve suffix (mirrors main-port behavior)
    expect(sub).toContain('RULE-SET,youko-geosite-cn-domain,DIRECT');
    expect(sub).toContain('RULE-SET,youko-geo-routing-asia-china-geoip,DIRECT');
    // stale IDs must never reappear
    expect(sub.some((l) => l.includes('youko-cn-domain') || l.includes('youko-cn-ip'))).toBe(false);
    // CN rule-sets resolved -> GEOSITE,CN fallback not needed
    expect(sub).not.toContain('GEOSITE,CN,DIRECT');

    const sbDoc = JSON.parse(
      compileTemplate({
        target: 'singbox',
        mode: 'preview',
        ir: YOUKO_STANDARD_TEMPLATE_IR,
        nodes: SAMPLE_NODES,
        queryOverrides: { multiPortPack: 'ai-scraper-dual' },
      }).content,
    ) as {
      route: { rules: Array<{ inbound?: string[]; rule_set?: string[]; outbound?: string }> };
    };
    const cnBypass = sbDoc.route.rules.find(
      (r) => r.inbound?.includes('in-port-ai') && r.rule_set?.includes('youko-geosite-cn-domain'),
    );
    expect(cnBypass?.outbound).toBe('direct');
    expect(cnBypass?.rule_set).toContain('youko-geo-routing-asia-china-geoip');
  });

  it('keeps secondary-port CN domain RULE-SET no-resolve consistent with each rule-set flag (main-port parity)', () => {
    // openclash-general: acl-china-domain has noResolve: true -> suffix kept, same as main port
    const ocDoc = yaml.parse(
      compileTemplate({
        target: 'mihomo',
        mode: 'preview',
        ir: OPENCLASH_GENERAL_TEMPLATE_IR,
        nodes: SAMPLE_NODES,
        queryOverrides: { multiPortPack: 'ai-scraper-dual' },
      }).content,
    ) as { rules: string[]; 'sub-rules'?: Record<string, string[]> };
    const ocSub = ocDoc['sub-rules']?.['sub-port-ai'] ?? [];
    expect(ocSub).toContain('RULE-SET,acl-china-domain,DIRECT,no-resolve');
    const ocMain = ocDoc.rules.find((l) => l.startsWith('RULE-SET,acl-china-domain,'));
    expect(ocMain?.endsWith(',no-resolve')).toBe(true);

    // sukka-minimal: skk-domestic (sukka default noResolve: true)
    const skkDoc = yaml.parse(
      compileTemplate({
        target: 'mihomo',
        mode: 'preview',
        ir: SUKKA_MINIMAL_TEMPLATE_IR,
        nodes: SAMPLE_NODES,
        queryOverrides: { multiPortPack: 'ai-scraper-dual' },
      }).content,
    ) as { 'sub-rules'?: Record<string, string[]> };
    expect(skkDoc['sub-rules']?.['sub-port-ai']).toContain(
      'RULE-SET,skk-domestic,DIRECT,no-resolve',
    );
  });

  it('surge: GEOIP,LAN,DIRECT,no-resolve precedes the QUIC reject rule exactly once, and survives blockQuic: false', () => {
    const surgeDefault = compileTemplate({
      target: 'surge',
      mode: 'preview',
      ir: YOUKO_STANDARD_TEMPLATE_IR,
      nodes: SAMPLE_NODES,
    });
    const lines = surgeDefault.content.split('\n');
    const lanIdx = lines.indexOf('GEOIP,LAN,DIRECT,no-resolve');
    const quicIdx = lines.indexOf('AND,((PROTOCOL,UDP),(DEST-PORT,443)),REJECT-NO-DROP');
    expect(lanIdx).toBeGreaterThan(-1);
    expect(quicIdx).toBeGreaterThan(lanIdx);
    expect(lines.filter((l) => l === 'GEOIP,LAN,DIRECT,no-resolve')).toHaveLength(1);
    // First-line LAN rule must not trigger local DNS resolution for overseas domains
    expect(lines.some((l) => l === 'GEOIP,LAN,DIRECT')).toBe(false);

    const surgeNoQuic = compileTemplate({
      target: 'surge',
      mode: 'preview',
      ir: YOUKO_STANDARD_TEMPLATE_IR,
      nodes: SAMPLE_NODES,
      queryOverrides: { blockQuic: false },
    });
    expect(surgeNoQuic.content).toContain('GEOIP,LAN,DIRECT,no-resolve');
    expect(surgeNoQuic.content).not.toContain('REJECT-NO-DROP');
  });

  it('skips disabled CN rule-sets on secondary ports: Sing-box falls back per candidates, Mihomo & simulator truncate at first enabled', () => {
    const ir = structuredClone(YOUKO_STANDARD_TEMPLATE_IR);
    const cnDomain = ir.ruleSets.find(
      (r) => r.id === 'youko-geosite-cn-domain' || r.catalogId === 'youko-geosite-cn-domain',
    );
    expect(cnDomain).toBeDefined();
    if (cnDomain) cnDomain.enabled = false;

    // 1. Sing-box: in-port-ai CN bypass must not reference the disabled rule-set;
    //    youko-china-domain has no singbox source -> domain side falls back to builtin geosite-cn
    const sbDoc = JSON.parse(
      compileTemplate({
        target: 'singbox',
        mode: 'preview',
        ir,
        nodes: SAMPLE_NODES,
        queryOverrides: { multiPortPack: 'ai-scraper-dual' },
      }).content,
    ) as {
      route: { rules: Array<{ inbound?: string[]; rule_set?: string[]; outbound?: string }> };
    };
    expect(
      sbDoc.route.rules.some(
        (r) =>
          r.inbound?.includes('in-port-ai') &&
          Array.isArray(r.rule_set) &&
          r.rule_set.includes('youko-geosite-cn-domain'),
      ),
    ).toBe(false);
    const cnBypass = sbDoc.route.rules.find(
      (r) =>
        r.inbound?.includes('in-port-ai') &&
        Array.isArray(r.rule_set) &&
        r.rule_set.includes('geosite-cn'),
    );
    expect(cnBypass?.outbound).toBe('direct');
    expect(cnBypass?.rule_set).toContain('youko-geo-routing-asia-china-geoip');

    // 2. Mihomo: skips the disabled rule-set and uses the next enabled candidate (three-end parity)
    const mhDoc = yaml.parse(
      compileTemplate({
        target: 'mihomo',
        mode: 'preview',
        ir,
        nodes: SAMPLE_NODES,
        queryOverrides: { multiPortPack: 'ai-scraper-dual' },
      }).content,
    ) as { 'sub-rules'?: Record<string, string[]> };
    const mhSub = mhDoc['sub-rules']?.['sub-port-ai'] ?? [];
    expect(mhSub.some((l) => l.includes('youko-geosite-cn-domain'))).toBe(false);
    expect(mhSub).toContain('RULE-SET,youko-china-domain,DIRECT');

    // 3. Simulator: truncates at the FIRST enabled candidate per list, never falls through
    //    to later candidates and never matches content of disabled rule-sets
    const dualIr = resolveTemplateGraph({
      ir,
      nodes: SAMPLE_NODES,
      mode: 'preview',
      queryOverrides: { multiPortPack: 'ai-scraper-dual' },
    }).ir;
    const contents = {
      // behavior: 'domain' rule-set text (bare domain lines, mirrors real upstream YAML payload)
      'youko-geosite-cn-domain': '+.disabled-cn.example',
      'youko-china-domain': '+.enabled-cn.example',
    };
    // Domain only present in the DISABLED rule-set content -> must NOT bypass
    const simDisabled = simulateRoute({
      ir: dualIr,
      input: 'portal.disabled-cn.example',
      portId: 'ai',
      ruleSetContents: contents,
    });
    expect(simDisabled.ruleSetId).toBeUndefined();
    expect(simDisabled.matchSource).not.toBe('port-bypass');

    // Domain in the first ENABLED candidate -> port-bypass via youko-china-domain
    const simEnabled = simulateRoute({
      ir: dualIr,
      input: 'cdn.enabled-cn.example',
      portId: 'ai',
      ruleSetContents: contents,
    });
    expect(simEnabled.matchSource).toBe('port-bypass');
    expect(simEnabled.ruleSetId).toBe('youko-china-domain');
  });

  it('mihomo YAML 1.1 quotes boolean-like string values (OpenClash Ruby Psych 4 compat)', () => {
    const out = compileTemplate({
      target: 'mihomo',
      mode: 'preview',
      ir: OPENCLASH_ROUTER_TEMPLATE_IR,
      nodes: SAMPLE_NODES,
      queryOverrides: { platform: 'router' },
    });
    expect(out.content).toContain('find-process-mode: "off"');
    // Round-trip: still parses back to the string 'off', not a boolean
    const doc = yaml.parse(out.content) as { 'find-process-mode'?: string };
    expect(doc['find-process-mode']).toBe('off');
  });

  it('redactCredentials scrubs nested pluginOpts secrets and transport Authorization headers', () => {
    const secretNode = {
      id: 'ss-plugin-1',
      name: 'HK ShadowTLS',
      protocol: 'ss' as const,
      server: 'ss.example.com',
      port: 443,
      cipher: 'aes-256-gcm',
      password: 'top-secret-ss-password',
      plugin: 'shadow-tls',
      pluginOpts: {
        host: 'example.com',
        password: 'plugin-secret-password',
        version: 3,
      },
      transport: {
        type: 'ws' as const,
        path: '/ws',
        headers: {
          Host: 'cdn.example.com',
          Authorization: 'Bearer super-secret-token',
        },
      },
      meta: { sourceId: 's1', sourceName: 'S1', isManual: false },
    };
    const out = compileTemplate({
      target: 'mihomo',
      mode: 'preview',
      ir: OPENCLASH_ROUTER_TEMPLATE_IR,
      nodes: [secretNode],
      redactCredentials: true,
    });
    expect(out.content).not.toContain('top-secret-ss-password');
    expect(out.content).not.toContain('plugin-secret-password');
    expect(out.content).not.toContain('super-secret-token');
    expect(out.content).toContain('<REDACTED>');
  });
});
