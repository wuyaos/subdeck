import { describe, expect, it } from 'vitest';
import type { NodeQualityRow } from '../hooks/useNodeQualityFilter';
import {
  NODE_QUALITY_SORT_OPTIONS,
  type NodeQualitySortMode,
  sortNodeQualityRows,
} from './node-quality-sort';

function mkRow(
  id: string,
  health?: Partial<NonNullable<NodeQualityRow['health']>> | null,
): NodeQualityRow {
  return {
    id,
    dedupKey: id,
    name: `node-${id}`,
    protocol: 'ss',
    server: '1.2.3.4',
    port: 443,
    sourceId: 's1',
    sourceName: 'src',
    isManual: false,
    region: null,
    health:
      health === undefined
        ? null
        : health === null
          ? null
          : {
              dedupKey: id,
              alive: true,
              latencyMs: null,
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
              checkedAt: 0,
              ...health,
            },
  };
}

const OFFLINE = { alive: false } as const;

describe('NODE_QUALITY_SORT_OPTIONS', () => {
  it('exposes exactly the five required modes', () => {
    expect(NODE_QUALITY_SORT_OPTIONS.map((o) => o.value)).toEqual([
      'default',
      'latency_asc',
      'risk_asc',
      'unlocks_desc',
      'bandwidth_desc',
    ]);
  });
});

describe('sortNodeQualityRows', () => {
  it('default mode returns a shallow copy in original order', () => {
    const rows = [mkRow('b', { latencyMs: 200 }), mkRow('a', { latencyMs: 50 })];
    const sorted = sortNodeQualityRows(rows, 'default');
    expect(sorted.map((r) => r.id)).toEqual(['b', 'a']);
    expect(sorted).not.toBe(rows);
  });

  it('sorts latency ascending and sinks offline / missing-data rows to the bottom', () => {
    const rows = [
      mkRow('off', OFFLINE),
      mkRow('nulled', { latencyMs: null }),
      mkRow('noHealth'),
      mkRow('slow', { latencyMs: 300 }),
      mkRow('fast', { latencyMs: 40 }),
      mkRow('mid', { latencyMs: 120 }),
    ];
    expect(sortNodeQualityRows(rows, 'latency_asc').map((r) => r.id)).toEqual([
      'fast',
      'mid',
      'slow',
      'off',
      'nulled',
      'noHealth',
    ]);
  });

  it('sorts fraud score ascending with bottom rows kept last', () => {
    const rows = [
      mkRow('r70', { fraudScore: 70 }),
      mkRow('nulled', { fraudScore: null }),
      mkRow('r10', { fraudScore: 10 }),
      mkRow('off', OFFLINE),
      mkRow('r40', { fraudScore: 40 }),
    ];
    expect(sortNodeQualityRows(rows, 'risk_asc').map((r) => r.id)).toEqual([
      'r10',
      'r40',
      'r70',
      'nulled',
      'off',
    ]);
  });

  it('counts unlocked checks for unlocks_desc; zero-check alive rows rank lowest among data', () => {
    const rows = [
      mkRow('two', { checks: { a: { ok: true, badge: 'A' }, b: { ok: true, badge: 'B' } } }),
      mkRow('zero', {}),
      mkRow('off', OFFLINE),
      mkRow('three', {
        checks: {
          a: { ok: true, badge: 'A' },
          b: { ok: true, badge: 'B' },
          c: { ok: false, badge: 'C' },
          d: { ok: true, badge: 'D' },
        },
      }),
      mkRow('noHealth'),
    ];
    expect(sortNodeQualityRows(rows, 'unlocks_desc').map((r) => r.id)).toEqual([
      'three',
      'two',
      'zero',
      'off',
      'noHealth',
    ]);
  });

  it('sorts bandwidth descending', () => {
    const rows = [
      mkRow('slow', { speedKbps: 512 }),
      mkRow('nulled', { speedKbps: null }),
      mkRow('fast', { speedKbps: 4096 }),
      mkRow('off', OFFLINE),
      mkRow('mid', { speedKbps: 2048 }),
    ];
    expect(sortNodeQualityRows(rows, 'bandwidth_desc').map((r) => r.id)).toEqual([
      'fast',
      'mid',
      'slow',
      'nulled',
      'off',
    ]);
  });

  it('keeps original relative order for ties and bottom rows (stability)', () => {
    const rows = [
      mkRow('x1', { latencyMs: 100 }),
      mkRow('b1', OFFLINE),
      mkRow('x2', { latencyMs: 100 }),
      mkRow('b2', { latencyMs: null }),
      mkRow('x3', { latencyMs: 100 }),
    ];
    expect(sortNodeQualityRows(rows, 'latency_asc').map((r) => r.id)).toEqual([
      'x1',
      'x2',
      'x3',
      'b1',
      'b2',
    ]);
  });

  it('never mutates the input array', () => {
    const rows = [mkRow('b', { latencyMs: 200 }), mkRow('a', { latencyMs: 50 })];
    const snapshot = rows.map((r) => r.id);
    sortNodeQualityRows(rows, 'latency_asc');
    expect(rows.map((r) => r.id)).toEqual(snapshot);
  });

  it('covers every mode option with a smoke assertion', () => {
    const rows = [mkRow('a', { latencyMs: 10 }), mkRow('b', { latencyMs: 5 })];
    for (const { value } of NODE_QUALITY_SORT_OPTIONS) {
      expect(() => sortNodeQualityRows(rows, value as NodeQualitySortMode)).not.toThrow();
    }
  });
});
