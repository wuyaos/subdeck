import type { RuleSetCategory } from '../../ir/schema';
import { DUSTINWIN_MIHOMO, DUSTINWIN_SINGBOX } from './sources';
import type { CatalogRuleSetEntry } from './types';

function dwRule(
  name: string,
  displayName: string,
  behavior: 'domain' | 'ipcidr',
  category: RuleSetCategory,
  defaultTargetGroupId: string,
  noResolve = true,
): CatalogRuleSetEntry {
  return {
    id: `dw-${name}`,
    name: displayName,
    description: `DustinWin/ruleset_geodata ${name} (${behavior})`,
    origin: 'dustinwin',
    collection: 'dustinwin',
    category,
    defaultTargetGroupId,
    noResolve,
    useLiveConverter: false,
    sources: {
      mihomo: {
        url: `${DUSTINWIN_MIHOMO}/${name}.mrs`,
        behavior,
        format: 'mrs',
        intervalSec: 86400,
      },
      singbox: {
        url: `${DUSTINWIN_SINGBOX}/${name}.srs`,
        format: 'binary',
        updateInterval: '24h',
      },
    },
  };
}

export const DUSTINWIN_RULESET_CATALOG: readonly CatalogRuleSetEntry[] = [
  dwRule('ads', '广告域名 (DustinWin)', 'domain', 'adblock', 'ad-block'),
  dwRule('private', '私有网络域名 (DustinWin)', 'domain', 'china', 'direct'),
  dwRule('privateip', '私有网络 IP (DustinWin)', 'ipcidr', 'china', 'direct'),
  dwRule('ai', 'AI 服务合集 (DustinWin)', 'domain', 'ai', 'ai'),
  dwRule('media', '国际流媒体 (DustinWin)', 'domain', 'streaming', 'foreign-media'),
  dwRule('telegramip', 'Telegram IP (DustinWin)', 'ipcidr', 'social', 'telegram'),
  dwRule('microsoft-cn', 'Microsoft 中国直连 (DustinWin)', 'domain', 'microsoft', 'direct'),
  dwRule('apple-cn', 'Apple 中国直连 (DustinWin)', 'domain', 'apple', 'direct'),
  dwRule('games-cn', '游戏下载国内直连 (DustinWin)', 'domain', 'china', 'direct'),
  dwRule('proxy', '代理域名合集 (DustinWin)', 'domain', 'custom', 'proxy'),
  dwRule('cn', '中国大陆域名 (DustinWin)', 'domain', 'china', 'direct'),
  dwRule('cnip', '中国大陆 IP (DustinWin)', 'ipcidr', 'china', 'direct', false),
];
