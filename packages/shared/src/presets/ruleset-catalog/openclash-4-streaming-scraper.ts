import { ACL_RAW, MCX_SING, OC_RAW } from './sources';
import type { CatalogRuleSetEntry } from './types';

/** OpenClash 规则集目录分片 4/6（原 OPENCLASH_RULESET_CATALOG 第 23–26 项）。分片保持原顺序，由 index.ts 按序拼接，禁止重排。 */
export const OPENCLASH_RULESET_PART_4: readonly CatalogRuleSetEntry[] = [
  {
    id: 'acl-bilibili-hmt',
    name: 'ACL4SSR 哔哩哔哩港澳台',
    description: 'Bilibili 港澳台番剧解锁分流',
    origin: 'acl4ssr',
    collection: 'openclash',
    category: 'streaming',
    defaultTargetGroupId: 'bilibili-hmt',
    noResolve: true,
    useLiveConverter: true,
    singboxApprox: {
      url: `${MCX_SING}/geosite/bilibili.srs`,
      format: 'binary',
      updateInterval: '24h',
      note: 'MetaCubeX bilibili.srs 范围更广（含大陆主站），精确 HMT 子集建议使用实时转换',
    },
    sources: {
      mihomo: {
        url: `${ACL_RAW}/Ruleset/BilibiliHMT.list`,
        behavior: 'classical',
        format: 'text',
        intervalSec: 86400,
      },
    },
  },
  {
    id: 'acl-proxy-media',
    name: 'ACL4SSR ProxyMedia',
    description: 'ACL4SSR 国外流媒体综合规则',
    origin: 'acl4ssr',
    collection: 'openclash',
    category: 'streaming',
    defaultTargetGroupId: 'foreign-media',
    noResolve: true,
    useLiveConverter: true,
    sources: {
      mihomo: {
        url: `${ACL_RAW}/ProxyMedia.list`,
        behavior: 'classical',
        format: 'text',
        intervalSec: 86400,
      },
    },
  },
  {
    id: 'oc-scraper-nojp',
    name: 'OpenClash 刮削（非日本）',
    description: 'TMDB / TVDB 等媒体元数据刮削站点（不含 DMM/日本独占）',
    origin: 'openclash-rules',
    collection: 'openclash',
    category: 'scraper',
    defaultTargetGroupId: 'scraper',
    noResolve: true,
    useLiveConverter: false,
    sources: {
      mihomo: {
        url: `${OC_RAW}/rules/scraper-nojp.list`,
        behavior: 'classical',
        format: 'text',
        intervalSec: 86400,
      },
      singbox: {
        url: `${OC_RAW}/sing-box/rule-set/scraper-nojp.json`,
        format: 'source',
        updateInterval: '24h',
      },
    },
  },
  {
    id: 'oc-scraper-jp',
    name: 'OpenClash 刮削（日本）',
    description: '需固定日本出口的媒体刮削站点',
    origin: 'openclash-rules',
    collection: 'openclash',
    category: 'scraper',
    defaultTargetGroupId: 'scraper-jp',
    noResolve: true,
    useLiveConverter: false,
    sources: {
      mihomo: {
        url: `${OC_RAW}/rules/scraper-jp.list`,
        behavior: 'classical',
        format: 'text',
        intervalSec: 86400,
      },
      singbox: {
        url: `${OC_RAW}/sing-box/rule-set/scraper-jp.json`,
        format: 'source',
        updateInterval: '24h',
      },
    },
  },
];
