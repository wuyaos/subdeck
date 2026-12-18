import type { ProxyGroupSpec, RuleSetBinding } from '../../ir/schema';
import { OPENCLASH_RULESET_CATALOG, toRuleSetBinding } from '../ruleset-catalog';
import { buildTier3RegionGroups } from '../shared-groups';

export function openclashRegionGroups(): ProxyGroupSpec[] {
  return buildTier3RegionGroups();
}

export function buildOpenClashRuleSets(excludedIds: ReadonlySet<string>): RuleSetBinding[] {
  return OPENCLASH_RULESET_CATALOG.filter((entry) => !excludedIds.has(entry.id)).map((entry) =>
    toRuleSetBinding(entry),
  );
}
