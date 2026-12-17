import type { NodeHealthDto, NodeHealthListResponse } from '@subdeck/shared';
import { describe, expect, it } from 'vitest';
import type { InspectNodesResponseDto } from '@/api/endpoints/v3.api';
import {
  applyProbeBatchToHealthCache,
  applyProbeBatchToInspectCache,
} from '../lib/merge-probe-stream';

function makeHealth(overrides: Partial<NodeHealthDto> = {}): NodeHealthDto {
  return {
    dedupKey: 'k1',
    alive: true,
    latencyMs: 120,
    uptimeScore: 95,
    exitIp: '1.2.3.4',
    exitRegion: 'US',
    cfStatus: 'ok_same',
    cfRegion: 'US',
    cnRedirect: false,
    ispType: 'residential',
    isNativeIp: true,
    fraudScore: 5,
    speedKbps: 20480,
    checks: {
      openai: { ok: true, badge: 'GPT⁺' },
      netflix: { ok: true, badge: 'NF' },
    },
    checkedAt: 1000,
    ...overrides,
  };
}

function makeCache(health: NodeHealthDto | null): NodeHealthListResponse {
  return {
    available: true,
    corePath: '/usr/local/bin/mihomo',
    scorecards: [],
    nodes: [
      {
        id: 'n1',
        dedupKey: 'k1',
        name: 'US-01',
        protocol: 'vless',
        server: 'us1.example.com',
        port: 443,
        sourceId: 's1',
        sourceName: '机场A',
        isManual: false,
        region: 'US',
        health,
      },
      {
        id: 'n2',
        dedupKey: 'k2',
        name: 'JP-01',
        protocol: 'vless',
        server: 'jp1.example.com',
        port: 443,
        sourceId: 's1',
        sourceName: '机场A',
        isManual: false,
        region: 'JP',
        health: null,
      },
    ],
  };
}

describe('applyProbeBatchToHealthCache', () => {
  it('Pass 1 alive preserves existing deep-probe badges, ISP, fraudScore, and speedKbps without flashing empty', () => {
    const prev = makeCache(makeHealth());
    const pass1Alive = makeHealth({
      alive: true,
      latencyMs: 88,
      uptimeScore: 100,
      exitIp: null,
      exitRegion: null,
      cfStatus: null,
      cfRegion: null,
      ispType: null,
      isNativeIp: null,
      fraudScore: null,
      speedKbps: null,
      checks: {},
      checkedAt: 2000,
    });

    const next = applyProbeBatchToHealthCache(prev, [{ type: 'liveness', result: pass1Alive }]);
    const h = next?.nodes[0]?.health;
    expect(h?.alive).toBe(true);
    expect(h?.latencyMs).toBe(88);
    expect(h?.checkedAt).toBe(2000);
    // 既有深度字段必须 100% 保留
    expect(h?.checks).toEqual({
      openai: { ok: true, badge: 'GPT⁺' },
      netflix: { ok: true, badge: 'NF' },
    });
    expect(h?.ispType).toBe('residential');
    expect(h?.isNativeIp).toBe(true);
    expect(h?.fraudScore).toBe(5);
    expect(h?.speedKbps).toBe(20480);
    expect(h?.exitIp).toBe('1.2.3.4');
    expect(h?.cfStatus).toBe('ok_same');
  });

  it('Pass 1 dead marks alive=false, clears stale unlock checks, and zeroes AI/streaming scorecard counts', () => {
    const prev = makeCache(makeHealth());
    const pass1Dead = makeHealth({
      alive: false,
      latencyMs: null,
      checks: {},
      checkedAt: 2500,
    });

    const next = applyProbeBatchToHealthCache(prev, [{ type: 'liveness', result: pass1Dead }]);
    const h = next?.nodes[0]?.health;
    expect(h?.alive).toBe(false);
    expect(h?.latencyMs).toBeNull();
    expect(h?.checks).toEqual({});
    expect(h?.checkedAt).toBe(2500);
    expect(next?.scorecards[0]?.aliveNodes).toBe(0);
    expect(next?.scorecards[0]?.aiUnlockedNodes).toBe(0);
    expect(next?.scorecards[0]?.streamingUnlockedNodes).toBe(0);
    expect(next?.scorecards[0]?.checkedNodes).toBe(1);
    expect(next?.scorecards[0]?.totalNodes).toBe(2);
  });

  it('Pass 2 progress replaces checks while preserving old speedKbps when result.speedKbps is null', () => {
    const prev = makeCache(makeHealth({ speedKbps: 16384 }));
    const pass2Result = makeHealth({
      latencyMs: 95,
      speedKbps: null,
      checks: {
        openai: { ok: true, badge: 'GPT⁺' },
        gemini: { ok: true, badge: 'GM' },
      },
      checkedAt: 3000,
    });

    const next = applyProbeBatchToHealthCache(prev, [{ type: 'progress', result: pass2Result }]);
    const h = next?.nodes[0]?.health;
    expect(h?.checks).toEqual(pass2Result.checks);
    expect(h?.speedKbps).toBe(16384);
    expect(h?.checkedAt).toBe(3000);
    expect(next?.scorecards[0]).toMatchObject({
      sourceId: 's1',
      totalNodes: 2,
      checkedNodes: 1,
      aliveNodes: 1,
      aiUnlockedNodes: 1,
      residentialNodes: 1,
      avgLatencyMs: 95,
    });
  });
});

