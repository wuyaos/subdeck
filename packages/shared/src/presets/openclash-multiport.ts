import type { TemplateIRv1 } from '../ir/schema';
import { applyMultiPortPack } from './multiport-packs';
import { buildOpenClashPreset } from './openclash-base';

const ROUTER_EXCLUDED_IDS = new Set([
  'oc-android-block',
  'acl-ban-ad',
  'acl-ban-program-ad',
  'acl-ban-easylist-cn',
  'acl-ban-easyprivacy',
  'awavenue-ads',
]);

function buildMultiportVariant(params: {
  presetOrigin: 'openclash-multiport' | 'openclash-router-multiport';
  name: string;
  description: string;
  tags: string[];
  includeAdBlock: boolean;
  excludedRuleSetIds: ReadonlySet<string>;
}): TemplateIRv1 {
  // Keep bm7-google on regular proxy (Gemini / Google AI already have dedicated AI rulesets)
  const base = buildOpenClashPreset(params);
  return applyMultiPortPack(base, 'ai-scraper-dual');
}

/**
 * @deprecated 已退役预设：仅保留用于 `seed.ts` 历史数据迁移与回归测试，
 * 新代码请使用基础预设（openclash-general / openclash-router）+ `multiPortPack` 组合。
 */
export const OPENCLASH_MULTIPORT_TEMPLATE_IR: TemplateIRv1 = buildMultiportVariant({
  presetOrigin: 'openclash-multiport',
  name: 'OpenClash 通用三端口版',
  description:
    '五层策略架构 / 38 策略组 / 42 精简二进制规则集 / 3 端口独立策略组（7890 通用主规则 + 17890 AI/代理/刮削独立组 + 27890 纯代理直通，端口组位于底部 Tier 5）',
  tags: ['openclash', 'general', 'multiport', '17890', '27890'],
  includeAdBlock: true,
  excludedRuleSetIds: new Set(),
});

/**
 * @deprecated 已退役预设：仅保留用于 `seed.ts` 历史数据迁移与回归测试，
 * 新代码请使用基础预设（openclash-general / openclash-router）+ `multiPortPack` 组合。
 */
export const OPENCLASH_ROUTER_MULTIPORT_TEMPLATE_IR: TemplateIRv1 = buildMultiportVariant({
  presetOrigin: 'openclash-router-multiport',
  name: 'OpenClash 路由器三端口版',
  description:
    '五层策略架构 / 37 策略组 / 39 精简二进制规则集 / 3 端口独立策略组（7890 路由器去广告 + 17890 AI/代理/刮削独立组 + 27890 纯代理直通，端口组位于底部 Tier 5）',
  tags: ['openclash', 'router', 'multiport', '17890', '27890'],
  includeAdBlock: false,
  excludedRuleSetIds: ROUTER_EXCLUDED_IDS,
});
