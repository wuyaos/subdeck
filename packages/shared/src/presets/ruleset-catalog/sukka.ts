import type { RuleSetCategory } from '../../ir/schema';
import { MCX_SING, SUKKA_RAW } from './sources';
import type { CatalogRuleSetEntry } from './types';

function sukkaRule(params: {
  id: string;
  name: string;
  path: string;
  behavior: 'domain' | 'classical';
  category: RuleSetCategory;
  defaultTargetGroupId: string;
  noResolve?: boolean;
  singboxApproxGeo?: { kind: 'geosite' | 'geoip'; name: string };
}): CatalogRuleSetEntry {
  const approxUrl = params.singboxApproxGeo
    ? `${MCX_SING}/${params.singboxApproxGeo.kind}/${params.singboxApproxGeo.name}.srs`
    : undefined;
  return {
    id: params.id,
    name: params.name,
    description: `Sukka ruleset.skk.moe/Clash/${params.path}`,
    origin: 'sukka',
    collection: 'sukka',
    category: params.category,
    defaultTargetGroupId: params.defaultTargetGroupId,
    noResolve: params.noResolve ?? true,
    useLiveConverter: false,
    ...(approxUrl && params.singboxApproxGeo
      ? {
          singboxApprox: {
            url: approxUrl,
            format: 'binary' as const,
            updateInterval: '24h',
            note: `近似映射 MetaCubeX ${params.singboxApproxGeo.kind}/${params.singboxApproxGeo.name}.srs`,
          },
        }
      : {}),
    sources: {
      mihomo: {
        url: `${SUKKA_RAW}/${params.path}`,
        behavior: params.behavior,
        format: 'text',
        intervalSec: 86400,
      },
      ...(approxUrl
        ? {
            singbox: {
              url: approxUrl,
              format: 'binary' as const,
              updateInterval: '24h',
            },
          }
        : {}),
    },
  };
}

export const SUKKA_RULESET_CATALOG: readonly CatalogRuleSetEntry[] = [
  sukkaRule({
    id: 'skk-reject',
    name: '广告与追踪拦截 (Sukka)',
    path: 'domainset/reject.txt',
    behavior: 'domain',
    category: 'adblock',
    defaultTargetGroupId: 'ad-block',
    singboxApproxGeo: { kind: 'geosite', name: 'category-ads-all' },
  }),
  sukkaRule({
    id: 'skk-lan-domain',
    name: '局域网域名 (Sukka)',
    path: 'non_ip/lan.txt',
    behavior: 'classical',
    category: 'china',
    defaultTargetGroupId: 'direct',
    singboxApproxGeo: { kind: 'geosite', name: 'private' },
  }),
  sukkaRule({
    id: 'skk-lan-ip',
    name: '局域网 IP (Sukka)',
    path: 'ip/lan.txt',
    behavior: 'classical',
    category: 'china',
    defaultTargetGroupId: 'direct',
    singboxApproxGeo: { kind: 'geoip', name: 'private' },
  }),
  sukkaRule({
    id: 'skk-ai',
    name: 'AI 服务合集 (Sukka)',
    path: 'non_ip/ai.txt',
    behavior: 'classical',
    category: 'ai',
    defaultTargetGroupId: 'ai',
    singboxApproxGeo: { kind: 'geosite', name: 'category-ai-!cn' },
  }),
  sukkaRule({
    id: 'skk-telegram-domain',
    name: 'Telegram 域名 (Sukka)',
    path: 'non_ip/telegram.txt',
    behavior: 'classical',
    category: 'social',
    defaultTargetGroupId: 'telegram',
    singboxApproxGeo: { kind: 'geosite', name: 'telegram' },
  }),
  sukkaRule({
    id: 'skk-telegram-ip',
    name: 'Telegram IP (Sukka)',
    path: 'ip/telegram.txt',
    behavior: 'classical',
    category: 'social',
    defaultTargetGroupId: 'telegram',
    singboxApproxGeo: { kind: 'geoip', name: 'telegram' },
  }),
  sukkaRule({
    id: 'skk-stream',
    name: '国际流媒体 (Sukka)',
    path: 'non_ip/stream.txt',
    behavior: 'classical',
    category: 'streaming',
    defaultTargetGroupId: 'foreign-media',
    singboxApproxGeo: { kind: 'geosite', name: 'category-entertainment' },
  }),
  sukkaRule({
    id: 'skk-apple-cn',
    name: 'Apple 中国直连 (Sukka)',
    path: 'non_ip/apple_cn.txt',
    behavior: 'classical',
    category: 'apple',
    defaultTargetGroupId: 'direct',
    singboxApproxGeo: { kind: 'geosite', name: 'apple-cn' },
  }),
  sukkaRule({
    id: 'skk-microsoft-cdn',
    name: 'Microsoft CDN 直连 (Sukka)',
    path: 'non_ip/microsoft_cdn.txt',
    behavior: 'classical',
    category: 'microsoft',
    defaultTargetGroupId: 'direct',
    singboxApproxGeo: { kind: 'geosite', name: 'microsoft@cn' },
  }),
  sukkaRule({
    id: 'skk-domestic',
    name: '中国大陆直连域名 (Sukka)',
    path: 'non_ip/domestic.txt',
    behavior: 'classical',
    category: 'china',
    defaultTargetGroupId: 'direct',
    singboxApproxGeo: { kind: 'geosite', name: 'cn' },
  }),
  sukkaRule({
    id: 'skk-global',
    name: '全球代理域名 (Sukka)',
    path: 'non_ip/global.txt',
    behavior: 'classical',
    category: 'custom',
    defaultTargetGroupId: 'proxy',
    singboxApproxGeo: { kind: 'geosite', name: 'geolocation-!cn' },
  }),
  sukkaRule({
    id: 'skk-china-ip',
    name: '中国大陆 IP (Sukka)',
    path: 'ip/china_ip.txt',
    behavior: 'classical',
    category: 'china',
    defaultTargetGroupId: 'direct',
    noResolve: false,
    singboxApproxGeo: { kind: 'geoip', name: 'cn' },
  }),
];