describe('applyProbeBatchToInspectCache', () => {
  function makeInspectCache(health?: NodeHealthDto): InspectNodesResponseDto {
    return {
      items: [
        {
          id: 'n1',
          dedupKey: 'k1',
          name: 'US 01',
          originalName: 'US-01',
          status: 'available',
          protocol: 'vless',
          server: 'us1.example.com',
          port: 443,
          sourceId: 's1',
          sourceName: '机场A',
          isManual: false,
          region: 'US',
          multiplier: 1,
          health,
        },
      ],
      counts: { input: 1, available: 1, blocked: 0, filteredOut: 0, deduped: 0, matched: 1 },
      cleaningConfig: {
        stripInfoNodes: true,
        stripDeadNodes: true,
        dedupIp: true,
        maxRate: 0,
        regions: [],
        renameStyle: 'region_quality',
        preserveManualName: true,
      },
      poolMissingHealthCount: 0,
      diagnostics: [],
    };
  }

  it('merges Pass 1 liveness and Pass 2 progress frames into inspect items matched by dedupKey', () => {
    const initial = makeInspectCache(makeHealth({ latencyMs: 120, speedKbps: 20480 }));

    // Pass 1 alive updates latency without clearing deep probe badges
    const afterPass1 = applyProbeBatchToInspectCache(initial, [
      {
        type: 'liveness',
        result: makeHealth({
          latencyMs: 66,
          checks: {},
          ispType: null,
          speedKbps: null,
          checkedAt: 2000,
        }),
      },
    ]);
    expect(afterPass1?.items[0]?.health?.latencyMs).toBe(66);
    expect(afterPass1?.items[0]?.health?.checks.openai?.ok).toBe(true);
    expect(afterPass1?.items[0]?.health?.speedKbps).toBe(20480);

    // Pass 2 progress updates exitRegion and checks while preserving speedKbps when null
    const afterPass2 = applyProbeBatchToInspectCache(afterPass1, [
      {
        type: 'progress',
        result: makeHealth({
          latencyMs: 70,
          exitRegion: 'JP',
          speedKbps: null,
          checks: { openai: { ok: true, badge: 'GPT⁺' }, claude: { ok: true, badge: 'CL' } },
          checkedAt: 3000,
        }),
      },
    ]);
    expect(afterPass2?.items[0]?.region).toBe('JP');
    expect(afterPass2?.items[0]?.health?.checks.claude?.ok).toBe(true);
    expect(afterPass2?.items[0]?.health?.speedKbps).toBe(20480);
  });
});
