import vm from 'node:vm';
import { createDefaultTemplateIR, type NodeHealthDto, type ProxyNode } from '@subdeck/shared';
import { describe, expect, it } from 'vitest';
import yaml from 'yaml';
import {
  compileTemplate,
  computeNodeHealthKey,
  matchNodesWithHealth,
  runNodePipeline,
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
  const [n0, n1, n2] = NODES;
  if (!n0 || !n1 || !n2) throw new Error('Expected 3 fixture nodes');
  const map = new Map<string, NodeHealthDto>();
  map.set(computeNodeHealthKey(n0), {
    dedupKey: computeNodeHealthKey(n0),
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
  map.set(computeNodeHealthKey(n1), {
    dedupKey: computeNodeHealthKey(n1),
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
  map.set(computeNodeHealthKey(n2), {
    dedupKey: computeNodeHealthKey(n2),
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
    const sorted = sortNodesByQuality([...NODES], healthMap, {
      enabled: true,
      prioritizeResidential: true,
      preferredChecks: ['openai', 'claude'],
    });
    expect(sorted[0]?.id).toBe('n-golden');
    expect(sorted[1]?.id).toBe('n-hosting');
    expect(sorted[2]?.id).toBe('n-dead');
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
          qualitySort: {
            enabled: true,
            prioritizeResidential: true,
            preferredChecks: ['openai', 'claude'],
          },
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
    const doc = yaml.parse(compiled.content) as {
      'proxy-groups': Array<{ name: string; proxies: string[] }>;
    };
    const aiGroup = doc['proxy-groups'].find((g) => g.name === 'AI');
    if (!aiGroup) throw new Error('Expected AI group');
    // Golden residential node should be first and carry Scheme A clean badges (no superscript ⁺ or ms/fraud%)
    expect(aiGroup.proxies[0]).toContain('原生家宽');
    expect(aiGroup.proxies[0]).toContain('GPT');
    expect(aiGroup.proxies[0]).not.toContain('⁺');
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

    if (!ctx.main) throw new Error('Expected main() in mihomo-js');
    const out = ctx.main({
      proxies: [
        { name: 'Dead Node', type: 'vless', server: 'dead.example.com', port: 443 },
        { name: 'Host Node', type: 'vless', server: 'host.example.com', port: 443 },
        { name: 'Golden Node', type: 'vless', server: 'resi.example.com', port: 443 },
      ],
    }) as { proxies: Array<{ name: string; server: string }> };

    // Dead node filtered (2 alive remain), golden node sorted to index 0 with badges!
    expect(out.proxies).toHaveLength(2);
    expect(out.proxies[0]?.server).toBe('resi.example.com');
    expect(out.proxies[0]?.name).toContain('原生家宽');
    expect(out.proxies[0]?.name).toContain('GPT');
    expect(out.proxies[0]?.name).not.toContain('⁺');
  });

  it('preserves nominal flag/region on exit drift and dynamically includes all non-diagnostic plugin badges (P1-1)', () => {
    const hkNode: ProxyNode = {
      id: 'n-hk-drift',
      name: '🇭🇰 香港 IEPL 01',
      protocol: 'vless',
      server: 'hk-drift.example.com',
      port: 443,
      uuid: '00000000-0000-0000-0000-000000000099',
      meta: { sourceId: 's1', sourceName: '花云', isManual: false, detectedRegion: 'HK' },
    };
    const key = computeNodeHealthKey(hkNode);
    const healthMap = new Map<string, NodeHealthDto>([
      [
        key,
        {
          dedupKey: key,
          alive: true,
          latencyMs: 60,
          uptimeScore: 100,
          exitIp: '203.0.113.88',
          exitRegion: 'US',
          cfStatus: 'ok_same',
          cfRegion: 'US',
          cnRedirect: false,
          ispType: 'hosting',
          isNativeIp: false,
          fraudScore: 10,
          speedKbps: null,
          checks: {
            cf_trace: { ok: true, badge: 'CF:US' },
            cn_redirect: { ok: true, badge: 'NoCN' },
            copilot: { ok: true, badge: 'CP' },
            bahamut: { ok: true, badge: 'Baha' },
            tmdb: { ok: true, badge: 'Scrape' },
            custom_new_plugin: { ok: true, badge: 'NewSvc' },
          },
          checkedAt: Date.now(),
        },
      ],
    ]);

    const ir = createDefaultTemplateIR();
    ir.nodePipeline.rename.preset = 'clean_badges';
    ir.nodePipeline.rename.cleanBadges = {
      sourceLayout: 'flag_first',
      autoHideSingleSource: false,
      preserveManualName: true,
      showMultiplier: true,
      hideOneXMultiplier: true,
      extractLineTags: true,
      maxUnlockBadges: 6,
    };

    const res = runNodePipeline([hkNode], ir.nodePipeline, healthMap);
    const finalName = res.nodes[0]?.name ?? '';
    // Flag and region label must stay consistent (HK / 香港), never 🇭🇰 ...美国
    expect(finalName).toContain('🇭🇰');
    expect(finalName).toContain('香港 01');
    expect(finalName).not.toContain('美国');
    // Drift badge + dynamic plugins included; internal cf_trace / cn_redirect excluded
    expect(finalName).toContain('HK→US');
    expect(finalName).toContain('CP');
    expect(finalName).toContain('Baha');
    expect(finalName).toContain('TMDB');
    expect(finalName).toContain('NewSvc');
    expect(finalName).not.toContain('CF:US');
    expect(finalName).not.toContain('NoCN');
  });

  it('rejects unprobed nodes at strict relax levels when quality criteria exist (P1-3)', () => {
    const healthMap = makeHealthMap();
    const unprobedNode: ProxyNode = {
      id: 'n-unprobed-new',
      name: '🇯🇵 日本 04 新同步未测',
      protocol: 'vless',
      server: 'new.example.com',
      port: 443,
      uuid: '00000000-0000-0000-0000-000000000004',
      meta: { sourceId: 's1', sourceName: '花云', isManual: false, detectedRegion: 'JP' },
    };

    const strictRes = matchNodesWithHealth(
      [...NODES, unprobedNode],
      {
        includeAll: true,
        regions: [],
        excludeRegions: [],
        keywords: [],
        excludeKeywords: [],
        sourceIds: [],
        protocols: [],
        onlyAlive: true,
        requireChecks: ['openai'],
        minSurvivingNodes: 2,
      },
      healthMap,
    );
    expect(strictRes.degradedStep).toBe(0);
    expect(strictRes.nodes.map((n) => n.id)).toEqual(['n-hosting', 'n-golden']);
    expect(strictRes.nodes.some((n) => n.id === 'n-unprobed-new')).toBe(false);

    // When ONLY unprobed nodes exist alongside a non-empty healthMap, gracefully degrades to step 3
    const fallbackRes = matchNodesWithHealth(
      [unprobedNode],
      {
        includeAll: true,
        regions: [],
        excludeRegions: [],
        keywords: [],
        excludeKeywords: [],
        sourceIds: [],
        protocols: [],
        onlyAlive: true,
        requireChecks: ['openai'],
        minSurvivingNodes: 1,
      },
      healthMap,
    );
    expect(fallbackRes.degradedStep).toBe(3);
    expect(fallbackRes.nodes.map((n) => n.id)).toEqual(['n-unprobed-new']);
  });
});
