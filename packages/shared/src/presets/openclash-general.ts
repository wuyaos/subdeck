import type { TemplateIRv1 } from '../ir/schema';
import { buildOpenClashPreset } from './openclash-base';

export const OPENCLASH_GENERAL_TEMPLATE_IR: TemplateIRv1 = buildOpenClashPreset({
  presetOrigin: 'openclash-general',
  name: 'OpenClash 通用完整版',
  description:
    '迁移自 OpenClash-Rules general.ini（五层策略架构 / 33 策略组 / 42 精简二进制规则集，含美/日/台/狮四区 AI 故障转移、防泄露 DNS 与 QUIC 阻断）。',
  tags: ['openclash-rules', 'general', 'adblock', 'anti-leak-dns'],
  includeAdBlock: true,
  excludedRuleSetIds: new Set(),
});
