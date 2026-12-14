import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import yaml from 'yaml';
import {
  createDefaultTemplateIR,
  type NodeHealthDto,
  type ProxyNode,
} from '@subdeck/shared';
import {
  compileTemplate,
  computeNodeHealthKey,
  matchNodesWithHealth,
  sortNodesByQuality,
} from '../src/index';

const NODES: ProxyNode[] = [
  {
    id: 'n-dead',
    name: '🇯🇵 日本 01 离线',
    protocol: 'vless',
    server: 'dead.example.com',
    port: 443,
    uuid: '00000000-0000-0000-0000-000000000001',
    meta: { sourceId: 's1', sourceName: '花云', isManual: false, detectedRegion: 'JP' },
  },
  {
    id: 'n-hosting',
    name: '🇯🇵 日本 02 机房',
    protocol: 'vless',
    server: 'host.example.com',
    port: 443,
    uuid: '00000000-0000-0000-0000-000000000002',
    meta: { sourceId: 's1', sourceName: '花云', isManual: false, detectedRegion: 'JP' },
  },
  {
    id: 'n-golden',
    name: '🇯🇵 日本 03 黄金家宽',
    protocol: 'vless',
    server: 'resi.example.com',
    port: 443,
    uuid: '00000000-0000-0000-0000-000000000003',
    meta: { sourceId: 's1', sourceName: '花云', isManual: false, detectedRegion: 'JP' },
  },
];

function makeHealthMap(): Map<string, NodeHealthDto> {
  const now = Date.now();
  const map = new Map<string, NodeHealthDto>();
  map.set(computeNodeHealthKey(NODES[0]!), {
    dedupKey: computeNodeHealthKey(NODES[0]!),
    alive: false,
    latencyMs: null,
    uptimeScore: 0,
    exitIp: null,
    exitRegion: 'JP',
    cfStatus: 'blocked',
    cfRegion: null,
    cnRedirect: false,
    ispType: 'hosting',
    isNativeIp: false,
    fraudScore: 80,
    speedKbps: null,
    checks: {},
    checkedAt: now,
  });
  map.set(computeNodeHealthKey(NODES[1]!), {
    dedupKey: computeNodeHealthKey(NODES[1]!),
    alive: true,
    latencyMs: 180,
    uptimeScore: 95,
    exitIp: '203.0.113.10',
    exitRegion: 'JP',
    cfStatus: 'ok_same',
    cfRegion: 'JP',
    cnRedirect: false,
    ispType: 'hosting',
    isNativeIp: false,
    fraudScore: 45,
    speedKbps: null,
    checks: { openai: { ok: true, badge: 'GPT' } },
    checkedAt: now,
  });
  map.set(computeNodeHealthKey(NODES[2]!), {
    dedupKey: computeNodeHealthKey(NODES[2]!),
    alive: true,
    latencyMs: 55,
    uptimeScore: 100,
    exitIp: '203.0.113.20',
    exitRegion: 'JP',
    cfStatus: 'ok_same',
    cfRegion: 'JP',
    cnRedirect: false,
    ispType: 'residential',
    isNativeIp: true,
    fraudScore: 5,
    speedKbps: null,
    checks: {
      openai: { ok: true, badge: 'GPT⁺' },
      claude: { ok: true, badge: 'Claude' },
      netflix: { ok: true, badge: 'NF' },
    },
    checkedAt: now,
  });
  return map;
}

