import type { TemplateIRv1 } from '../ir/schema';
import { buildOpenClashPreset } from './openclash-base';

export const OPENCLASH_GENERAL_TEMPLATE_IR: TemplateIRv1 = buildOpenClashPreset({
  presetOrigin: 'openclash-general',
  name: 'OpenClash 通用完整版',
  description:
    '迁移自 OpenClash-Rules general.ini（28 策略组 / 46 规则集，含广告拦截与防泄露 DNS）。',
  tags: ['openclash-rules', 'general', 'adblock', 'anti-leak-dns'],
  includeAdBlock: true,
  excludedRuleSetIds: new Set(),
});
