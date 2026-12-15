import { computeNodeHealthKey } from '@subdeck/engine';
import type { NodeHealthDto, NodePipeline, ProxyNode, SourceSummaryDto } from '@subdeck/shared';
import { DEFAULT_NODE_PIPELINE } from '@subdeck/shared';
import { describe, expect, it } from 'vitest';
import { SANDBOX_SAMPLE_NODES } from './sandbox-samples';
import {
  buildHealthIndex,
  buildPipelineHealthMap,
  buildRealNodePool,
  computeSandboxView,
  describeNodeBadge,
  filterRenamedItems,
  type NodeHealthRow,
  resolveNodeHealthRow,
} from './sandbox-view';

function pipelineWith(
  overrides: Partial<NodePipeline['filters']> & Partial<NodePipeline['dedup']> = {},
): NodePipeline {
  return {
    ...DEFAULT_NODE_PIPELINE,
    filters: { ...DEFAULT_NODE_PIPELINE.filters, ...overrides },
    dedup: { ...DEFAULT_NODE_PIPELINE.dedup, enabled: true, ...overrides },
  } as NodePipeline;
}

function makeHealth(overrides: Partial<NodeHealthDto> = {}): NodeHealthDto {
  return {
    dedupKey: '',
    alive: true,
    latencyMs: 120,
    uptimeScore: 90,
    exitIp: '1.2.3.4',
    exitRegion: 'JP',
    cfStatus: null,
    cfRegion: null,
    cnRedirect: false,
    ispType: 'hosting',
    isNativeIp: null,
    fraudScore: null,
    speedKbps: null,
    checks: {},
    checkedAt: 1700000000000,
    ...overrides,
  };
}

function makeRow(
  overrides: Partial<NodeHealthRow> & { id: string; dedupKey: string },
): NodeHealthRow {
  return {
    name: overrides.id,
    protocol: 'vless',
    server: 'example.com',
    port: 443,
    sourceId: 'src1',
    sourceName: '花云',
    isManual: false,
    region: null,
    health: null,
    ...overrides,
  };
}

const fullNode: ProxyNode = {
  id: 'full_1',
  name: '花云 日本大阪 1x BGP',
  protocol: 'vless',
  server: 'jp2.example.com',
  port: 443,
  uuid: 'uuid-1',
  tls: { enabled: true },
  meta: { sourceId: 'huayun', sourceName: '花云', isManual: false },
};

describe('computeSandboxView 统计与对照', () => {
  it('示例节点：输入数=节点数，renamePreview 与最终保留一致', () => {
    const view = computeSandboxView(SANDBOX_SAMPLE_NODES, DEFAULT_NODE_PIPELINE);
    expect(view.stats.inputNodeCount).toBe(SANDBOX_SAMPLE_NODES.length);
    expect(view.stats.inputNodeCount).toBe(6);
    expect(view.renamePreview).toHaveLength(view.stats.finalCount);
    expect(view.renamedSamples).toBe(view.renamePreview);
    expect(view.badgesById.size).toBe(0);
  });

  it('excludeInfoNodes 开启时剔除信息节点，计数联动', () => {
    const pipeline = pipelineWith({ excludeInfoNodes: true });
    const view = computeSandboxView(SANDBOX_SAMPLE_NODES, pipeline);
    expect(view.stats.filteredOutCount).toBe(1);
    expect(view.stats.finalCount).toBe(view.stats.inputNodeCount - 1);
    expect(view.excludedNodes.map((e) => e.name)).toContain('剩余流量：88.5 GB');
  });

  it('完全相同的节点按 server_port_type_creds 去重', () => {
    const a: ProxyNode = { ...fullNode, id: 'a', name: 'A 原名' };
    const b: ProxyNode = { ...fullNode, id: 'b', name: 'B 副本' };
    const view = computeSandboxView([a, b], pipelineWith());
    expect(view.stats.inputNodeCount).toBe(2);
    expect(view.stats.dedupedCount).toBe(1);
    expect(view.stats.finalCount).toBe(1);
  });

  it('renameSampleLimit 只截断抽样，不改动完整 renamePreview', () => {
    const nodes: ProxyNode[] = [1, 2, 3, 4, 5].map((i) => ({
      ...fullNode,
      id: `n${i}`,
      server: `s${i}.example.com`,
      name: `节点 ${i}`,
    }));
    const view = computeSandboxView(nodes, DEFAULT_NODE_PIPELINE, undefined, {
      renameSampleLimit: 2,
    });
    expect(view.renamePreview).toHaveLength(5);
    expect(view.renamedSamples).toHaveLength(2);
    expect(view.renamedSamples[0]?.originalName).toBe('节点 1');
  });

  it('真实池 + healthMap：统计与徽章透传', () => {
    const nodes: ProxyNode[] = [fullNode];
    const index = buildHealthIndex([
      makeRow({ id: 'full_1', dedupKey: computeNodeHealthKey(fullNode), health: makeHealth() }),
    ]);
    const healthMap = buildPipelineHealthMap(nodes, index);
    const badges = new Map([['full_1', describeNodeBadge(index.byId.get('full_1'))]]);
    const view = computeSandboxView(nodes, DEFAULT_NODE_PIPELINE, healthMap, {
      renameSampleLimit: 8,
      badgesById: badges,
    });
    expect(view.stats.inputNodeCount).toBe(1);
    expect(view.badgesById.get('full_1')).toEqual({
      alive: true,
      latencyMs: 120,
      region: 'JP',
    });
  });
});

