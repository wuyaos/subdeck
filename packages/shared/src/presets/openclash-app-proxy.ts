import type { TemplateIRv1 } from '../ir/schema';
import { buildOpenClashPreset } from './openclash-base';

const APP_PROXY_EXCLUDED_IDS = new Set([
  'oc-android-block',
  'acl-ban-ad',
  'acl-ban-program-ad',
  'acl-ban-easylist-cn',
  'acl-ban-easyprivacy',
  'awavenue-ads',
  'mnixry-android-app',
  'mnixry-android-game',
]);

export const OPENCLASH_APP_PROXY_TEMPLATE_IR: TemplateIRv1 = buildOpenClashPreset({
  presetOrigin: 'openclash-app-proxy',
  name: 'OpenClash 应用分流版',
  description:
    '迁移自 OpenClash-Rules app-proxy.ini（五层策略架构 / 32 策略组 / 37 精简二进制规则集，适合系统级分应用代理场景）。',
  tags: ['openclash-rules', 'app-proxy', 'anti-leak-dns'],
  includeAdBlock: false,
  excludedRuleSetIds: APP_PROXY_EXCLUDED_IDS,
});
