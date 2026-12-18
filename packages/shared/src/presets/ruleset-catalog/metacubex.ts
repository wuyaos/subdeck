import type { RuleSetCategory } from '../../ir/schema';
import { MCX_META, MCX_SING } from './sources';
import type { CatalogRuleSetEntry } from './types';

function mcxGeosite(
  id: string,
  name: string,
  category: RuleSetCategory,
  defaultTargetGroupId: string,
  geoPath = id,
): CatalogRuleSetEntry {
  return {
    id: `mcx-${id
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase()}`,
    name,
    description: `MetaCubeX meta-rules-dat geosite/${geoPath}`,
    origin: 'metacubex',
    collection: 'metacubex',
    category,
    defaultTargetGroupId,
    noResolve: true,
    useLiveConverter: false,
    sources: {
      mihomo: {
        url: `${MCX_META}/geosite/${geoPath}.mrs`,
        behavior: 'domain',
        format: 'mrs',
        intervalSec: 86400,
      },
      singbox: {
        url: `${MCX_SING}/geosite/${geoPath}.srs`,
        format: 'binary',
        updateInterval: '24h',
      },
    },
  };
}

function mcxGeoip(
  id: string,
  name: string,
  category: RuleSetCategory,
  defaultTargetGroupId: string,
  geoPath = id,
  noResolve = true,
): CatalogRuleSetEntry {
  return {
    id: `mcx-${id
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase()}-ip`,
    name,
    description: `MetaCubeX meta-rules-dat geoip/${geoPath}`,
    origin: 'metacubex',
    collection: 'metacubex',
    category,
    defaultTargetGroupId,
    noResolve,
    useLiveConverter: false,
    sources: {
      mihomo: {
        url: `${MCX_META}/geoip/${geoPath}.mrs`,
        behavior: 'ipcidr',
        format: 'mrs',
        intervalSec: 86400,
      },
      singbox: { url: `${MCX_SING}/geoip/${geoPath}.srs`, format: 'binary', updateInterval: '24h' },
    },
  };
}

export const METACUBEX_RULESET_CATALOG: readonly CatalogRuleSetEntry[] = [
  mcxGeosite('category-ads-all', '广告域名 (MetaCubeX)', 'adblock', 'ad-block'),
  mcxGeosite('private', '私有网络域名 (MetaCubeX)', 'china', 'direct'),
  mcxGeoip('private', '私有网络 IP (MetaCubeX)', 'china', 'direct'),
  mcxGeosite('geolocation-cn', '国内域名精简 (MetaCubeX)', 'china', 'direct'),
  mcxGeosite('cn', '国内域名完整 (MetaCubeX)', 'china', 'direct'),
  mcxGeoip('cn', '中国大陆 IP (MetaCubeX)', 'china', 'direct', 'cn', false),
  mcxGeosite('geolocation-not-cn', '非中国域名 (MetaCubeX)', 'custom', 'proxy', 'geolocation-!cn'),
  mcxGeosite('openai', 'OpenAI (MetaCubeX)', 'ai', 'ai'),
  mcxGeosite('anthropic', 'Anthropic Claude (MetaCubeX)', 'ai', 'ai'),
  mcxGeosite('category-ai-chat-not-cn', 'AI 服务合集 (MetaCubeX)', 'ai', 'ai', 'category-ai-!cn'),
  mcxGeosite('google-gemini', 'Google Gemini (MetaCubeX)', 'ai', 'ai'),
  mcxGeosite('xai', 'xAI Grok (MetaCubeX)', 'ai', 'ai'),
  mcxGeosite('perplexity', 'Perplexity AI (MetaCubeX)', 'ai', 'ai'),
  mcxGeosite('apple-intelligence', 'Apple Intelligence (MetaCubeX)', 'ai', 'ai'),
  mcxGeosite('cursor', 'Cursor AI (MetaCubeX)', 'ai', 'ai'),
  mcxGeosite('youtube', 'YouTube (MetaCubeX)', 'streaming', 'foreign-media'),
  mcxGeosite('google', 'Google (MetaCubeX)', 'google', 'proxy'),
  mcxGeoip('google', 'Google IP (MetaCubeX)', 'google', 'proxy'),
  mcxGeosite('microsoft', 'Microsoft (MetaCubeX)', 'microsoft', 'microsoft'),
  mcxGeosite('onedrive', 'OneDrive (MetaCubeX)', 'microsoft', 'onedrive'),
  mcxGeosite('apple', 'Apple (MetaCubeX)', 'apple', 'direct'),
  mcxGeosite('icloud', 'iCloud (MetaCubeX)', 'apple', 'direct'),
  mcxGeosite('telegram', 'Telegram (MetaCubeX)', 'social', 'telegram'),
  mcxGeoip('telegram', 'Telegram IP (MetaCubeX)', 'social', 'telegram'),
  mcxGeosite('netflix', 'Netflix (MetaCubeX)', 'streaming', 'foreign-media'),
  mcxGeoip('netflix', 'Netflix IP (MetaCubeX)', 'streaming', 'foreign-media'),
  mcxGeosite('disney', 'Disney+ (MetaCubeX)', 'streaming', 'foreign-media'),
  mcxGeosite('github', 'GitHub (MetaCubeX)', 'dev', 'developer'),
  mcxGeosite('docker', 'Docker (MetaCubeX)', 'dev', 'developer'),
  mcxGeosite('jetbrains', 'JetBrains (MetaCubeX)', 'dev', 'developer'),
  mcxGeosite('category-dev', '开发者服务合集 (MetaCubeX)', 'dev', 'developer'),
  mcxGeosite('bilibili', 'Bilibili (MetaCubeX)', 'streaming', 'direct'),
  mcxGeosite('steam-cn', 'Steam 中国直连 (MetaCubeX)', 'china', 'direct', 'steam@cn'),
  mcxGeosite('steam', 'Steam (MetaCubeX)', 'custom', 'proxy'),
];
