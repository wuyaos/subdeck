import { ACL_RAW, MCX_SING, OC_RAW } from './sources';
import type { CatalogRuleSetEntry } from './types';

/** OpenClash 规则集目录分片 1/6（原 OPENCLASH_RULESET_CATALOG 第 0–5 项）。分片保持原顺序，由 index.ts 按序拼接，禁止重排。 */
export const OPENCLASH_RULESET_PART_1: readonly CatalogRuleSetEntry[] = [
  {
    id: 'oc-android-block',
    name: 'OpenClash Android 广告拦截',
    description: 'OpenClash-Rules 内置 Android 广告/遥测屏蔽列表',
    origin: 'openclash-rules',
    collection: 'openclash',
    category: 'adblock',
    defaultTargetGroupId: 'ad-block',
    noResolve: true,
    useLiveConverter: false,
    caveat: '包含 10 条带双反斜杠转义的 DOMAIN-REGEX 规则',
    sources: {
      mihomo: {
        url: `${OC_RAW}/rules/android-block.list`,
        behavior: 'classical',
        format: 'text',
        intervalSec: 86400,
      },
      singbox: {
        url: `${OC_RAW}/sing-box/rule-set/android-block.json`,
        format: 'source',
        updateInterval: '24h',
      },
    },
  },
  {
    id: 'acl-ban-ad',
    name: 'ACL4SSR BanAD',
    description: 'ACL4SSR 通用广告拦截规则',
    origin: 'acl4ssr',
    collection: 'openclash',
    category: 'adblock',
    defaultTargetGroupId: 'ad-block',
    noResolve: true,
    useLiveConverter: true,
    singboxApprox: {
      url: `${MCX_SING}/geosite/category-ads-all.srs`,
      format: 'binary',
      updateInterval: '24h',
      note: '近似映射 MetaCubeX category-ads-all.srs',
    },
    sources: {
      mihomo: {
        url: `${ACL_RAW}/BanAD.list`,
        behavior: 'classical',
        format: 'text',
        intervalSec: 86400,
      },
    },
  },
  {
    id: 'acl-ban-program-ad',
    name: 'ACL4SSR BanProgramAD',
    description: 'ACL4SSR 应用软件内置广告拦截',
    origin: 'acl4ssr',
    collection: 'openclash',
    category: 'adblock',
    defaultTargetGroupId: 'ad-block',
    noResolve: true,
    useLiveConverter: true,
    sources: {
      mihomo: {
        url: `${ACL_RAW}/BanProgramAD.list`,
        behavior: 'classical',
        format: 'text',
        intervalSec: 86400,
      },
    },
  },
  {
    id: 'acl-ban-easylist-cn',
    name: 'ACL4SSR BanEasyListChina',
    description: 'ACL4SSR 中文区域 EasyList 广告拦截',
    origin: 'acl4ssr',
    collection: 'openclash',
    category: 'adblock',
    defaultTargetGroupId: 'ad-block',
    noResolve: true,
    useLiveConverter: true,
    sources: {
      mihomo: {
        url: `${ACL_RAW}/BanEasyListChina.list`,
        behavior: 'classical',
        format: 'text',
        intervalSec: 86400,
      },
    },
  },
  {
    id: 'acl-ban-easyprivacy',
    name: 'ACL4SSR BanEasyPrivacy',
    description: 'ACL4SSR EasyPrivacy 隐私追踪拦截',
    origin: 'acl4ssr',
    collection: 'openclash',
    category: 'adblock',
    defaultTargetGroupId: 'ad-block',
    noResolve: true,
    useLiveConverter: true,
    sources: {
      mihomo: {
        url: `${ACL_RAW}/BanEasyPrivacy.list`,
        behavior: 'classical',
        format: 'text',
        intervalSec: 86400,
      },
    },
  },
  {
    id: 'awavenue-ads',
    name: 'AWAvenue 秋风广告规则',
    description: 'TG-Twilight 秋风广告过滤规则（Clash YAML + 官方 Sing-box JSON）',
    origin: 'awavenue',
    collection: 'openclash',
    category: 'adblock',
    defaultTargetGroupId: 'ad-block',
    noResolve: true,
    useLiveConverter: false,
    sources: {
      mihomo: {
        url: 'https://raw.githubusercontent.com/TG-Twilight/AWAvenue-Ads-Rule/main/Filters/AWAvenue-Ads-Rule-Clash.yaml',
        behavior: 'classical',
        format: 'yaml',
        intervalSec: 86400,
      },
      singbox: {
        url: 'https://raw.githubusercontent.com/TG-Twilight/AWAvenue-Ads-Rule/main/Filters/AWAvenue-Ads-Rule-Singbox.json',
        format: 'source',
        updateInterval: '24h',
      },
    },
  },
];
