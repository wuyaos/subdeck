import type { SpecialEmojiRule } from './types';

export const SPECIAL_EMOJI_RULES: readonly SpecialEmojiRule[] = [
  {
    id: 'tier0-info-prefix',
    tier: 0,
    pattern:
      '^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*(Data Left|Remain:|Traffic:|Expir[ey]|Reset|剩[余餘]流量|流量：|[到过過效]期|[时時][间間]|分割线|残り使用容量|有効期限|リセット|故障转移|距离下次重置|IPV6|重置|流量|用户|本站|漏洞|永久虚通路|车|邀|免翻|邀请|eevpn|域名|机场|刷新|禁止|备用登录|计划|面板|忘记|到期|套餐|官网|更多|关注|25倍率|http|增加|持续|渠道|购买|QQ|Ins|二手|^\\s*[\\u2300-\\u2BFF🀀-🧦]?\\s*[A-Za-z\\x80-\\u2000\\u2C00-\\u2FFF\\u3040-\\uFDFF\\uFE70-\\uFEFFＡ-Ｚａ-ｚ\\uFF65-\\uFFDC]*(: |：))',
    flags: 'u',
    emoji: 'ℹ',
  },
  {
    id: 'tier2b-zh-short-1',
    tier: '2b',
    pattern: '^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*(美)',
    flags: 'u',
    emoji: '🇺🇸',
  },
  {
    id: 'tier2b-zh-short-2',
    tier: '2b',
    pattern:
      '^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*([京沪滬申广廣深莞苏蘇杭厦廈海光川]德|德(?![\\u4E00-\\u9FFF]))',
    flags: 'u',
    emoji: '🇩🇪',
  },
  {
    id: 'tier2b-zh-short-3',
    tier: '2b',
    pattern:
      '^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*([京沪滬申广廣深莞苏蘇杭厦廈海光川]俄|俄(?![\\u4E00-\\u9FFF]))',
    flags: 'u',
    emoji: '🇷🇺',
  },
  {
    id: 'tier2b-zh-short-4',
    tier: '2b',
    pattern:
      '^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*([京沪滬申广廣深莞苏蘇杭厦廈海光川]印|印(?![\\u4E00-\\u9FFF]))',
    flags: 'u',
    emoji: '🇮🇳',
  },
  {
    id: 'tier2b-zh-short-5',
    tier: '2b',
    pattern: '^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*([韩韓])',
    flags: 'u',
    emoji: '🇰🇷',
  },
  {
    id: 'tier2b-zh-short-6',
    tier: '2b',
    pattern:
      '^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*([京沪滬申广廣深莞苏蘇杭厦廈海光川]日|(?<![\\d\\u4E00-\\u9FFF])日(?![\\u4E00-\\u9FFF]))',
    flags: 'u',
    emoji: '🇯🇵',
  },
  {
    id: 'tier2b-zh-short-7',
    tier: '2b',
    pattern:
      '^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*([京沪滬申广廣深莞苏蘇杭厦廈海光川]新|(?<![\\u4E00-\\u9FFF])新(?![\\u4E00-\\u9FFF]))',
    flags: 'u',
    emoji: '🇸🇬',
  },
  {
    id: 'tier2b-zh-short-8',
    tier: '2b',
    pattern:
      '^(?!.*(?!🇨🇳)[\\u{1F1E6}-\\u{1F1FF}]{2}).*([京沪滬申广廣深莞苏蘇杭厦廈海光川][台臺]|[台臺](?![\\u4E00-\\u9FFF]))',
    flags: 'u',
    emoji: '🇹🇼',
  },
  {
    id: 'tier2b-zh-short-9',
    tier: '2b',
    pattern: '^(?!.*(?!🇨🇳)[\\u{1F1E6}-\\u{1F1FF}]{2}).*(港)',
    flags: 'u',
    emoji: '🇭🇰',
  },
  {
    id: 'tier4-en-short-1',
    tier: 4,
    pattern: '^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2})(?:h(?![a-z]))',
    flags: 'iu',
    emoji: '🇭🇰',
  },
  {
    id: 'tier4-en-short-2',
    tier: 4,
    pattern: '^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2})(?:t(?![a-z]))',
    flags: 'iu',
    emoji: '🇹🇼',
  },
  {
    id: 'tier4-en-short-3',
    tier: 4,
    pattern: '^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2})(?:j(?![a-z]))',
    flags: 'iu',
    emoji: '🇯🇵',
  },
  {
    id: 'tier5-cn-fallback-1',
    tier: 5,
    pattern:
      '^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*(中[国國]|[广廣贵貴]州|深圳|北京|上海|[广廣山][东東西]|[河湖][北南]|天津|重[庆慶]|[辽遼][宁寧]|吉林|黑[龙龍]江|江[苏蘇西]|浙江|安徽|福建|[海云雲]南|四川|[陕陝]西|甘[肃肅]|青海|[内內]蒙古|西藏|[宁寧]夏|新疆)',
    flags: 'u',
    emoji: '🇨🇳',
  },
  {
    id: 'tier5-cn-fallback-2',
    tier: 5,
    pattern: '^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*(?:(?<![\\da-z.])CH?N(?!\\d*[a-z])|China)',
    flags: 'iu',
    emoji: '🇨🇳',
  },
  {
    id: 'tier6-info-fallback',
    tier: 6,
    pattern:
      '^(?!.*([\\u{1F1E6}-\\u{1F1FF}]{2}|ℹ)).*(官.?网|官方|产品|平台|勿连|修复|恢复|更新|地址|网站|网址|域名|网域|浏览器|导航|群|裙|聊|频道|电报|飞机|扣|微信|售后|客服|工单|联系|使用|购买|续费|公告|版本|出现|没网|情况|开通|数量|注|说明|通知|去除|@|(?:(?<![\\da-z])(tg|telegram|t\\.me|qq?|vx?|wx)(?!\\d*[a-z])))',
    flags: 'iu',
    emoji: 'ℹ',
  },
];
