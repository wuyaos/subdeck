import { describe, expect, it } from 'vitest';
import { resolveEffectiveSourceIds } from '../lib/resolve-preview-sources';

describe('resolveEffectiveSourceIds', () => {
  const sources = [
    { id: 's1', enabled: true },
    { id: 's2', enabled: false },
    { id: 's3', enabled: true },
  ];

  it('returns all enabled source ids when sourceFilter is all', () => {
    expect(resolveEffectiveSourceIds(sources, 'all')).toEqual(['s1', 's3']);
  });

  it('returns single source id array when sourceFilter targets a specific source', () => {
    expect(resolveEffectiveSourceIds(sources, 's2')).toEqual(['s2']);
  });

  it('returns empty array when sourceFilter is all and no sources are enabled', () => {
    expect(resolveEffectiveSourceIds([{ id: 's1', enabled: false }], 'all')).toEqual([]);
  });
});
