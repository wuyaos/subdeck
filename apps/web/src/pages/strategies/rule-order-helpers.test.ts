import { YOUKO_STANDARD_TEMPLATE_IR } from '@subdeck/shared';
import { describe, expect, it } from 'vitest';
import { buildUnifiedRuleItems, reorderVisibleRuleEntries } from './rule-order-helpers';

describe('V3 Stage 5 rule-order-helpers', () => {
  it('swaps only between currently visible rules when filtered by group (Decision #12)', () => {
    const ir = structuredClone(YOUKO_STANDARD_TEMPLATE_IR);
    ir.customRules = [
      {
        id: 'c1',
        enabled: true,
        position: 'top',
        type: 'DOMAIN',
        value: 'a.example.com',
        target: { kind: 'builtin', target: 'DIRECT' },
      },
      {
        id: 'c2',
        enabled: true,
        position: 'top',
        type: 'DOMAIN',
        value: 'b.example.com',
        target: { kind: 'builtin', target: 'REJECT' },
      },
      {
        id: 'c3',
        enabled: true,
        position: 'top',
        type: 'DOMAIN',
        value: 'c.example.com',
        target: { kind: 'builtin', target: 'DIRECT' },
      },
    ];
    ir.ruleSets = [];
    ir.ruleOrder = [
      { kind: 'custom', id: 'c1' },
      { kind: 'custom', id: 'c2' },
      { kind: 'custom', id: 'c3' },
    ];

    const all = buildUnifiedRuleItems(ir);
    // Suppose filter only shows DIRECT rules (`custom:c1` and `custom:c3`), hiding `custom:c2`
    const visibleKeys = ['custom:c1', 'custom:c3'];
    const reordered = reorderVisibleRuleEntries(all, visibleKeys, 'custom:c3', -1);

    // c3 swaps directly with c1; hidden c2 stays untouched in index 1!
    expect(reordered.map((r) => r.id)).toEqual(['c3', 'c2', 'c1']);
  });
});
