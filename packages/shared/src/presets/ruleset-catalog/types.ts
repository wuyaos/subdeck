import type { RuleSetCategory } from '../../ir/schema';

export type CatalogOrigin =
  | 'openclash-rules'
  | 'acl4ssr'
  | 'vpsdance'
  | '10ium'
  | 'blackmatrix7'
  | 'awavenue'
  | 'mnixry'
  | 'loyalsoldier'
  | 'youko'
  | 'accademia'
  | 'kwisma'
  | 'metacubex'
  | 'dustinwin'
  | 'sukka'
  | 'builtin';

export type CatalogCollection = 'openclash' | 'youko' | 'metacubex' | 'dustinwin' | 'sukka';

export interface CatalogSingboxApproxSource {
  readonly url: string;
  readonly format: 'source' | 'binary';
  readonly updateInterval: string;
  readonly note: string;
}

export interface CatalogRuleSetEntry {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly origin: CatalogOrigin;
  readonly collection: CatalogCollection;
  readonly category: RuleSetCategory;
  readonly defaultTargetGroupId: string;
  readonly noResolve: boolean;
  readonly useLiveConverter: boolean;
  readonly caveat?: string;
  readonly singboxApprox?: CatalogSingboxApproxSource;
  readonly sources: {
    readonly mihomo?: {
      readonly url: string;
      readonly behavior: 'classical' | 'domain' | 'ipcidr';
      readonly format: 'yaml' | 'text' | 'mrs';
      readonly intervalSec: number;
    };
    readonly singbox?: {
      readonly url: string;
      readonly format: 'source' | 'binary';
      readonly updateInterval: string;
    };
    readonly builtinGeo?: {
      readonly kind: 'geoip' | 'geosite';
      readonly code: string;
    };
  };
}