describe('Iteration 3: Quality Filtering, Graceful Degradation, Golden Sort & Mihomo-JS Inline Health', () => {
  it('gracefully degrades ISP/fraud constraints when strict match yields < minSurvivingNodes', () => {
    const healthMap = makeHealthMap();
    const res = matchNodesWithHealth(
      NODES,
      {
        includeAll: true,
        regions: [],
        excludeRegions: [],
        keywords: [],
        excludeKeywords: [],
        sourceIds: [],
        protocols: [],
        onlyAlive: true,
        ispTypes: ['residential'],
        requireAnyCheck: ['openai'],
        minSurvivingNodes: 2,
      },
      healthMap,
    );
    // Strict (step 0) matches only 1 (n-golden); Step 1 relaxes ispTypes so both alive OpenAI nodes survive!
    expect(res.degradedStep).toBe(1);
    expect(res.nodes.map((n) => n.id)).toEqual(['n-hosting', 'n-golden']);
  });

  it('floats golden residential AI nodes to the top when qualitySort.enabled is true', () => {
    const healthMap = makeHealthMap();
    const sorted = sortNodesByQuality([NODES[0]!, NODES[1]!, NODES[2]!], healthMap, {
      enabled: true,
      prioritizeResidential: true,
      preferredChecks: ['openai', 'claude'],
    });
    expect(sorted[0]!.id).toBe('n-golden');
    expect(sorted[1]!.id).toBe('n-hosting');
    expect(sorted[2]!.id).toBe('n-dead');
  });

  it('emits QUALITY_FILTER_DEGRADED diagnostic and golden-sorted Mihomo group + clean_badges unlock tags', () => {
    const healthMap = makeHealthMap();
    const ir = createDefaultTemplateIR({
      groups: [
        {
          id: 'ai',
          name: 'AI',
          type: 'select',
          hidden: false,
          dialer: null,
          foldWhenWeak: false,
          isFoldableRegionGroup: false,
          isFallbackOtherGroup: false,
          qualitySort: { enabled: true, prioritizeResidential: true, preferredChecks: ['openai', 'claude'] },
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
                onlyAlive: true,
                ispTypes: ['residential'],
                minSurvivingNodes: 2,
              },
            },
          ],
        },
      ],
    });
    ir.nodePipeline.rename.preset = 'clean_badges';

    const compiled = compileTemplate({
      ir,
      nodes: NODES,
      target: 'mihomo',
      mode: 'preview',
      nodeHealthMap: healthMap,
    });

    expect(compiled.diagnostics.some((d) => d.code === 'QUALITY_FILTER_DEGRADED')).toBe(true);
    const doc = yaml.parse(compiled.content) as { 'proxy-groups': Array<{ name: string; proxies: string[] }> };
    const aiGroup = doc['proxy-groups'].find((g) => g.name === 'AI')!;
    // Golden residential node should be first and carry clean badges (no ms/fraud%)
    expect(aiGroup.proxies[0]).toContain('家宽');
    expect(aiGroup.proxies[0]).toContain('GPT⁺');
    expect(aiGroup.proxies[0]).not.toContain('ms');
  });

  it('inlines compact quality dictionary in mihomo-js and sorts/filters client proxies in sandbox', () => {
    const healthMap = makeHealthMap();
    const ir = createDefaultTemplateIR({
      groups: [
        {
          id: 'proxy',
          name: 'Proxy',
          type: 'select',
          hidden: false,
          dialer: null,
          foldWhenWeak: false,
          isFoldableRegionGroup: false,
          isFallbackOtherGroup: false,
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
        },
      ],
    });
    ir.nodePipeline.rename.preset = 'clean_badges';

    const compiled = compileTemplate({
      ir,
      nodes: NODES,
      target: 'mihomo-js',
      mode: 'preview',
      nodeHealthMap: healthMap,
    });

    const ctx: { main?: (cfg: Record<string, unknown>) => Record<string, unknown> } = {};
    vm.createContext(ctx);
    vm.runInContext(compiled.content, ctx);

    const out = ctx.main!({
      proxies: [
        { name: 'Dead Node', type: 'vless', server: 'dead.example.com', port: 443 },
        { name: 'Host Node', type: 'vless', server: 'host.example.com', port: 443 },
        { name: 'Golden Node', type: 'vless', server: 'resi.example.com', port: 443 },
      ],
    }) as { proxies: Array<{ name: string; server: string }> };

    // Dead node filtered (2 alive remain), golden node sorted to index 0 with badges!
    expect(out.proxies).toHaveLength(2);
    expect(out.proxies[0]!.server).toBe('resi.example.com');
    expect(out.proxies[0]!.name).toContain('家宽');
    expect(out.proxies[0]!.name).toContain('GPT⁺');
  });
});
