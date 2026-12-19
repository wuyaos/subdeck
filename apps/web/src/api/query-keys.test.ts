import { describe, expect, it } from 'vitest';
import { invalidateNodePoolQueries, queryKeys } from './query-keys';

/**
 * queryKeys 是全站缓存键的单一事实源：invalidateQueries 依赖前缀匹配，
 * 任一元素漂移都会让缓存失效语义悄悄失效，这里把既有键形锁死。
 */
describe('queryKeys', () => {
  it('keeps the v2 key shapes byte-identical', () => {
    expect(queryKeys.auth.status()).toEqual(['auth-status']);
    expect(queryKeys.sources.all()).toEqual(['sources']);
    expect(queryKeys.sources.nodes('s1')).toEqual(['source-nodes', 's1']);
    expect(queryKeys.manualNodes.all()).toEqual(['manual-nodes']);
    expect(queryKeys.templates.detail('t1')).toEqual(['template', 't1']);
    expect(queryKeys.profiles.all()).toEqual(['profiles']);
    expect(queryKeys.probes.plugins()).toEqual(['probe-plugins']);
    expect(queryKeys.probes.health()).toEqual(['probe-health']);
    expect(queryKeys.system.settings()).toEqual(['system-settings']);
    expect(queryKeys.system.auditLogs.dashboard()).toEqual(['audit-logs', 'dashboard']);
  });

  it('uses auditLogs.all() as the prefix key of dashboard()', () => {
    const all = queryKeys.system.auditLogs.all();
    const dashboard = queryKeys.system.auditLogs.dashboard();
    expect(dashboard.slice(0, all.length)).toEqual(all);
  });

  it('uses sources.nodesAll() as prefix of nodes(id) and invalidates all node-pool views together', () => {
    const prefix = queryKeys.sources.nodesAll();
    const item = queryKeys.sources.nodes('src-1');
    expect(item.slice(0, prefix.length)).toEqual(prefix);

    const invalidated: Array<readonly unknown[]> = [];
    invalidateNodePoolQueries({
      invalidateQueries: ({ queryKey }) => {
        invalidated.push(queryKey);
      },
    });
    expect(invalidated).toEqual([
      ['sources'],
      ['source-nodes'],
      ['manual-nodes'],
      ['probe-health'],
      ['template-client-view'],
      ['node-pools'],
      ['output-live-preview'],
    ]);
  });
});
