import { describe, expect, it } from 'vitest';
import { evaluatePoolChangeState, type PreviewNodeSummary } from '../pool-change-diff';

const n1: PreviewNodeSummary = { key: '["s1","1"]', name: 'HK 01', source: 'Airport A' };
const n2: PreviewNodeSummary = { key: '["s1","2"]', name: 'JP 01', source: 'Airport A' };
const n3: PreviewNodeSummary = { key: '["s2","3"]', name: 'US 01', source: 'Airport B' };

describe('evaluatePoolChangeState', () => {
  it('allows recovery when old pool fails (e.g. 404 dangling pool) and target pool succeeds', () => {
    const state = evaluatePoolChangeState({
      beforeNodes: undefined,
      afterNodes: [n1, n2],
      beforeError: new Error('节点池不存在'),
      afterError: null,
      isFetching: false,
    });
    expect(state.canConfirm).toBe(true);
    expect(state.degradedBefore).toBe(true);
    expect(state.fatalErrorMessage).toBeNull();
    expect(state.beforeErrorMessage).toBe('节点池不存在');
    expect(state.after).toEqual([n1, n2]);
  });

  it('blocks confirmation and exposes error when target pool fails', () => {
    const state = evaluatePoolChangeState({
      beforeNodes: [n1],
      afterNodes: undefined,
      beforeError: null,
      afterError: new Error('节点池不存在'),
      isFetching: false,
    });
    expect(state.canConfirm).toBe(false);
    expect(state.fatalErrorMessage).toBe('节点池不存在');
  });

  it('allows switching to a valid empty pool', () => {
    const state = evaluatePoolChangeState({
      beforeNodes: [n1],
      afterNodes: [],
      beforeError: null,
      afterError: null,
      isFetching: false,
    });
    expect(state.canConfirm).toBe(true);
    expect(state.degradedBefore).toBe(false);
    expect(state.removed).toEqual([n1]);
    expect(state.added).toEqual([]);
  });

  it('surfaces explicit error when target preview omits previewNodes', () => {
    const state = evaluatePoolChangeState({
      beforeNodes: [n1],
      afterNodes: undefined,
      beforeError: null,
      afterError: null,
      isFetching: false,
    });
    expect(state.canConfirm).toBe(false);
    expect(state.fatalErrorMessage).toContain('缺少节点清单');
  });

  it('computes added and removed nodes cleanly for normal transitions', () => {
    const state = evaluatePoolChangeState({
      beforeNodes: [n1, n2],
      afterNodes: [n2, n3],
      beforeError: null,
      afterError: null,
      isFetching: false,
    });
    expect(state.canConfirm).toBe(true);
    expect(state.added).toEqual([n3]);
    expect(state.removed).toEqual([n1]);
  });
});
