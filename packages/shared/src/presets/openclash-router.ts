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
    '迁移自 OpenClash-Rules router.ini（五层策略架构 / 30 策略组 / 40 规则集，移除广告拦截以交由旁路由/AdGuardHome 处理）。',
  tags: ['openclash-rules', 'router', 'anti-leak-dns'],
  includeAdBlock: false,
  excludedRuleSetIds: ROUTER_EXCLUDED_IDS,
});
