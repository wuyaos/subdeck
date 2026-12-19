import type { NodeHealthDto, NodeHealthListResponse, ProbeStreamEvent } from '@subdeck/shared';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import type { InspectNodesResponseDto } from '@/api/endpoints/v3.api';
import { invalidateNodePoolQueries, queryKeys } from '@/api/query-keys';
import {
  applyProbeBatchToHealthCache,
  applyProbeBatchToInspectCache,
  formatProbeDoneToast,
  phaseProgress,
} from '@/features/probes/lib/merge-probe-stream';
import { evaluatePoolChangeState, type PreviewNodeSummary } from '@/pages/outputs/pool-change-diff';

function makeHealth(overrides: Partial<NodeHealthDto> = {}): NodeHealthDto {
  return {
    dedupKey: 'vless|hk-edge.example.com|443',
    alive: true,
    latencyMs: 68,
    uptimeScore: 98,
    exitIp: '203.0.113.10',
    exitRegion: 'HK',
    cfStatus: 'ok_same',
    cfRegion: 'HK',
    cnRedirect: false,
    ispType: 'residential',
    isNativeIp: true,
    fraudScore: 12,
    speedKbps: 85_000,
    checks: {
      openai: { ok: true, badge: 'GPT', detail: 'ok', region: 'HK' },
      netflix: { ok: true, badge: 'NF', detail: 'full', region: 'HK' },
    },
    checkedAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe('Scene 1: 输出页节点池切换状态机 (evaluatePoolChangeState)', () => {
  const hk01: PreviewNodeSummary = { key: 'hk-1', name: 'HK 01', source: 'Airport HK' };
  const hk02: PreviewNodeSummary = { key: 'hk-2', name: 'HK 02', source: 'Airport HK' };
  const sharedSg: PreviewNodeSummary = { key: 'sg-shared', name: 'SG Shared', source: 'Manual' };
  const jp01: PreviewNodeSummary = { key: 'jp-1', name: 'JP 01', source: 'Airport JP' };
  const jp02: PreviewNodeSummary = { key: 'jp-2', name: 'JP 02', source: 'Airport JP' };

  it('样例 A：正常切换（HK 池 → JP 池，含交集、新增与移除节点）', () => {
    const state = evaluatePoolChangeState({
      beforeNodes: [hk01, hk02, sharedSg],
      afterNodes: [sharedSg, jp01, jp02],
      beforeError: null,
      afterError: null,
      isFetching: false,
    });

    expect(state.busy).toBe(false);
    expect(state.canConfirm).toBe(true);
    expect(state.degradedBefore).toBe(false);
    expect(state.fatalErrorMessage).toBeNull();
    expect(state.beforeErrorMessage).toBeNull();
    expect(state.before).toEqual([hk01, hk02, sharedSg]);
    expect(state.after).toEqual([sharedSg, jp01, jp02]);
    expect(state.added).toEqual([jp01, jp02]);
    expect(state.removed).toEqual([hk01, hk02]);
  });

  it('样例 B：切换至合法空池（afterNodes: []，必须允许确认切换）', () => {
    const state = evaluatePoolChangeState({
      beforeNodes: [hk01, sharedSg],
      afterNodes: [],
      beforeError: null,
      afterError: null,
      isFetching: false,
    });

    expect(state.busy).toBe(false);
    expect(state.canConfirm).toBe(true);
    expect(state.degradedBefore).toBe(false);
    expect(state.fatalErrorMessage).toBeNull();
    expect(state.after).toEqual([]);
    expect(state.added).toEqual([]);
    expect(state.removed).toEqual([hk01, sharedSg]);
  });

  it('样例 C：悬空旧池恢复（beforeError: 404 节点池不存在，目标池 200 返回节点）', () => {
    const state = evaluatePoolChangeState({
      beforeNodes: undefined,
      afterNodes: [jp01, jp02],
      beforeError: new Error('404 节点池不存在'),
      afterError: null,
      isFetching: false,
    });

    expect(state.busy).toBe(false);
    expect(state.degradedBefore).toBe(true);
    expect(state.canConfirm).toBe(true);
    expect(state.fatalErrorMessage).toBeNull();
    expect(state.beforeErrorMessage).toBe('404 节点池不存在');
    expect(state.before).toEqual([]);
    expect(state.after).toEqual([jp01, jp02]);
    expect(state.added).toEqual([jp01, jp02]);
    expect(state.removed).toEqual([]);
  });

  it('样例 D：目标池预览失败（afterError → 必须 canConfirm: false 且透出真实错误）', () => {
    const state = evaluatePoolChangeState({
      beforeNodes: [hk01],
      afterNodes: undefined,
      beforeError: null,
      afterError: new Error('404 目标节点池不存在'),
      isFetching: false,
    });

    expect(state.busy).toBe(false);
    expect(state.canConfirm).toBe(false);
    expect(state.degradedBefore).toBe(false);
    expect(state.fatalErrorMessage).toBe('404 目标节点池不存在');
    expect(state.beforeErrorMessage).toBeNull();

    const bothFailed = evaluatePoolChangeState({
      beforeNodes: undefined,
      afterNodes: undefined,
      beforeError: new Error('旧池 404'),
      afterError: '目标池 500 内部错误',
      isFetching: false,
    });
    expect(bothFailed.canConfirm).toBe(false);
    expect(bothFailed.fatalErrorMessage).toBe('目标池 500 内部错误');
    expect(bothFailed.beforeErrorMessage).toBe('旧池 404');
  });

  it('样例 E：服务端返回 200 但缺 previewNodes → 必须 canConfirm: false 并显式报错', () => {
    const state = evaluatePoolChangeState({
      beforeNodes: [hk01],
      afterNodes: undefined,
      beforeError: null,
      afterError: null,
      isFetching: false,
    });

    expect(state.busy).toBe(false);
    expect(state.canConfirm).toBe(false);
    expect(state.degradedBefore).toBe(false);
    expect(state.fatalErrorMessage).toContain('缺少节点清单');
    expect(state.added).toEqual([]);
    expect(state.removed).toEqual([]);
  });

  it('样例 F：加载中态（isFetching: true → 禁用确认）', () => {
    const state = evaluatePoolChangeState({
      beforeNodes: [hk01],
      afterNodes: [jp01],
      beforeError: null,
      afterError: null,
      isFetching: true,
    });

    expect(state.busy).toBe(true);
    expect(state.canConfirm).toBe(false);
    expect(state.degradedBefore).toBe(false);
    expect(state.fatalErrorMessage).toBeNull();
    expect(state.beforeErrorMessage).toBeNull();
    expect(state.before).toEqual([]);
    expect(state.after).toEqual([]);
  });
});

describe('Scene 2: 两阶段体检进度、流式缓存合并与收尾提示', () => {
  it('样例 G：Pass 1 连接测活 → Pass 2 深度检测切分、越界钳位与 0 存活边界', () => {
    expect(
      phaseProgress({ type: 'start', phase: 1, completed: 5, total: 100, aliveCount: 0 }),
    ).toEqual({
      phase: 1,
      completed: 0,
      total: 100,
      alive: 0,
      current: undefined,
    });

    expect(
      phaseProgress({
        type: 'liveness',
        phase: 1,
        completed: 48,
        total: 100,
        aliveCount: 39,
        nodeName: 'HK 01',
      }),
    ).toEqual({
      phase: 1,
      completed: 48,
      total: 100,
      alive: 39,
      current: 'HK 01',
    });

    // Pass 1 上界钳位
    expect(phaseProgress({ phase: 1, completed: 140, total: 100, aliveCount: 95 })).toMatchObject({
      phase: 1,
      completed: 100,
      total: 100,
      alive: 95,
    });

    // Pass 2 启动帧重置为 0
    expect(
      phaseProgress({ type: 'start', phase: 2, completed: 100, total: 100, aliveTotal: 64 }),
    ).toEqual({
      phase: 2,
      completed: 0,
      total: 64,
      alive: 64,
      current: undefined,
    });

    // Pass 2 正常进度：从累计 completed 扣除 Pass 1 的 total
    expect(
      phaseProgress({
        type: 'progress',
        phase: 2,
        completed: 132,
        total: 100,
        aliveTotal: 64,
        nodeName: 'JP 02',
      }),
    ).toEqual({
      phase: 2,
      completed: 32,
      total: 64,
      alive: 64,
      current: 'JP 02',
    });

    // Pass 2 下界与上界越界钳位
    expect(phaseProgress({ phase: 2, completed: 80, total: 100, aliveTotal: 64 })).toMatchObject({
      phase: 2,
      completed: 0,
      total: 64,
    });
    expect(phaseProgress({ phase: 2, completed: 240, total: 100, aliveTotal: 64 })).toMatchObject({
      phase: 2,
      completed: 64,
      total: 64,
    });

    // 0 存活边界
    expect(phaseProgress({ phase: 2, completed: 100, total: 100, aliveTotal: 0 })).toEqual({
      phase: 2,
      completed: 0,
      total: 0,
      alive: 0,
      current: undefined,
    });
  });

  it('样例 H：显式中止且触发脏写保护 → 返回 warn 且文案明确提示未写入数据库', () => {
    const ev: ProbeStreamEvent = {
      type: 'done',
      aborted: true,
      skippedDirtyWrite: true,
      total: 15,
      written: 0,
    };
    const toast = formatProbeDoneToast(ev);

    expect(toast).not.toBeNull();
    expect(toast?.level).toBe('warn');
    expect(toast?.title).toBe('已停止检测');
    expect(toast?.detail).toContain('未写入数据库');
    expect(toast?.detail).toContain('10%');
  });

  it('样例 I：显式中止部分落库（written: 4, total: 10）与 0 落库（written: 0）提示区分', () => {
    const partialToast = formatProbeDoneToast({
      type: 'done',
      aborted: true,
      skippedDirtyWrite: false,
      total: 10,
      written: 4,
    });
    expect(partialToast).toEqual({
      level: 'success',
      title: '已停止检测',
      detail: '已保留 4 条结果',
    });

    const zeroToast = formatProbeDoneToast({
      type: 'done',
      aborted: true,
      skippedDirtyWrite: false,
      total: 10,
      written: 0,
    });
    expect(zeroToast).toEqual({
      level: 'info',
      title: '已停止检测',
      detail: '尚未产出可落库的检测结果',
    });

    // 非中止正常完成与脏写保护对照
    expect(
      formatProbeDoneToast({
        type: 'done',
        alive: 9,
        total: 10,
        skippedDirtyWrite: false,
      }),
    ).toEqual({
      level: 'success',
      title: '节点体检完成',
      detail: '存活 9/10',
    });
  });

  it('样例 J：Pass 1 测活保留历史深度徽章与测速值；Pass 2 无测速保留历史测速、有新结果覆盖出口地区与解锁徽章', () => {
    const dedupKey = 'vless|hk-edge.example.com|443';
    const initialHealth = makeHealth({
      dedupKey,
      latencyMs: 68,
      exitRegion: 'HK',
      ispType: 'residential',
      speedKbps: 85_000,
      checks: {
        openai: { ok: true, badge: 'GPT', detail: 'ok', region: 'HK' },
        netflix: { ok: true, badge: 'NF', detail: 'full', region: 'HK' },
      },
      checkedAt: 1_700_000_000_000,
    });

    const healthCache: NodeHealthListResponse = {
      available: true,
      corePath: '/usr/local/bin/mihomo',
      nodes: [
        {
          id: 'node-1',
          dedupKey,
          name: 'HK Edge 01',
          sourceId: 'src-hk',
          sourceName: 'Airport HK',
          isManual: false,
          protocol: 'vless',
          server: 'hk-edge.example.com',
          port: 443,
          region: 'HK',
          health: initialHealth,
        },
      ],
      scorecards: [],
    };

    const inspectCache: InspectNodesResponseDto = {
      items: [
        {
          id: 'node-1',
          dedupKey,
          name: 'HK Edge 01',
          originalName: 'HK Edge 01',
          status: 'available',
          sourceId: 'src-hk',
          sourceName: 'Airport HK',
          isManual: false,
          protocol: 'vless',
          server: 'hk-edge.example.com',
          port: 443,
          region: 'HK',
          health: initialHealth,
        },
      ],
      counts: {
        input: 1,
        available: 1,
        blocked: 0,
        filteredOut: 0,
        deduped: 0,
        matched: 1,
      },
      cleaningConfig: {
        regions: [],
        preserveManualName: true,
        stripInfoNodes: true,
        stripDeadNodes: false,
        dedupIp: true,
        maxRate: 0,
        renameStyle: 'ai_focused',
      },
      poolMissingHealthCount: 0,
      diagnostics: [],
    };

    // Step 1: Pass 1 测活存活帧（不含深度字段与测速值）
    const pass1Patch = {
      type: 'liveness' as const,
      result: makeHealth({
        dedupKey,
        alive: true,
        latencyMs: 42,
        exitIp: null,
        exitRegion: null,
        ispType: null,
        isNativeIp: null,
        fraudScore: null,
        speedKbps: null,
        checks: {},
        checkedAt: 1_700_000_100_000,
      }),
    };

    const healthAfterPass1 = applyProbeBatchToHealthCache(healthCache, [pass1Patch]);
    const inspectAfterPass1 = applyProbeBatchToInspectCache(inspectCache, [pass1Patch]);

    expect(healthAfterPass1?.nodes[0]?.health).toMatchObject({
      alive: true,
      latencyMs: 42,
      checkedAt: 1_700_000_100_000,
      exitRegion: 'HK',
      ispType: 'residential',
      speedKbps: 85_000,
      checks: initialHealth.checks,
    });
    expect(healthAfterPass1?.scorecards[0]).toMatchObject({
      sourceId: 'src-hk',
      aliveNodes: 1,
      aiUnlockedNodes: 1,
      streamingUnlockedNodes: 1,
      residentialNodes: 1,
      avgLatencyMs: 42,
    });
    expect(inspectAfterPass1?.items[0]?.health).toMatchObject({
      alive: true,
      latencyMs: 42,
      speedKbps: 85_000,
      exitRegion: 'HK',
      checks: initialHealth.checks,
    });

    // Step 2: Pass 2 深度检测未开启测速（speedKbps: null），但出口地区漂移至 SG 且解锁徽章更新
    const pass2NoSpeedPatch = {
      type: 'progress' as const,
      result: makeHealth({
        dedupKey,
        alive: true,
        latencyMs: 55,
        exitIp: '198.51.100.22',
        exitRegion: 'SG',
        cfRegion: 'SG',
        ispType: 'hosting',
        isNativeIp: false,
        fraudScore: 28,
        speedKbps: null,
        checks: {
          openai: { ok: false, badge: 'GPT', detail: 'blocked', region: 'SG' },
          claude: { ok: true, badge: 'Claude', detail: 'ok', region: 'SG' },
          netflix: { ok: false, badge: 'NF', detail: 'originals', region: 'SG' },
        },
        checkedAt: 1_700_000_200_000,
      }),
    };

    const healthAfterPass2NoSpeed = applyProbeBatchToHealthCache(healthAfterPass1, [
      pass2NoSpeedPatch,
    ]);
    const inspectAfterPass2NoSpeed = applyProbeBatchToInspectCache(inspectAfterPass1, [
      pass2NoSpeedPatch,
    ]);

    expect(healthAfterPass2NoSpeed?.nodes[0]?.region).toBe('SG');
    expect(healthAfterPass2NoSpeed?.nodes[0]?.health).toMatchObject({
      exitRegion: 'SG',
      ispType: 'hosting',
      speedKbps: 85_000, // 保留历史测速值
      checks: {
        openai: { ok: false, badge: 'GPT', detail: 'blocked', region: 'SG' },
        claude: { ok: true, badge: 'Claude', detail: 'ok', region: 'SG' },
        netflix: { ok: false, badge: 'NF', detail: 'originals', region: 'SG' },
      },
    });
    expect(healthAfterPass2NoSpeed?.scorecards[0]).toMatchObject({
      aliveNodes: 1,
      aiUnlockedNodes: 1, // claude.ok 为 true
      streamingUnlockedNodes: 0, // netflix 失效
      residentialNodes: 0, // ispType 变为 hosting
      avgLatencyMs: 55,
    });
    expect(inspectAfterPass2NoSpeed?.items[0]?.region).toBe('SG');
    expect(inspectAfterPass2NoSpeed?.items[0]?.health?.speedKbps).toBe(85_000);
    expect(inspectAfterPass2NoSpeed?.items[0]?.health?.checks.claude?.ok).toBe(true);

    // Step 3: Pass 2 开启测速返回新值（speedKbps: 142_000），覆盖历史测速与出口地区
    const pass2WithSpeedPatch = {
      type: 'progress' as const,
      result: makeHealth({
        dedupKey,
        alive: true,
        latencyMs: 39,
        exitRegion: 'JP',
        speedKbps: 142_000,
        checks: {
          openai: { ok: true, badge: 'GPT', detail: 'ok', region: 'JP' },
          disney: { ok: true, badge: 'D+', detail: 'ok', region: 'JP' },
        },
        checkedAt: 1_700_000_300_000,
      }),
    };

    const healthAfterPass2Speed = applyProbeBatchToHealthCache(healthAfterPass2NoSpeed, [
      pass2WithSpeedPatch,
    ]);
    const inspectAfterPass2Speed = applyProbeBatchToInspectCache(inspectAfterPass2NoSpeed, [
      pass2WithSpeedPatch,
    ]);

    expect(healthAfterPass2Speed?.nodes[0]?.region).toBe('JP');
    expect(healthAfterPass2Speed?.nodes[0]?.health?.speedKbps).toBe(142_000);
    expect(healthAfterPass2Speed?.nodes[0]?.health?.checks.disney?.ok).toBe(true);
    expect(healthAfterPass2Speed?.scorecards[0]?.streamingUnlockedNodes).toBe(1);
    expect(inspectAfterPass2Speed?.items[0]?.region).toBe('JP');
    expect(inspectAfterPass2Speed?.items[0]?.health?.speedKbps).toBe(142_000);
  });
});

describe('Scene 3: 跨页缓存失效 (invalidateNodePoolQueries)', () => {
  it('样例 K：一次性失效全部 7 个缓存前缀（含新增的 output-live-preview），不影响无关缓存', () => {
    const calledKeys: Array<readonly unknown[]> = [];
    invalidateNodePoolQueries({
      invalidateQueries: ({ queryKey }) => {
        calledKeys.push(queryKey);
      },
    });

    expect(calledKeys).toHaveLength(7);
    expect(calledKeys).toEqual([
      ['sources'],
      ['source-nodes'],
      ['manual-nodes'],
      ['probe-health'],
      ['template-client-view'],
      ['node-pools'],
      ['output-live-preview'],
    ]);

    // 通过真实 TanStack QueryClient 验证前缀匹配失效语义
    const qc = new QueryClient();
    const targetKeys: Array<readonly unknown[]> = [
      queryKeys.sources.all(),
      queryKeys.sources.nodes('src-hk'),
      queryKeys.manualNodes.all(),
      queryKeys.probes.health(),
      ['template-client-view', 'tpl-1', 'mihomo', 'all'],
      queryKeys.pools.all(),
      queryKeys.pools.inspect({ poolId: 'pool-hk' }),
      ['output-live-preview', 'profile-1', 'tpl-1', 'pool-hk'],
      ['output-live-preview', 'compare', 'profile-1', 'tpl-1', 'pool-jp'],
    ];
    const unrelatedKey = queryKeys.system.settings();

    for (const key of targetKeys) {
      qc.setQueryData(key, { ok: true });
    }
    qc.setQueryData(unrelatedKey, { ok: true });

    invalidateNodePoolQueries(qc);

    for (const key of targetKeys) {
      expect(qc.getQueryState(key)?.isInvalidated).toBe(true);
    }
    expect(qc.getQueryState(unrelatedKey)?.isInvalidated).toBe(false);
    qc.clear();
  });
});
