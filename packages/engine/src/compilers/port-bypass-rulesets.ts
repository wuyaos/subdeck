/**
 * Candidate CN domain / IP rule-set IDs for port-binding `bypassLanAndCn` fallbacks,
 * tried in order. Shared by the Mihomo and Sing-box compilers (and route simulation)
 * so both targets resolve the same rule-sets and never drift apart.
 *
 * Notes:
 * - Covers all built-in preset families: OpenClash (`acl-china-domain` / `acl-china-ip`),
 *   MetaCubeX (`mcx-cn` / `mcx-geolocation-cn` / `mcx-cn-ip`), DustinWin (`dw-cn` / `dw-cnip`),
 *   Sukka (`skk-domestic` / `skk-china-ip`), and Youko (`youko-geosite-cn-domain` /
 *   `youko-china-domain` / `youko-geo-routing-asia-china-geoip`).
 */
export const PORT_BYPASS_CN_DOMAIN_RULESET_CANDIDATES: readonly string[] = [
  'acl-china-domain',
  'mcx-cn',
  'mcx-geolocation-cn',
  'dw-cn',
  'skk-domestic',
  'youko-geosite-cn-domain',
  'youko-china-domain',
];

export const PORT_BYPASS_CN_IP_RULESET_CANDIDATES: readonly string[] = [
  'acl-china-ip',
  'mcx-cn-ip',
  'dw-cnip',
  'skk-china-ip',
  'youko-geo-routing-asia-china-geoip',
];