describe('healthMap 键对齐（computeNodeHealthKey 契约）', () => {
  it('凭据齐全节点：healthMap 键 = computeNodeHealthKey(node)', () => {
    const index = buildHealthIndex([
      makeRow({ id: 'full_1', dedupKey: computeNodeHealthKey(fullNode), health: makeHealth() }),
    ]);
    const map = buildPipelineHealthMap([fullNode], index);
    expect(map.has(computeNodeHealthKey(fullNode))).toBe(true);
    expect(map.get(computeNodeHealthKey(fullNode))?.alive).toBe(true);
  });

  it('redacted 节点凭据缺失：按 id 通道对齐体检行', () => {
    const { uuid: _uuid, tls: _tls, ...redacted } = fullNode;
    const row = makeRow({
      id: 'full_1',
      dedupKey: 'server-computed-key',
      health: makeHealth({ latencyMs: 200 }),
    });
    const index = buildHealthIndex([row]);
    expect(resolveNodeHealthRow(redacted, index)?.id).toBe('full_1');
    const map = buildPipelineHealthMap([redacted], index);
    expect(map.get(computeNodeHealthKey(redacted))?.latencyMs).toBe(200);
  });

  it('无任何匹配时不注入健康数据', () => {
    const index = buildHealthIndex([]);
    const map = buildPipelineHealthMap([fullNode], index);
    expect(map.size).toBe(0);
  });
});

describe('buildRealNodePool', () => {
  const sources = [
    {
      id: 'src1',
      name: '花云',
      enabled: true,
      prefixTag: null,
    },
    {
      id: 'src2',
      name: '已停用',
      enabled: false,
      prefixTag: null,
    },
  ];

  it('只聚合已启用订阅源的节点并补 meta', () => {
    const pool = buildRealNodePool({
      sources: sources as unknown as SourceSummaryDto[],
      sourceNodesBySource: {
        src1: [
          {
            id: 'r1',
            name: '花云 日本大阪 1x BGP',
            protocol: 'vless',
            server: 'jp2.example.com',
            port: 443,
            hasCredentials: false,
            meta: { sourceId: 'src1', sourceName: '花云', isManual: false, detectedRegion: 'JP' },
          },
        ],
      },
      manualNodes: [],
    });
    expect(pool).toHaveLength(1);
    expect(pool[0]?.meta).toMatchObject({
      sourceId: 'src1',
      sourceName: '花云',
      isManual: false,
      detectedRegion: 'JP',
    });
  });

  it('手动节点保留用户手写名并标记 isManual；config 缺失跳过；停用跳过', () => {
    const pool = buildRealNodePool({
      sources: [],
      sourceNodesBySource: {},
      manualNodes: [
        {
          id: 'm1',
          sourceId: null,
          name: 'My-Home-VPS-Tokyo',
          protocol: 'vless',
          server: 'home.example.com',
          port: 443,
          tags: [],
          enabled: true,
          sortOrder: 0,
          config: {
            id: 'm1',
            name: 'My-Home-VPS-Tokyo',
            protocol: 'vless',
            server: 'home.example.com',
            port: 443,
          },
          createdAt: 0,
          updatedAt: 0,
        },
        {
          id: 'm2',
          sourceId: null,
          name: '停用手动',
          protocol: 'ss',
          server: 'x.example.com',
          port: 8388,
          tags: [],
          enabled: false,
          sortOrder: 1,
          config: {
            id: 'm2',
            name: '停用手动',
            protocol: 'ss',
            server: 'x.example.com',
            port: 8388,
          },
          createdAt: 0,
          updatedAt: 0,
        },
        {
          id: 'm3',
          sourceId: null,
          name: '无 config',
          protocol: 'vless',
          server: 'y.example.com',
          port: 443,
          tags: [],
          enabled: true,
          sortOrder: 2,
          createdAt: 0,
          updatedAt: 0,
        },
      ],
    });
    expect(pool).toHaveLength(1);
    expect(pool[0]?.name).toBe('My-Home-VPS-Tokyo');
    expect(pool[0]?.meta).toMatchObject({ sourceId: 'manual', sourceName: '自建', isManual: true });
  });
});

