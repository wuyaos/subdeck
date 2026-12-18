import type { RuleSetBinding, TargetRef } from '../../ir/schema';
import { DUSTINWIN_RULESET_CATALOG } from './dustinwin';
import { METACUBEX_RULESET_CATALOG } from './metacubex';
import { SUKKA_RULESET_CATALOG } from './sukka';
import type { CatalogRuleSetEntry } from './types';

export * from './dustinwin';
export * from './metacubex';
export {
  CHINA_ASN_RULE_URL,
  DUSTINWIN_MIHOMO,
  DUSTINWIN_SINGBOX,
  SUKKA_RAW,
  YOUKO_EMBY_DIRECT_URL,
  YOUKO_EMBY_PROXY_URL,
} from './sources';
export * from './sukka';
export * from './types';

import { OPENCLASH_RULESET_PART_1 } from './openclash-1-adblock';
import { OPENCLASH_RULESET_PART_2 } from './openclash-2-pt-china';
import { OPENCLASH_RULESET_PART_3 } from './openclash-3-ai-dev';
import { OPENCLASH_RULESET_PART_4 } from './openclash-4-streaming-scraper';
import { OPENCLASH_RULESET_PART_5 } from './openclash-5-social-microsoft-google';
import { OPENCLASH_RULESET_PART_6 } from './openclash-6-china';
import { YOUKO_RULESET_PART_1 } from './youko-1-streaming-adblock';
import { YOUKO_RULESET_PART_2 } from './youko-2-ai';
import { YOUKO_RULESET_PART_3 } from './youko-3-social-streaming-apple';
import { YOUKO_RULESET_PART_4 } from './youko-4-custom-apple';
import { YOUKO_RULESET_PART_5 } from './youko-5-microsoft-china';
import { YOUKO_RULESET_PART_6 } from './youko-6-streaming-china';

export const OPENCLASH_RULESET_CATALOG: readonly CatalogRuleSetEntry[] = [
  ...OPENCLASH_RULESET_PART_1,
  ...OPENCLASH_RULESET_PART_2,
  ...OPENCLASH_RULESET_PART_3,
  ...OPENCLASH_RULESET_PART_4,
  ...OPENCLASH_RULESET_PART_5,
  ...OPENCLASH_RULESET_PART_6,
];

export const YOUKO_RULESET_CATALOG: readonly CatalogRuleSetEntry[] = [
  ...YOUKO_RULESET_PART_1,
  ...YOUKO_RULESET_PART_2,
  ...YOUKO_RULESET_PART_3,
  ...YOUKO_RULESET_PART_4,
  ...YOUKO_RULESET_PART_5,
  ...YOUKO_RULESET_PART_6,
];

export const RULESET_CATALOG: readonly CatalogRuleSetEntry[] = [
  ...OPENCLASH_RULESET_CATALOG,
  ...YOUKO_RULESET_CATALOG,
  ...METACUBEX_RULESET_CATALOG,
  ...DUSTINWIN_RULESET_CATALOG,
  ...SUKKA_RULESET_CATALOG,
];

export const RULESET_CATALOG_BY_ID: ReadonlyMap<string, CatalogRuleSetEntry> = new Map(
  RULESET_CATALOG.map((entry) => [entry.id, entry]),
);

export function toRuleSetBinding(
  entry: CatalogRuleSetEntry,
  targetOverride?: TargetRef,
): RuleSetBinding {
  const target: TargetRef =
    targetOverride ??
    (entry.defaultTargetGroupId === 'DIRECT' || entry.defaultTargetGroupId === 'REJECT'
      ? { kind: 'builtin', target: entry.defaultTargetGroupId }
      : { kind: 'group', groupId: entry.defaultTargetGroupId });
  return {
    id: entry.id,
    catalogId: entry.id,
    name: entry.name,
    category: entry.category,
    enabled: true,
    target,
    noResolve: entry.noResolve,
    useLiveConverter: entry.useLiveConverter,
    sources: {
      ...(entry.sources.mihomo ? { mihomo: { ...entry.sources.mihomo } } : {}),
      ...(entry.sources.singbox ? { singbox: { ...entry.sources.singbox } } : {}),
      ...(entry.sources.builtinGeo ? { builtinGeo: { ...entry.sources.builtinGeo } } : {}),
    },
  };
}
