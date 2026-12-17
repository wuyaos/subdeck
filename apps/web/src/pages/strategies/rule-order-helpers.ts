import { resolveEffectiveRulePipeline } from '@subdeck/engine';
import type { CustomRule, RuleOrderEntry, RuleSetBinding, TemplateIRv1 } from '@subdeck/shared';

export type UnifiedRuleItem =
  | { kind: 'custom'; id: string; rule: CustomRule }
  | { kind: 'ruleset'; id: string; ruleSet: RuleSetBinding };

/**
 * Build the flat unified rule list in exact effective evaluation order
 * (matching Mihomo, Sing-box, Shadowrocket `.conf`, `rules-flat`, and `simulateRoute`).
 */
export function buildUnifiedRuleItems(ir: TemplateIRv1): UnifiedRuleItem[] {
  const entries = resolveEffectiveRulePipeline({
    ruleSets: ir.ruleSets,
    customRules: ir.customRules,
    ruleOrder: ir.ruleOrder,
  });
  const out: UnifiedRuleItem[] = [];
  for (const entry of entries) {
    if (entry.kind === 'custom') {
      out.push({ kind: 'custom', id: entry.rule.id, rule: entry.rule });
    } else if (entry.kind === 'ruleset') {
      if (entry.ruleSet.id === 'builtin-final' || entry.ruleSet.catalogId === 'builtin-final') {
        continue;
      }
      out.push({ kind: 'ruleset', id: entry.ruleSet.id, ruleSet: entry.ruleSet });
    }
  }
  return out;
}

/**
 * Move an item up (-1) or down (+1) ONLY among the currently visible items
 * (Decision #12: when filtered by a proxy group, up/down never swaps with hidden rules).
 */
export function reorderVisibleRuleEntries(
  allItems: readonly UnifiedRuleItem[],
  visibleKeys: readonly string[],
  targetKey: string,
  delta: -1 | 1,
): RuleOrderEntry[] {
  const fullOrder: RuleOrderEntry[] = allItems.map((it) => ({ kind: it.kind, id: it.id }));
  const visPos = visibleKeys.indexOf(targetKey);
  if (visPos < 0) return fullOrder;
  const swapVisPos = visPos + delta;
  if (swapVisPos < 0 || swapVisPos >= visibleKeys.length) return fullOrder;

  const neighborKey = visibleKeys[swapVisPos];
  if (!neighborKey) return fullOrder;

  const idxA = fullOrder.findIndex((e) => `${e.kind}:${e.id}` === targetKey);
  const idxB = fullOrder.findIndex((e) => `${e.kind}:${e.id}` === neighborKey);
  if (idxA < 0 || idxB < 0) return fullOrder;

  const next = [...fullOrder];
  const itemA = next[idxA];
  const itemB = next[idxB];
  if (!itemA || !itemB) return fullOrder;
  next[idxA] = itemB;
  next[idxB] = itemA;
  return next;
}
