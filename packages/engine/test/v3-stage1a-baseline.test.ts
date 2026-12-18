import {
  BUILTIN_TEMPLATES,
  DUSTINWIN_BINARY_TEMPLATE_IR,
  InPlaceCleaningConfigSchema,
  METACUBEX_MODERN_TEMPLATE_IR,
  OPENCLASH_MULTIPORT_TEMPLATE_IR,
  type ProxyNode,
  StoredMcpConfigSchema,
  SUKKA_MINIMAL_TEMPLATE_IR,
} from '@subdeck/shared';
import { sha256Hex } from '@subdeck/shared/crypto';
import { describe, expect, it } from 'vitest';
import yaml from 'yaml';
import { compileTemplate } from '../src/index';

function fixedNodes(): ProxyNode[] {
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
      id: 'n-jp-1',
      name: '日本 01',
      protocol: 'trojan',
      server: 'jp1.example.com',
      port: 443,
      password: 'pw-jp',
      tls: { enabled: true, serverName: 'jp1.example.com' },
      meta: { sourceId: 's1', sourceName: 'Airport1', isManual: false },
    },
    {
      id: 'n-us-1',
      name: '美国 01',
      protocol: 'ss',
      server: 'us1.example.com',
      port: 8388,
      cipher: 'aes-256-gcm',
      password: 'pw-us',
      meta: { sourceId: 's1', sourceName: 'Airport1', isManual: false },
    },
    {
      id: 'n-manual-1',
      name: '自建家宽 US',
      protocol: 'vless',
      server: 'home.example.com',
      port: 443,
      uuid: '22222222-2222-2222-2222-222222222222',
      tls: { enabled: true, serverName: 'home.example.com' },
      meta: { sourceId: 'manual', sourceName: 'Manual', isManual: true },
    },
  ];
}

describe('V3 Stage 1A: deterministic baseline compilation & schema defaults', () => {
  it('validates default InPlaceCleaningConfig and StoredMcpConfig contracts', () => {
    expect(InPlaceCleaningConfigSchema.parse({})).toEqual({
      stripInfoNodes: true,
      stripDeadNodes: true,
      dedupIp: true,
      maxRate: 0,
      regions: [],
      renameStyle: 'ai_focused',
      preserveManualName: true,
    });
    expect(StoredMcpConfigSchema.parse({})).toEqual({
      enabled: false,
      tokenHash: null,
      tokenPrefix: null,
      writeNodesAndPools: false,
      writeStrategies: false,
      writeOutputsAndSys: false,
      autoSnapshotOnWrite: true,
    });
  });

  it('produces byte-identical compilation outputs across all 10 built-in presets and core targets', async () => {
    const nodes = fixedNodes();
    const targets = ['mihomo', 'singbox', 'mihomo-js', 'shadowrocket'] as const;
    const presetKeys = BUILTIN_TEMPLATES.map((p) => p.presetKey);

    expect(BUILTIN_TEMPLATES).toHaveLength(10);
    expect(presetKeys).toContain('metacubex-modern');
    expect(presetKeys).toContain('dustinwin-binary');
    expect(presetKeys).toContain('sukka-minimal');

    for (const preset of BUILTIN_TEMPLATES) {
      for (const target of targets) {
        const first = compileTemplate({ ir: preset.ir, nodes, target, mode: 'preview' });
        const second = compileTemplate({ ir: preset.ir, nodes, target, mode: 'preview' });
        expect(first.content.length).toBeGreaterThan(0);
        expect(await sha256Hex(first.content)).toBe(await sha256Hex(second.content));
        if (target === 'shadowrocket') {
          expect(first.content).not.toContain('[General]');
          expect(first.content).toContain('vless://');
        }
      }
    }
  });

  it('preserves Tier 1->5 group ordering and compiles ai-us/ai-jp as fallback groups', () => {
    // Provide >=2 nodes per region so threshold folding keeps all regional & AI groups visible
    const richNodes: ProxyNode[] = [
      ...fixedNodes(),
      {
        id: 'n-hk-2',
        name: '香港 02',
        protocol: 'vless',
        server: 'hk2.example.com',
        port: 443,
        uuid: '33333333-3333-3333-3333-333333333333',
        meta: { sourceId: 's1', sourceName: 'Airport1', isManual: false },
      },
      {
        id: 'n-jp-2',
        name: '日本 02',
        protocol: 'trojan',
        server: 'jp2.example.com',
        port: 443,
        password: 'pw-jp2',
        meta: { sourceId: 's1', sourceName: 'Airport1', isManual: false },
      },
      {
        id: 'n-us-2',
        name: '美国 02',
        protocol: 'ss',
        server: 'us2.example.com',
        port: 8388,
        cipher: 'aes-256-gcm',
        password: 'pw-us2',
        meta: { sourceId: 's1', sourceName: 'Airport1', isManual: false },
      },
    ];

    for (const presetIr of [
      METACUBEX_MODERN_TEMPLATE_IR,
      DUSTINWIN_BINARY_TEMPLATE_IR,
      SUKKA_MINIMAL_TEMPLATE_IR,
      OPENCLASH_MULTIPORT_TEMPLATE_IR,
    ]) {
      const res = compileTemplate({
        ir: presetIr,
        nodes: richNodes,
        target: 'mihomo',
        mode: 'preview',
      });
      const doc = yaml.parse(res.content) as {
        'proxy-groups': Array<{ name: string; type: string }>;
      };
      const groups = doc['proxy-groups'];
      const findIdx = (needle: string) => groups.findIndex((g) => g.name.includes(needle));

      const idxProxy = findIdx('节点选择');
      const idxAuto = findIdx('自动选择');
      const idxManual = findIdx('手动选择');
      const idxAi = groups.findIndex((g) => g.name === '🤖 AI' || g.name === 'AI');
      const idxAiUs = findIdx('AI-美国自动');
      const idxAiJp = findIdx('AI-日本自动');
      const idxAutoHk = findIdx('香港自动');
      const idxFinal = findIdx('Final兜底');

      // Tier 1 -> Tier 2 -> Tier 3 -> Tier 4 strict ordering
      expect(idxProxy).toBe(0);
      expect(idxAuto).toBeGreaterThan(idxProxy);
      expect(idxManual).toBeGreaterThan(idxAuto);
      expect(idxAi).toBeGreaterThan(idxManual);
      expect(idxAiUs).toBeGreaterThan(idxAi);
      expect(idxAiJp).toBeGreaterThan(idxAiUs);
      expect(idxAutoHk).toBeGreaterThan(idxAiJp);
      expect(idxFinal).toBeGreaterThan(idxAutoHk);

      // ai-us and ai-jp MUST compile as Mihomo `fallback`
      expect(groups[idxAiUs]?.type).toBe('fallback');
      expect(groups[idxAiJp]?.type).toBe('fallback');

      // Tier 5 port groups (when present) MUST appear after Tier 4
      if (presetIr === OPENCLASH_MULTIPORT_TEMPLATE_IR) {
        const idxPortAi = findIdx('17890-AI');
        const idxPort27890 = findIdx('27890纯代理');
        expect(idxPortAi).toBeGreaterThan(idxFinal);
        expect(idxPort27890).toBeGreaterThan(idxPortAi);
      }
    }
  });
});
