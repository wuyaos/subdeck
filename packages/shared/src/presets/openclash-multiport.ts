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
  const base = buildOpenClashPreset(params);
  const withGoogleAi: TemplateIRv1 = {
    ...base,
    ruleSets: base.ruleSets.map((rs) =>
      rs.id === 'bm7-google' ? { ...rs, target: { kind: 'group', groupId: 'ai' } } : rs,
    ),
  };
  return applyMultiPortPack(withGoogleAi, 'ai-scraper-dual');
}

export const OPENCLASH_MULTIPORT_TEMPLATE_IR: TemplateIRv1 = buildMultiportVariant({
  presetOrigin: 'openclash-multiport',
  name: 'OpenClash 通用三端口版',
  description:
    '五层策略架构 / 36 策略组 / 46 规则集 / 3 端口独立策略组（7890 通用主规则 + 17890 AI/代理/刮削独立组 + 27890 纯代理直通，端口组位于底部 Tier 5）',
  tags: ['openclash', 'general', 'multiport', '17890', '27890'],
  includeAdBlock: true,
  excludedRuleSetIds: new Set(),
});

export const OPENCLASH_ROUTER_MULTIPORT_TEMPLATE_IR: TemplateIRv1 = buildMultiportVariant({
  presetOrigin: 'openclash-router-multiport',
  name: 'OpenClash 路由器三端口版',
  description:
    '五层策略架构 / 35 策略组 / 40 规则集 / 3 端口独立策略组（7890 路由器去广告 + 17890 AI/代理/刮削独立组 + 27890 纯代理直通，端口组位于底部 Tier 5）',
  tags: ['openclash', 'router', 'multiport', '17890', '27890'],
  includeAdBlock: false,
  excludedRuleSetIds: ROUTER_EXCLUDED_IDS,
});
