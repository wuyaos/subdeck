import { describe, expect, it } from 'vitest';
import { clearNodeSelection, selectAllFiltered } from './node-quality-selection';

describe('selectAllFiltered', () => {
  it('selects exactly the filtered rows from an empty selection', () => {
    const next = selectAllFiltered(new Set(), ['n1', 'n2']);
    expect([...next]).toEqual(['n1', 'n2']);
  });

  it('only touches filtered rows and keeps out-of-filter selections (union)', () => {
    const next = selectAllFiltered(new Set(['kept', 'also-kept']), ['n1', 'kept']);
    expect([...next].sort()).toEqual(['also-kept', 'kept', 'n1']);
  });

  it('is idempotent and never duplicates ids', () => {
    const next = selectAllFiltered(new Set(['n1']), ['n1', 'n2', 'n2']);
    expect(next.size).toBe(2);
    expect([...next].sort()).toEqual(['n1', 'n2']);
  });

  it('returns a new Set and does not mutate the input', () => {
    const current = new Set(['a']);
    const next = selectAllFiltered(current, ['b']);
    expect(next).not.toBe(current);
    expect([...current]).toEqual(['a']);
  });

  it('returns an equivalent union when the filtered list is empty', () => {
    const next = selectAllFiltered(new Set(['a']), []);
    expect([...next]).toEqual(['a']);
  });
});

describe('clearNodeSelection', () => {
  it('returns a fresh empty set', () => {
    expect(clearNodeSelection().size).toBe(0);
    expect(clearNodeSelection()).not.toBe(clearNodeSelection());
  });
});
