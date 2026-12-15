import type { RegionEmojiEntry } from './types';

/** 地区 emoji 匹配表分片 2/3（原 REGION_EMOJI_TABLE 第 40–79 项）。顺序即匹配优先级，由 index.ts 按序拼接，禁止重排。 */
export const REGION_EMOJI_PART_2: readonly RegionEmojiEntry[] = [
  {
    flag: '🇺🇦',
    zh: '乌克兰',
    en: '(?<![\\da-z.])(UA|UKR)(?!\\d*[a-z])|Ukraine',
  },
  {
    flag: '🇦🇿',
    zh: '阿塞拜疆',
    en: '(?<![\\da-z.])(AZE?)(?!\\d*[a-z])|Azerbaijan',
  },
  {
    flag: '🇰🇬',
    zh: '吉尔吉斯斯坦',
    en: '(?<![\\da-z.])(KGZ?)(?!\\d*[a-z])|Kyrgyzstan',
  },
  {
    flag: '🇰🇿',
    zh: '哈萨克斯坦',
    en: '(?<![\\da-z.])(KA?Z)(?!\\d*[a-z])|Kazakhstan',
  },
  {
    flag: '🇷🇸',
    zh: '塞尔维亚',
    en: '(?<![\\da-z.])(RS|SRB)(?!\\d*[a-z])|Serbia',
  },
  {
    flag: '🇺🇿',
    zh: '乌兹别克斯坦',
    en: '(?<![\\da-z.])(UZB?)(?!\\d*[a-z])|Uzbekistan',
  },
  {
    flag: '🇦🇷',
    zh: '阿根廷',
    en: '(?<![\\da-z.])(ARG?)(?!\\d*[a-z])|Argentina',
  },
  {
    flag: '🇲🇰',
    zh: '前南斯拉夫|马其顿',
    en: '(?<![\\da-z.])(MKD?)(?!\\d*[a-z])|Macedonia',
  },
  {
    flag: '🇸🇰',
    zh: '斯洛伐克',
    en: '(?<![\\da-z.])(SV?K)(?!\\d*[a-z])|Slovensko',
  },
  {
    flag: '🇻🇪',
    zh: '委内瑞拉',
    en: '(?<![\\da-z.])(VEN?)(?!\\d*[a-z])|Venezuela',
  },
  {
    flag: '🇬🇱',
    zh: '格陵兰',
    en: '(?<![\\da-z.])(GR?L)(?!\\d*[a-z])|Greenland',
  },
  {
    flag: '🇵🇸',
    zh: '巴勒斯坦',
    en: '(?<![\\da-z.])(PSE?)(?!\\d*[a-z])|Palestine',
  },
  {
    flag: '🇧🇬',
    zh: '保加利亚',
    en: '(?<![\\da-z.])(BGR?)(?!\\d*[a-z])|Bulgaria',
  },
  {
    flag: '🇨🇴',
    zh: '哥伦比亚',
    en: '(?<![\\da-z.])(COL?)(?!\\d*[a-z])|Colombia',
  },
  {
    flag: '🇬🇮',
    zh: '直布罗陀',
    en: '(?<![\\da-z.])(GIB?)(?!\\d*[a-z])|Gibraltar',
  },
  {
    flag: '🇬🇹',
    zh: '危地马拉',
    en: '(?<![\\da-z.])(GTM?)(?!\\d*[a-z])|Guatemala',
  },
  {
    flag: '🇦🇶',
    zh: '南极',
    en: '(?<![\\da-z.])(AQ|ATA)(?!\\d*[a-z])|Antarctica',
  },
  {
    flag: '🇲🇪',
    zh: '黑山',
    en: '(?<![\\da-z.])(MN?E)(?!\\d*[a-z])|Montenegro',
  },
  {
    flag: '🇿🇼',
    zh: '津巴布韦',
    en: '(?<![\\da-z.])(ZWE?)(?!\\d*[a-z])|Zimbabwe',
  },
  {
    flag: '🇰🇭',
    zh: '柬埔寨',
    en: '(?<![\\da-z.])(KHM?)(?!\\d*[a-z])|Cambodia',
  },
  {
    flag: '🇱🇹',
    zh: '立陶宛',
    en: '(?<![\\da-z.])(LTU?)(?!\\d*[a-z])|Lietuvos',
  },
  {
    flag: '🇲🇳',
    zh: '蒙古',
    en: '(?<![\\da-z.])(MNG?)(?!\\d*[a-z])|Mongolia',
  },
  {
    flag: '🇲🇾',
    zh: '马来',
    en: '(?<![\\da-z.])(MYS?)(?!\\d*[a-z])|Malaysia',
  },
  {
    flag: '🇵🇰',
    zh: '巴基斯坦',
    en: '(?<![\\da-z.])(PA?K)(?!\\d*[a-z])|Pakistan',
  },
  {
    flag: '🇵🇹',
    zh: '葡萄牙',
    en: '(?<![\\da-z.])(PR?T)(?!\\d*[a-z])|Portugal',
  },
  {
    flag: '🇸🇴',
    zh: '索马里',
    en: '(?<![\\da-z.])(SOM?)(?!\\d*[a-z])|Somalia',
  },
  {
    flag: '🇩🇰',
    zh: '丹麦',
    en: '(?<![\\da-z.])(DN?K)(?!\\d*[a-z])|Denmark',
  },
  {
    flag: '🇮🇸',
    zh: '冰岛',
    en: '(?<![\\da-z.])(ISL?)(?!\\d*[a-z])|Iceland',
  },
  {
    flag: '🇦🇱',
    zh: '阿尔巴尼亚',
    en: '(?<![\\da-z.])(ALB?)(?!\\d*[a-z])|Albania',
  },
  {
    flag: '🇧🇪',
    zh: '比利时',
    en: '(?<![\\da-z.])(BEL?)(?!\\d*[a-z])|Belgium',
  },
  {
    flag: '🇬🇪',
    zh: '格鲁吉亚',
    en: '(?<![\\da-z.])(GEO?)(?!\\d*[a-z])|Georgia',
  },
  {
    flag: '🇭🇷',
    zh: '克罗地亚',
    en: '(?<![\\da-z.])(HRV?)(?!\\d*[a-z])|Croatia',
  },
  {
    flag: '🇭🇺',
    zh: '匈牙利',
    en: '(?<![\\da-z.])(HUN?)(?!\\d*[a-z])|Hungary',
  },
  {
    flag: '🇲🇩',
    zh: '摩尔多瓦',
    en: '(?<![\\da-z.])(MDA?)(?!\\d*[a-z])|Moldova',
  },
  {
    flag: '🇳🇬',
    zh: '尼日利亚',
    en: '(?<![\\da-z.])(NGA?)(?!\\d*[a-z])|Nigeria',
  },
  {
    flag: '🇳🇿',
    zh: '新西兰',
    en: '(?<![\\da-z.])(NZL?)(?!\\d*[a-z])|Zealand',
  },
  {
    flag: '🇷🇴',
    zh: '罗马[尼利]亚',
    en: '(?<![\\da-z.])(ROU?)(?!\\d*[a-z])|Romania',
  },
  {
    flag: '🇧🇧',
    zh: '巴巴多斯',
    en: '(?<![\\da-z.])(BR?B)(?!\\d*[a-z])|Barbados',
  },
  {
    flag: '🇹🇳',
    zh: '突尼斯',
    en: '(?<![\\da-z.])(TU?N)(?!\\d*[a-z])|Tunisia',
  },
  {
    flag: '🇺🇾',
    zh: '乌拉圭',
    en: '(?<![\\da-z.])(UR?Y)(?!\\d*[a-z])|Uruguay',
  },
];