describe('describeNodeBadge 徽章映射', () => {
  it('离线节点 alive=false', () => {
    const badge = describeNodeBadge(
      makeRow({ id: 'x', dedupKey: 'k', health: makeHealth({ alive: false, latencyMs: null }) }),
    );
    expect(badge).toEqual({ alive: false, latencyMs: null, region: 'JP' });
  });

  it('无体检数据时 alive=null（未体检）', () => {
    expect(describeNodeBadge(undefined)).toEqual({ alive: null, latencyMs: null, region: null });
    expect(describeNodeBadge(makeRow({ id: 'x', dedupKey: 'k', health: null }))).toEqual({
      alive: null,
      latencyMs: null,
      region: null,
    });
  });

  it('region 优先取行字段，缺失时回退体检 exitRegion', () => {
    const badge = describeNodeBadge(
      makeRow({
        id: 'x',
        dedupKey: 'k',
        region: null,
        health: makeHealth({ exitRegion: 'US' }),
      }),
    );
    expect(badge.region).toBe('US');
  });
});

describe('V2.3 Stage 3: 全量重命名对照、徽章计数与 filterRenamedItems', () => {
  it('超过 8 个节点时不截断 renamedItems 与 renamedSamples，并准确统计 badgeInjectedCount', () => {
    const nodes: ProxyNode[] = Array.from({ length: 12 }, (_, idx) => ({
      ...fullNode,
      id: `n-${idx + 1}`,
      server: `node-${idx + 1}.example.com`,
      name: `花云 日本 ${idx + 1}`,
    }));
    const index = buildHealthIndex([
      makeRow({ id: 'n-1', dedupKey: computeNodeHealthKey(nodes[0]!), health: makeHealth() }),
      makeRow({
        id: 'n-2',
        dedupKey: computeNodeHealthKey(nodes[1]!),
        health: makeHealth({ latencyMs: 66 }),
      }),
    ]);
    const healthMap = buildPipelineHealthMap(nodes, index);
    const badges = new Map(
      nodes.map((n) => [n.id, describeNodeBadge(resolveNodeHealthRow(n, index))]),
    );
    const view = computeSandboxView(nodes, DEFAULT_NODE_PIPELINE, healthMap, {
      badgesById: badges,
    });
    expect(view.renamedItems).toHaveLength(12);
    expect(view.renamedSamples).toHaveLength(12);
    expect(view.stats.badgeInjectedCount).toBe(2);
    expect(view.renamedItems[0]?.healthBadge?.alive).toBe(true);
    expect(view.renamedItems[5]?.healthBadge).toBeNull();
  });

  it('filterRenamedItems 支持 keyword / onlyChanged / onlyWithBadge 正交过滤', () => {
    const items = [
      {
        nodeId: '1',
        rawName: '🇯🇵 日本 01',
        finalName: '🇯🇵 日本 01',
        region: 'JP',
        sourceName: '花云',
        healthBadge: { alive: true, latencyMs: 50, region: 'JP' },
        changed: false,
      },
      {
        nodeId: '2',
        rawName: 'HongKong 01',
        finalName: '🇭🇰 香港 01',
        region: 'HK',
        sourceName: '机场B',
        healthBadge: null,
        changed: true,
      },
      {
        nodeId: '3',
        rawName: 'US 01',
        finalName: '🇺🇸 美国 01',
        region: 'US',
        sourceName: '花云',
        healthBadge: { alive: true, latencyMs: 120, region: 'US' },
        changed: true,
      },
    ];
    expect(
      filterRenamedItems(items, { keyword: '花云', onlyChanged: false, onlyWithBadge: false }).map(
        (i) => i.nodeId,
      ),
    ).toEqual(['1', '3']);
    expect(
      filterRenamedItems(items, { keyword: '', onlyChanged: true, onlyWithBadge: false }).map(
        (i) => i.nodeId,
      ),
    ).toEqual(['2', '3']);
    expect(
      filterRenamedItems(items, { keyword: '', onlyChanged: true, onlyWithBadge: true }).map(
        (i) => i.nodeId,
      ),
    ).toEqual(['3']);
  });
});
