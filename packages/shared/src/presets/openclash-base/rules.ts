import type { ProxyGroupSpec, RuleSetBinding } from '../../ir/schema';
import {
  OPENCLASH_RULESET_CATALOG,
  RULESET_CATALOG_BY_ID,
  toRuleSetBinding,
} from '../ruleset-catalog';
import { buildTier3RegionGroups } from '../shared-groups';

export function openclashRegionGroups(): ProxyGroupSpec[] {
  return buildTier3RegionGroups();
}

/**
 * Redundant / high-false-positive rulesets omitted from default OpenClash presets
 * (all remain available in OPENCLASH_RULESET_CATALOG for manual opt-in):
 * - acl-ban-program-ad / acl-ban-easylist-cn / acl-ban-easyprivacy: overlap AWAvenue + acl-ban-ad and often break CN app APIs
 * - acl-ai: superseded by mcx-category-ai-chat-not-cn (.mrs/.srs) + oc-ai + vpsdance-*
 * - 10ium-ai: contains 15+ Chinese domestic AI domains (DeepSeek/Kimi/Qwen/Zhipu/Doubao) and 138 router-dead PROCESS-NAME lines;
 *   replaced by official MetaCubeX binary category-ai-!cn (.mrs/.srs)
 */
export const OPENCLASH_DEFAULT_TRIMMED_IDS: ReadonlySet<string> = new Set([
  'acl-ban-program-ad',
  'acl-ban-easylist-cn',
  'acl-ban-easyprivacy',
  'acl-ai',
  '10ium-ai',
]);

const OC_AI_DEFAULT_EXCLUDED_ITEMS = ['DOMAIN-SUFFIX,bing.com.cn'] as const;

export function buildOpenClashRuleSets(excludedIds: ReadonlySet<string>): RuleSetBinding[] {
  const result: RuleSetBinding[] = [];
  const mcxAiEntry = RULESET_CATALOG_BY_ID.get('mcx-category-ai-chat-not-cn');
  let insertedMcxAi = false;

  for (const entry of OPENCLASH_RULESET_CATALOG) {
    if (excludedIds.has(entry.id) || OPENCLASH_DEFAULT_TRIMMED_IDS.has(entry.id)) {
      continue;
    }
    const binding = toRuleSetBinding(entry);
    if (entry.id === 'oc-ai') {
      binding.excludedItems = [...OC_AI_DEFAULT_EXCLUDED_ITEMS];
    }
    result.push(binding);

    if (
      entry.id === 'oc-ai' &&
      mcxAiEntry &&
      !insertedMcxAi &&
      !excludedIds.has(mcxAiEntry.id)
    ) {
      result.push(toRuleSetBinding(mcxAiEntry));
      insertedMcxAi = true;
    }
  }

  return result;
}
