import {
  DEFAULT_IN_PLACE_CLEANING_CONFIG,
  type NodeHealthDto,
  OPENCLASH_MULTIPORT_TEMPLATE_IR,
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

function makeNode(
  overrides: Partial<ProxyNode> & { id: string; name: string; server: string },
): ProxyNode {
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
  it('dedupIp deduplicates exitIp ONLY across different sources (preserving same-source multi-entry & picking faster cross-source) and never merges distinct unprobed/null-exitIp nodes', () => {
    // Same source (src-1) multi-entry sharing exitIp 1.2.3.4 -> MUST BOTH SURVIVE if alone,
    // or lose together when a faster cross-source (src-2) wins exitIp 1.2.3.4
    const sameSrcSlow = makeNode({
      id: 'same-1',
      name: 'HK BGP 01',
      server: 'hk-bgp.example.com',
      meta: { sourceId: 'src-1', sourceName: 'AirportA', isManual: false },
    });
    const sameSrcFast = makeNode({
      id: 'same-2',
      name: 'HK IEPL 02',
      server: 'hk-iepl.example.com',
      meta: { sourceId: 'src-1', sourceName: 'AirportA', isManual: false },
    });
    const otherSrcFaster = makeNode({
      id: 'other-fast',
      name: 'HK Fast',
      server: 'hk-other.example.com',
      meta: { sourceId: 'src-2', sourceName: 'AirportB', isManual: false },
    });
    // Same source (src-3) multi-entry alone on exitIp 5.6.7.8 -> BOTH survive!
    const soloEntry1 = makeNode({
      id: 'solo-1',
      name: 'TW BGP',
      server: 'tw-bgp.example.com',
      meta: { sourceId: 'src-3', sourceName: 'AirportC', isManual: false },
    });
    const soloEntry2 = makeNode({
      id: 'solo-2',
      name: 'TW IEPL',
      server: 'tw-iepl.example.com',
      meta: { sourceId: 'src-3', sourceName: 'AirportC', isManual: false },
    });
    const nNullExit = makeNode({ id: 'n3', name: 'JP 01', server: 'jp1.example.com' });
    const nUnprobed = makeNode({ id: 'n4', name: 'US 01', server: 'us1.example.com' });
    const nExactDup = makeNode({ id: 'n4-dup', name: 'US 01 dup', server: 'us1.example.com' });
    // Same server:port but DIFFERENT SNI -> MUST NOT collide as dedup_endpoint
    const nDiffSni = makeNode({
      id: 'n4-sni2',
      name: 'US 02 SNI',
      server: 'us1.example.com',
      tls: { enabled: true, serverName: 'other-sni.example.com' },
    });

    const healthMap = new Map<string, NodeHealthDto>([
      [
        computeNodeHealthKey(sameSrcSlow),
        makeHealth(sameSrcSlow, { exitIp: '1.2.3.4', latencyMs: 120 }),
      ],
      [
        computeNodeHealthKey(sameSrcFast),
        makeHealth(sameSrcFast, { exitIp: '1.2.3.4', latencyMs: 80 }),
      ],
      [
        computeNodeHealthKey(otherSrcFaster),
        makeHealth(otherSrcFaster, { exitIp: '1.2.3.4', latencyMs: 40 }),
      ],
      [
        computeNodeHealthKey(soloEntry1),
        makeHealth(soloEntry1, { exitIp: '5.6.7.8', latencyMs: 180 }),
      ],
      [
        computeNodeHealthKey(soloEntry2),
        makeHealth(soloEntry2, { exitIp: '5.6.7.8', latencyMs: 60 }),
      ],
      [computeNodeHealthKey(nNullExit), makeHealth(nNullExit, { exitIp: null })],
    ]);

    const res = runInPlaceCleaning(
      [
        sameSrcSlow,
        sameSrcFast,
        otherSrcFaster,
        soloEntry1,
        soloEntry2,
        nNullExit,
        nUnprobed,
        nExactDup,
        nDiffSni,
      ],
      { ...DEFAULT_IN_PLACE_CLEANING_CONFIG, dedupIp: true, renameStyle: 'raw' },
      healthMap,
    );

    expect(res.available.map((n) => n.id)).toEqual([
      'other-fast',
      'solo-1',
      'solo-2',
      'n3',
      'n4',
      'n4-sni2',
    ]);
    expect(res.dedupedCount).toBe(3);
    expect(
      res.blocked.some((b) => b.node.id === 'same-1' && b.reason === 'dedup_exit_ip:1.2.3.4'),
    ).toBe(true);
    expect(
      res.blocked.some((b) => b.node.id === 'same-2' && b.reason === 'dedup_exit_ip:1.2.3.4'),
    ).toBe(true);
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
    const infoNode = makeNode({
      id: 'info-1',
      name: '剩余流量：100GB',
      server: 'info.example.com',
    });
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

  it('does not falsely block multiplier-annotated real nodes (3x流量) or ISP/Premium nodes as info_node', () => {
    const infoNode = makeNode({
      id: 'info-1',
      name: '剩余流量：100GB',
      server: 'info.example.com',
    });
    const sg3x = makeNode({ id: 'sg-1', name: '🇸🇬SG高倍01 3x流量', server: 'sg1.example.com' });
    const twResi = makeNode({
      id: 'tw-1',
      name: '🇹🇼TW高倍家宽01 3x流量 IEPL',
      server: 'tw1.example.com',
    });
    const usIsp = makeNode({ id: 'us-1', name: '🇺🇸 美国 ISP 住宅 01', server: 'us1.example.com' });
    const res = runInPlaceCleaning([infoNode, sg3x, twResi, usIsp], {
      ...DEFAULT_IN_PLACE_CLEANING_CONFIG,
      stripInfoNodes: true,
      maxRate: 0,
      renameStyle: 'raw',
    });
    expect(res.available.map((n) => n.id)).toEqual(['sg-1', 'tw-1', 'us-1']);
    expect(res.blocked).toHaveLength(1);
    expect(res.blocked[0]?.node.id).toBe('info-1');
    expect(res.blocked[0]?.reason).toBe('info_node');
  });

  it('aligns mihomo-js override script with global cleaningConfig when cleaningSource is global', () => {
    const ir: TemplateIRv1 = {
      ...YOUKO_STANDARD_TEMPLATE_IR,
      nodePipeline: {
        ...YOUKO_STANDARD_TEMPLATE_IR.nodePipeline,
        filters: {
          ...YOUKO_STANDARD_TEMPLATE_IR.nodePipeline.filters,
          // Legacy template disables info-node stripping, while global cleaning enables it
          excludeInfoNodes: false,
        },
        rename: {
          ...YOUKO_STANDARD_TEMPLATE_IR.nodePipeline.rename,
          preset: 'clean_badges',
        },
      },
    };

    const nDead = makeNode({ id: 'dead', name: '🇯🇵 JP Dead', server: 'dead.example.com' });
    const nDup1 = makeNode({ id: 'dup1', name: '🇯🇵 JP 01', server: 'jp1.example.com' });
    const nDup2 = makeNode({ id: 'dup2', name: '🇯🇵 JP 02', server: 'jp2.example.com' });
    const nHighRate = makeNode({
      id: 'hi',
      name: '🇸🇬SG高倍01 3x流量',
      server: 'sg3x.example.com',
    });
    const nInfo = makeNode({ id: 'info', name: '剩余流量：100GB', server: 'info.example.com' });
    const nHk = makeNode({ id: 'hk', name: '🇭🇰 HK 01', server: 'hk1.example.com' });

    const healthMap = new Map<string, NodeHealthDto>([
      [computeNodeHealthKey(nDead), makeHealth(nDead, { alive: false, exitIp: '9.9.9.9' })],
      [
        computeNodeHealthKey(nDup1),
        makeHealth(nDup1, {
          alive: true,
          exitIp: '1.1.1.1',
          exitRegion: 'JP',
          ispType: 'residential',
          checks: { openai: { ok: true, badge: 'GPT⁺', detail: 'ok' } },
        }),
      ],
      [
        computeNodeHealthKey(nDup2),
        makeHealth(nDup2, { alive: true, exitIp: '1.1.1.1', exitRegion: 'JP' }),
      ],
      [
        computeNodeHealthKey(nHk),
        makeHealth(nHk, { alive: true, exitIp: '2.2.2.2', exitRegion: 'HK' }),
      ],
    ]);

    const compiled = compileTemplate({
      ir,
      nodes: [nDead, nDup1, nDup2, nHighRate, nInfo, nHk],
      target: 'mihomo-js',
      mode: 'preview',
      nodeHealthMap: healthMap,
      cleaningConfig: {
        ...DEFAULT_IN_PLACE_CLEANING_CONFIG,
        stripInfoNodes: true,
        stripDeadNodes: true,
        dedupIp: true,
        maxRate: 2,
        regions: ['JP', 'SG'],
        renameStyle: 'region_quality',
      },
    });

    expect(compiled.cleaningSource).toBe('global');
    expect(compiled.content).toContain('"cleaningSource": "global"');
    expect(compiled.content).toContain('"cleaningConfig"');
    expect(compiled.content).not.toContain('"nodePipeline"');

    const runner = new Function(`${compiled.content}\nreturn main;`);
    const mainFn = runner() as (cfg: Record<string, unknown>) => {
      proxies: Array<{ name: string; server: string }>;
    };

    const out = mainFn({
      proxies: [
        { name: '剩余流量：100GB', type: 'vless', server: 'info.example.com', port: 443 },
        { name: '🇸🇬SG高倍01 3x流量', type: 'vless', server: 'sg3x.example.com', port: 443 },
        { name: '🇭🇰 HK 01', type: 'vless', server: 'hk1.example.com', port: 443 },
        { name: '🇯🇵 JP Dead', type: 'vless', server: 'dead.example.com', port: 443 },
        { name: '🇯🇵 JP 01', type: 'vless', server: 'jp1.example.com', port: 443 },
        { name: '🇯🇵 JP 02', type: 'vless', server: 'jp2.example.com', port: 443 },
      ],
    });

    // info stripped, 3x > maxRate(2) stripped, HK outside regions(['JP','SG']) stripped,
    // dead stripped via healthIndex, JP 02 deduped by shared exitIp 1.1.1.1 -> only JP 01 survives with quality badges!
    expect(out.proxies).toHaveLength(1);
    expect(out.proxies[0]?.server).toBe('jp1.example.com');
    expect(out.proxies[0]?.name).toContain('家宽');
    expect(out.proxies[0]?.name).toContain('GPT');
    expect(out.proxies[0]?.name).not.toContain('⁺');

    // Minimal renameStyle must NOT append quality badges
    const minimalCompiled = compileTemplate({
      ir,
      nodes: [nDup1],
      target: 'mihomo-js',
      mode: 'preview',
      nodeHealthMap: healthMap,
      cleaningConfig: {
        ...DEFAULT_IN_PLACE_CLEANING_CONFIG,
        renameStyle: 'minimal',
      },
    });
    const minMain = new Function(`${minimalCompiled.content}\nreturn main;`)() as (
      cfg: Record<string, unknown>,
    ) => { proxies: Array<{ name: string }> };
    const minOut = minMain({
      proxies: [{ name: '🇯🇵   JP   01', type: 'vless', server: 'jp1.example.com', port: 443 }],
    });
    expect(minOut.proxies[0]?.name).toBe('🇯🇵 JP 01');
  });

  it('implements Scheme A AI全 aggregation, separate {IP属性}, 送中 risk visibility (without CF拦 in node name), and all 4 canonical rename styles', () => {
    const nUsAiAll = makeNode({
      id: 'us-ai-all',
      name: '美国 IEPL CN2 家宽 原生 0.5x',
      protocol: 'hysteria2',
      server: 'us-ai.example.com',
      port: 443,
      password: 'hy2',
      meta: { sourceId: 'src-a', sourceName: '赔钱机场', isManual: false, detectedRegion: 'US' },
    });
    const nSgPartial = makeNode({
      id: 'sg-partial',
      name: '新加坡 0.1x 原生家宽',
      protocol: 'ss',
      server: 'sg1.example.com',
      port: 8388,
      cipher: 'aes-256-gcm',
      password: 'ss',
      meta: { sourceId: 'src-a', sourceName: '赔钱机场', isManual: false, detectedRegion: 'SG' },
    });
    const nJpApiOnly = makeNode({
      id: 'jp-api-only',
      name: '日本 东京 1x 专线 优化 住宅',
      protocol: 'wireguard',
      server: 'jp-wg.example.com',
      port: 51820,
      wg: { privateKey: 'priv', publicKey: 'pub', ip: '10.0.0.2/32' },
      meta: { sourceId: 'src-b', sourceName: '花云', isManual: false, detectedRegion: 'JP' },
    });
    const nHkUnprobed = makeNode({
      id: 'hk-unprobed',
      name: '香港 家宽 原生 住宅 1x',
      protocol: 'anytls',
      server: 'hk-raw.example.com',
      port: 443,
      password: 'any',
      meta: { sourceId: 'src-b', sourceName: '花云', isManual: false, detectedRegion: 'HK' },
    });
    const nManual = makeNode({
      id: 'manual-us',
      name: '自建家宽 US',
      protocol: 'vless',
      server: 'home.example.com',
      port: 443,
      meta: { sourceId: 'manual', sourceName: 'Manual', isManual: true, detectedRegion: 'US' },
    });

    const healthMap = new Map<string, NodeHealthDto>([
      [
        computeNodeHealthKey(nUsAiAll),
        makeHealth(nUsAiAll, {
          exitRegion: 'US',
          ispType: 'residential',
          isNativeIp: true,
          checks: {
            openai: { ok: true, badge: 'GPT⁺' },
            claude: { ok: true, badge: 'Claude' },
            gemini: { ok: true, badge: 'GM' },
            copilot: { ok: true, badge: 'CP' },
            netflix: { ok: true, badge: 'NF' },
            disney: { ok: true, badge: 'D+' },
            youtube: { ok: true, badge: 'YT' },
            tiktok: { ok: true, badge: 'TK' },
            tmdb: { ok: true, badge: 'Scrape' },
          },
        }),
      ],
      [
        computeNodeHealthKey(nSgPartial),
        makeHealth(nSgPartial, {
          exitRegion: 'SG',
          ispType: 'hosting',
          isNativeIp: false,
          cnRedirect: true,
          cfStatus: 'blocked',
          checks: {
            openai: { ok: true, badge: 'GPT⁺' },
            claude: { ok: true, badge: 'Claude' },
            netflix: { ok: true, badge: 'NF*' },
          },
        }),
      ],
      [
        computeNodeHealthKey(nJpApiOnly),
        makeHealth(nJpApiOnly, {
          exitRegion: 'US',
          ispType: 'residential',
          isNativeIp: false,
          checks: {
            openai: { ok: true, badge: 'GPT', detail: 'API only' },
            gemini: { ok: true, badge: 'GM' },
            abema: { ok: true, badge: 'Abema' },
            dmm: { ok: true, badge: 'DMM' },
            x_twitter: { ok: true, badge: 'X' },
            tmdb: { ok: true, badge: 'Scrape' },
          },
        }),
      ],
      [
        computeNodeHealthKey(nManual),
        makeHealth(nManual, {
          exitRegion: 'US',
          ispType: 'hosting',
          isNativeIp: true,
          checks: {
            openai: { ok: true, badge: 'GPT⁺' },
            claude: { ok: true, badge: 'Claude' },
            gemini: { ok: true, badge: 'GM' },
          },
        }),
      ],
    ]);

    const nodes = [nUsAiAll, nSgPartial, nJpApiOnly, nHkUnprobed, nManual];

    // 1. standard (and legacy 'minimal' alias)
    const stdRes = runInPlaceCleaning(
      nodes,
      { ...DEFAULT_IN_PLACE_CLEANING_CONFIG, dedupIp: false, renameStyle: 'standard' },
      healthMap,
    );
    const minAliasRes = runInPlaceCleaning(
      nodes,
      { ...DEFAULT_IN_PLACE_CLEANING_CONFIG, dedupIp: false, renameStyle: 'minimal' },
      healthMap,
    );
    expect(stdRes.available.map((n) => n.name)).toEqual(minAliasRes.available.map((n) => n.name));
    expect(stdRes.available[0]?.name).toBe('🇺🇸 美国 01 [赔钱机场] 0.5x');
    expect(stdRes.available[1]?.name).toBe('🇸🇬 新加坡 01 [赔钱机场] 0.1x');
    expect(stdRes.available[2]?.name).toBe('🇯🇵 日本 01 [花云]');
    expect(stdRes.available[3]?.name).toBe('🇭🇰 香港 01 [花云]');
    // Manual node keeps handwritten name + leading flag, NO badges in standard
    expect(stdRes.available[4]?.name).toBe('🇺🇸 自建家宽 US');

    // 2. ai_focused (default, and legacy 'region_quality' alias)
    const aiRes = runInPlaceCleaning(
      nodes,
      { ...DEFAULT_IN_PLACE_CLEANING_CONFIG, dedupIp: false, renameStyle: 'ai_focused' },
      healthMap,
    );
    const rqAliasRes = runInPlaceCleaning(
      nodes,
      { ...DEFAULT_IN_PLACE_CLEANING_CONFIG, dedupIp: false, renameStyle: 'region_quality' },
      healthMap,
    );
    expect(aiRes.available.map((n) => n.name)).toEqual(rqAliasRes.available.map((n) => n.name));
    // Scheme A AI全 + 原生家宽; NO streaming badges (NF/D+/YT), NO CP, NO ⁺ superscript
    expect(aiRes.available[0]?.name).toBe('🇺🇸 美国 01 [赔钱机场] 0.5x | 原生家宽 AI全');
    // hosting + non-native omitted in ai_focused; GPT Claude + 送中 shown (CF拦 omitted from node name)
    expect(aiRes.available[1]?.name).toBe('🇸🇬 新加坡 01 [赔钱机场] 0.1x | GPT Claude 送中');
    // residential + non-native -> 家宽 (no ·广播); GPT-API omitted, drift omitted, streaming omitted
    expect(aiRes.available[2]?.name).toBe('🇯🇵 日本 01 [花云] | 家宽 GM');
    // Unprobed node: marketing words 家宽/原生/住宅 in raw name MUST NOT appear!
    expect(aiRes.available[3]?.name).toBe('🇭🇰 香港 01 [花云]');
    // Manual node with preserveManualName appends ` | {tail}` in ai_focused
    expect(aiRes.available[4]?.name).toBe('🇺🇸 自建家宽 US | 原生 AI全');

    // 3. geek_full
    const geekRes = runInPlaceCleaning(
      nodes,
      { ...DEFAULT_IN_PLACE_CLEANING_CONFIG, dedupIp: false, renameStyle: 'geek_full' },
      healthMap,
    );
    // [HY2], lineTags `IEPL CN2`, 原生家宽 + AI全 CP + 4 stream badges (NF D+ YT TK; TMDB is 5th -> capped), ipAttr NEVER truncated
    expect(geekRes.available[0]?.name).toBe(
      '🇺🇸 美国 01 [赔钱机场] [HY2] 0.5x | IEPL CN2 | 原生家宽 AI全 CP NF D+ YT TK',
    );
    // [SS], hosting + isNativeIp=false -> 广播, NF*, 送中 (CF拦 omitted from node name)
    expect(geekRes.available[1]?.name).toBe(
      '🇸🇬 新加坡 01 [赔钱机场] [SS] 0.1x | 广播 GPT Claude NF* 送中',
    );
    // [WG], lineTags `专线 优化`, 家宽·广播, GPT-API GM, 4 regional/scrape badges incl. TMDB, JP→US drift
    expect(geekRes.available[2]?.name).toBe(
      '🇯🇵 日本 01 [花云] [WG] | 专线 优化 | 家宽·广播 GPT-API GM Abema DMM X TMDB JP→US',
    );
    // [ANYTLS], unprobed node has no line-craft tags and no probed tail
    expect(geekRes.available[3]?.name).toBe('🇭🇰 香港 01 [花云] [ANYTLS]');
    // Manual node appends ` | {tail}` in geek_full
    expect(geekRes.available[4]?.name).toBe('🇺🇸 自建家宽 US | 原生 AI全');

    // 4. raw: preserves original names & disambiguates duplicates
    const dupNode = makeNode({
      id: 'dup-hk',
      name: '香港 家宽 原生 住宅 1x',
      protocol: 'vless',
      server: 'hk-raw-2.example.com',
      port: 443,
    });
    const rawRes = runInPlaceCleaning(
      [nHkUnprobed, dupNode],
      { ...DEFAULT_IN_PLACE_CLEANING_CONFIG, dedupIp: false, renameStyle: 'raw' },
      healthMap,
    );
    expect(rawRes.available[0]?.name).toBe('香港 家宽 原生 住宅 1x');
    expect(rawRes.available[1]?.name).toBe('香港 家宽 原生 住宅 1x 02');

    // 5. Business & mobile IP attributes
    const nBiz = makeNode({ id: 'biz', name: 'US Biz', server: 'biz.example.com' });
    const nMob = makeNode({ id: 'mob', name: 'US Mob', server: 'mob.example.com' });
    const extraHealth = new Map<string, NodeHealthDto>([
      [computeNodeHealthKey(nBiz), makeHealth(nBiz, { ispType: 'business', isNativeIp: true })],
      [computeNodeHealthKey(nMob), makeHealth(nMob, { ispType: 'mobile', isNativeIp: false })],
    ]);
    const attrRes = runInPlaceCleaning(
      [nBiz, nMob],
      { ...DEFAULT_IN_PLACE_CLEANING_CONFIG, dedupIp: false, renameStyle: 'ai_focused' },
      extraHealth,
    );
    expect(attrRes.available[0]?.name).toBe('🇺🇸 美国 01 | 原生商宽');
    expect(attrRes.available[1]?.name).toBe('🇺🇸 美国 02 | 移动');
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
    const idxExCn = doc.rules.findIndex((r) =>
      r.startsWith('DOMAIN-SUFFIX,blocked-cn.example.cn,'),
    );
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
