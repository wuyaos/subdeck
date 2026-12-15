import type { RegionEmojiEntry } from './types';

/** 地区 emoji 匹配表分片 3/3（原 REGION_EMOJI_TABLE 第 80–115 项）。顺序即匹配优先级，由 index.ts 按序拼接，禁止重排。 */
export const REGION_EMOJI_PART_3: readonly RegionEmojiEntry[] = [
  {
    flag: '🇻🇳',
    zh: '越南',
    en: '(?<![\\da-z.])(VNM?)(?!\\d*[a-z])|Vietnam',
  },
  {
    flag: '🇪🇨',
    zh: '厄瓜多尔',
    en: '(?<![\\da-z.])(ECU?)(?!\\d*[a-z])|Ecuador',
  },
  {
    flag: '🇲🇦',
    zh: '摩洛哥',
    en: '(?<![\\da-z.])(MAR?)(?!\\d*[a-z])|Morocco',
  },
  {
    flag: '🇦🇲',
    zh: '亚美尼亚',
    en: '(?<![\\da-z.])(AR?M)(?!\\d*[a-z])|Armenia',
  },
  {
    flag: '🇲🇲',
    zh: '缅甸',
    en: '(?<![\\da-z.])(MMR?)(?!\\d*[a-z])|Myanmar',
  },
  {
    flag: '🇵🇱',
    zh: '波兰',
    en: '(?<![\\da-z.])(PO?L)(?!\\d*[a-z])|Poland',
  },
  {
    flag: '🇨🇾',
    zh: '塞浦路斯',
    en: '(?<![\\da-z.])(CYP?)(?!\\d*[a-z])|Cyprus',
  },
  {
    flag: '🇪🇺',
    zh: '欧洲',
    en: '(?<![\\da-z.])(EUE?)(?!\\d*[a-z])|Europe',
  },
  {
    flag: '🇬🇷',
    zh: '希腊',
    en: '(?<![\\da-z.])(GRC?)(?!\\d*[a-z])|Greece',
  },
  {
    flag: '🇯🇴',
    zh: '约旦',
    en: '(?<![\\da-z.])(JOR?)(?!\\d*[a-z])|Jordan',
  },
  {
    flag: '🇱🇻',
    zh: '拉脱维亚',
    en: '(?<![\\da-z.])(LVA?)(?!\\d*[a-z])|Latvia',
  },
  {
    flag: '🇳🇴',
    zh: '挪威',
    en: '(?<![\\da-z.])(NOR?)(?!\\d*[a-z])|Norway',
  },
  {
    flag: '🇵🇦',
    zh: '巴拿马',
    en: '(?<![\\da-z.])(PAN?)(?!\\d*[a-z])|Panama',
  },
  {
    flag: '🇵🇷',
    zh: '波多黎各',
    en: '(?<![\\da-z.])(PRI?)(?!\\d*[a-z])|Puerto',
  },
  {
    flag: '🇧🇩',
    zh: '孟加拉',
    en: '(?<![\\da-z.])(BG?D)(?!\\d*[a-z])|Bengal',
  },
  {
    flag: '🇧🇳',
    zh: '[文汶]莱',
    en: '(?<![\\da-z.])(BR?N)(?!\\d*[a-z])|Brunei',
  },
  {
    flag: '🇧🇿',
    zh: '伯利兹',
    en: '(?<![\\da-z.])(BL?Z)(?!\\d*[a-z])|Belize',
  },
  {
    flag: '🇧🇹',
    zh: '不丹',
    en: '(?<![\\da-z.])(BTN?)(?!\\d*[a-z])|Bhutan',
  },
  {
    flag: '🇨🇱',
    zh: '智利',
    en: '(?<![\\da-z.])(CH?L)(?!\\d*[a-z])|Chile',
  },
  {
    flag: '🇨🇷',
    zh: '哥斯达黎加',
    en: '(?<![\\da-z.])(CRI?)(?!\\d*[a-z])|Costa',
  },
  {
    flag: '🇨🇿',
    zh: '捷克',
    en: '(?<![\\da-z.])(CZE?)(?!\\d*[a-z])|Czech',
  },
  {
    flag: '🇪🇬',
    zh: '埃及',
    en: '(?<![\\da-z.])(EGY?)(?!\\d*[a-z])|Egypt',
  },
  {
    flag: '🇰🇪',
    zh: '肯尼亚',
    en: '(?<![\\da-z.])(KEN?)(?!\\d*[a-z])|Kenya',
  },
  {
    flag: '🇳🇵',
    zh: '尼泊尔',
    en: '(?<![\\da-z.])(NPL?)(?!\\d*[a-z])|Nepal',
  },
  {
    flag: '🇮🇲',
    zh: '马恩岛|曼岛',
    en: '(?<![\\da-z.])(IMN?)(?!\\d*[a-z])|Mann',
  },
  {
    flag: '🇻🇦',
    zh: '梵蒂冈',
    en: '(?<![\\da-z.])(VAT?)(?!\\d*[a-z])|Vatican',
  },
  {
    flag: '🇮🇷',
    zh: '伊朗',
    en: '(?<![\\da-z.])(IRN?)(?!\\d*[a-z])|Iran',
  },
  {
    flag: '🇵🇪',
    zh: '秘鲁',
    en: '(?<![\\da-z.])(PER?)(?!\\d*[a-z])|Peru',
  },
  {
    flag: '🇱🇦',
    zh: '老挝|寮国',
    en: '(?<![\\da-z.])(LAO?)(?!\\d*[a-z])|Lao',
  },
  {
    flag: '🇷🇼',
    zh: '卢旺达',
    en: '(?<![\\da-z.])(RWA?)(?!\\d*[a-z])|Rwanda',
  },
  {
    flag: '🇹🇱',
    zh: '东帝汶',
    en: '(?<![\\da-z.])(TLS?)(?!\\d*[a-z])|Timor',
  },
  {
    flag: '🇦🇴',
    zh: '安哥拉',
    en: '(?<![\\da-z.])(AG?O)(?!\\d*[a-z])|Angola',
  },
  {
    flag: '🇶🇦',
    zh: '卡塔尔',
    en: '(?<![\\da-z.])(QAT?)(?!\\d*[a-z])|Qatar',
  },
  {
    flag: '🇱🇾',
    zh: '利比亚',
    en: '(?<![\\da-z.])(LB?Y)(?!\\d*[a-z])|Libya',
  },
  {
    flag: '🇧🇭',
    zh: '巴林',
    en: '(?<![\\da-z.])(BHR?)(?!\\d*[a-z])|Bahrain',
  },
  {
    flag: '🇫🇯',
    zh: '斐济',
    en: '(?<![\\da-z.])(FJI?)(?!\\d*[a-z])|Fiji',
  },
];
