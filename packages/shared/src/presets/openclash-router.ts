import type { TemplateIRv1 } from '../ir/schema';
import { buildOpenClashPreset } from './openclash-base';

const ROUTER_EXCLUDED_IDS = new Set([
  'oc-android-block',
  'acl-ban-ad',
  'acl-ban-program-ad',
  'acl-ban-easylist-cn',
  'acl-ban-easyprivacy',
  'awavenue-ads',
]);

export const OPENCLASH_ROUTER_TEMPLATE_IR: TemplateIRv1 = buildOpenClashPreset({
  presetOrigin: 'openclash-router',
  name: 'OpenClash 路由器版',
  description:
    '迁移自 OpenClash-Rules router.ini（五层策略架构 / 32 策略组 / 39 精简二进制规则集，含美/日/台/狮四区 AI 故障转移，移除广告拦截交由旁路由处理）。',
  tags: ['openclash-rules', 'router', 'anti-leak-dns'],
  includeAdBlock: false,
  excludedRuleSetIds: ROUTER_EXCLUDED_IDS,
});
