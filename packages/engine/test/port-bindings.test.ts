import {
  OPENCLASH_GENERAL_TEMPLATE_IR,
  OPENCLASH_MULTIPORT_TEMPLATE_IR,
  type ProxyNode,
} from '@subdeck/shared';
import { describe, expect, it } from 'vitest';
import yaml from 'yaml';
import { compileTemplate } from '../src';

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
    const privateIdx = routeRules.findIndex((r) => r.ip_is_private === true);
    const aiCnIdx = routeRules.findIndex(
      (r) =>
        Array.isArray(r.inbound) && r.inbound.includes('in-port-ai') && r.outbound === 'direct',
    );
    expect(directIdx).toBeGreaterThan(-1);
    expect(directIdx).toBeLessThan(privateIdx);
    expect(aiCnIdx).toBeGreaterThan(privateIdx);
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
});
