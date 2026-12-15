import { ACC_RAW, BM7_RAW, MCX_SING } from './sources';
import type { CatalogRuleSetEntry } from './types';

/** Youko 规则集目录分片 3/6（原 YOUKO_RULESET_CATALOG 第 14–19 项）。分片保持原顺序，由 index.ts 按序拼接，禁止重排。 */
export const YOUKO_RULESET_PART_3: readonly CatalogRuleSetEntry[] = [
  {
    id: 'youko-bm-telegram',
    name: 'BM_TELEGRAM',
    description: 'blackmatrix7 Telegram 规则',
    origin: 'blackmatrix7',
    collection: 'youko',
    category: 'social',
    defaultTargetGroupId: 'my-tg',
    noResolve: false,
    useLiveConverter: false,
    sources: {
      mihomo: {
        url: `${BM7_RAW}/Telegram/Telegram.yaml`,
        behavior: 'classical',
        format: 'yaml',
        intervalSec: 86400,
      },
      singbox: { url: `${MCX_SING}/geosite/telegram.srs`, format: 'binary', updateInterval: '24h' },
    },
  },
  {
    id: 'youko-bm-youtube',
    name: 'BM_YOUTUBE',
    description: 'blackmatrix7 YouTube 规则',
    origin: 'blackmatrix7',
    collection: 'youko',
    category: 'streaming',
    defaultTargetGroupId: 'my-youtube',
    noResolve: false,
    useLiveConverter: false,
    sources: {
      mihomo: {
        url: `${BM7_RAW}/YouTube/YouTube.yaml`,
        behavior: 'classical',
        format: 'yaml',
        intervalSec: 86400,
      },
      singbox: { url: `${MCX_SING}/geosite/youtube.srs`, format: 'binary', updateInterval: '24h' },
    },
  },
  {
    id: 'youko-apple-news-domain',
    name: 'APPLE_NEWS_DOMAIN',
    description: 'Accademia AppleNews 域名',
    origin: 'accademia',
    collection: 'youko',
    category: 'apple',
    defaultTargetGroupId: 'my-proxy',
    noResolve: false,
    useLiveConverter: true,
    sources: {
      mihomo: {
        url: `${ACC_RAW}/AppleNews/AppleNews_Domain.yaml`,
        behavior: 'domain',
        format: 'yaml',
        intervalSec: 86400,
      },
    },
  },
  {
    id: 'youko-signal-domain',
    name: 'SIGNAL_DOMAIN',
    description: 'Accademia Signal 域名',
    origin: 'accademia',
    collection: 'youko',
    category: 'social',
    defaultTargetGroupId: 'my-proxy',
    noResolve: false,
    useLiveConverter: true,
    sources: {
      mihomo: {
        url: `${ACC_RAW}/Signal/Signal_Domain.yaml`,
        behavior: 'domain',
        format: 'yaml',
        intervalSec: 86400,
      },
    },
  },
  {
    id: 'youko-kwai-domain',
    name: 'KWAI_DOMAIN',
    description: 'Accademia Kwai 海外快手域名',
    origin: 'accademia',
    collection: 'youko',
    category: 'social',
    defaultTargetGroupId: 'my-proxy',
    noResolve: false,
    useLiveConverter: true,
    sources: {
      mihomo: {
        url: `${ACC_RAW}/Kwai/Kwai_Domain.yaml`,
        behavior: 'domain',
        format: 'yaml',
        intervalSec: 86400,
      },
    },
  },
  {
    id: 'youko-pornhub-domain',
    name: 'PORNHUB_DOMAIN',
    description: 'Accademia Pornhub 域名',
    origin: 'accademia',
    collection: 'youko',
    category: 'streaming',
    defaultTargetGroupId: 'my-proxy',
    noResolve: false,
    useLiveConverter: true,
    sources: {
      mihomo: {
        url: `${ACC_RAW}/Pornhub/Pornhub_Domain.yaml`,
        behavior: 'domain',
        format: 'yaml',
        intervalSec: 86400,
      },
    },
  },
];
