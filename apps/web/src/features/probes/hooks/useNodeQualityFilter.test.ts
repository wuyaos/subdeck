import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTER_CRITERIA, filterNodes, type NodeQualityRow } from './useNodeQualityFilter';

let seq = 0;
function makeRow(over: Partial<NodeQualityRow> = {}): NodeQualityRow {
  seq += 1;
  return {
    id: `n${seq}`,
    dedupKey: `d${seq}`,
    name: `节点 ${seq}`,
    protocol: 'ss',
    server: `10.0.0.${seq}`,
    port: 443,
    sourceId: 's1',
    sourceName: '来源 A',
    isManual: false,
    region: 'HK',
    health: null,
    ...over,
  } as NodeQualityRow;
}

type Health = NonNullable<NodeQualityRow['health']>;

function makeHealth(over: Partial<Health> = {}): Health {
  return {
    dedupKey: 'd',
    alive: true,
    latencyMs: null,
    uptimeScore: 100,
    exitIp: '1.2.3.4',
    exitRegion: 'HK',
    cfStatus: 'ok_same',
    cfRegion: 'HKG',
    cnRedirect: false,
    ispType: 'hosting',
    isNativeIp: false,
    fraudScore: null,
    speedKbps: null,
    checks: {},
    checkedAt: 0,
    ...over,
  } as Health;
}

describe('filterNodes', () => {
  it('搜索覆盖节点名 / 来源名 / 服务器（大小写不敏感）', () => {
    const rows = [
      makeRow({ id: 'a', name: 'Tokyo-01', server: '1.1.1.1', sourceName: '机场 X' }),
      makeRow({ id: 'b', name: 'HK-01', server: '2.2.2.2', sourceName: '机场 Y' }),
    ];
    expect(
      filterNodes(rows, { ...DEFAULT_FILTER_CRITERIA, search: 'tokyo' }).map((r) => r.id),
    ).toEqual(['a']);
    expect(
      filterNodes(rows, { ...DEFAULT_FILTER_CRITERIA, search: '机场 y' }).map((r) => r.id),
    ).toEqual(['b']);
    expect(
      filterNodes(rows, { ...DEFAULT_FILTER_CRITERIA, search: '2.2.2' }).map((r) => r.id),
    ).toEqual(['b']);
  });

  it('地区筛选大小写不敏感，仅存活/家宽生效', () => {
    const rows = [
      makeRow({ id: 'a', region: 'hk', health: makeHealth({ alive: true }) }),
      makeRow({ id: 'b', region: 'US', health: makeHealth({ alive: false }) }),
      makeRow({ id: 'c', region: 'HK', health: makeHealth({ ispType: 'residential' }) }),
    ];
    expect(
      filterNodes(rows, { ...DEFAULT_FILTER_CRITERIA, regionFilter: 'HK' }).map((r) => r.id),
    ).toEqual(['a', 'c']);
    expect(
      filterNodes(rows, { ...DEFAULT_FILTER_CRITERIA, onlyAlive: true }).map((r) => r.id),
    ).toEqual(['a', 'c']);
    expect(
      filterNodes(rows, { ...DEFAULT_FILTER_CRITERIA, onlyResidential: true }).map((r) => r.id),
    ).toEqual(['c']);
  });

  it('徽章筛选：CF_DRIFT 看 cfStatus，插件项看 checks.ok', () => {
    const rows = [
      makeRow({ id: 'a', health: makeHealth({ cfStatus: 'ok_drift' }) }),
      makeRow({ id: 'b', health: makeHealth({ cfStatus: 'ok_same' }) }),
      makeRow({
        id: 'c',
        health: makeHealth({ checks: { openai: { ok: true, badge: 'GPT⁺' } } }),
      }),
    ];
    expect(
      filterNodes(rows, { ...DEFAULT_FILTER_CRITERIA, badgeFilter: 'CF_DRIFT' }).map((r) => r.id),
    ).toEqual(['a']);
    expect(
      filterNodes(rows, { ...DEFAULT_FILTER_CRITERIA, badgeFilter: 'openai' }).map((r) => r.id),
    ).toEqual(['c']);
  });

  it('过滤 × 排序集成：latency_asc 且离线/无数据置底', () => {
    const rows = [
      makeRow({ id: 'off', health: makeHealth({ alive: false, latencyMs: 5 }) }),
      makeRow({ id: 'slow', health: makeHealth({ latencyMs: 120 }) }),
      makeRow({ id: 'fast', health: makeHealth({ latencyMs: 40 }) }),
      makeRow({ id: 'nodata', health: makeHealth({ latencyMs: null }) }),
    ];
    const sorted = filterNodes(rows, { ...DEFAULT_FILTER_CRITERIA, sortMode: 'latency_asc' });
    expect(sorted.map((r) => r.id)).toEqual(['fast', 'slow', 'off', 'nodata']);
  });

  it('sourceId 筛选与地区/仅存活/仅家宽条件正交组合', () => {
    const rows = [
      makeRow({
        id: 's1-hk-res',
        sourceId: 's1',
        region: 'HK',
        health: makeHealth({ alive: true, ispType: 'residential' }),
      }),
      makeRow({
        id: 's1-us-host',
        sourceId: 's1',
        region: 'US',
        health: makeHealth({ alive: true, ispType: 'hosting' }),
      }),
      makeRow({
        id: 's2-hk-res',
        sourceId: 's2',
        region: 'HK',
        health: makeHealth({ alive: true, ispType: 'residential' }),
      }),
      makeRow({
        id: 's2-hk-dead',
        sourceId: 's2',
        region: 'HK',
        health: makeHealth({ alive: false, ispType: 'residential' }),
      }),
    ];
    expect(
      filterNodes(rows, { ...DEFAULT_FILTER_CRITERIA, sourceId: 's1' }).map((r) => r.id),
    ).toEqual(['s1-hk-res', 's1-us-host']);
    expect(
      filterNodes(rows, {
        ...DEFAULT_FILTER_CRITERIA,
        sourceId: 's2',
        regionFilter: 'HK',
        onlyAlive: true,
        onlyResidential: true,
      }).map((r) => r.id),
    ).toEqual(['s2-hk-res']);
  });
});
