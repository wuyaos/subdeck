import type { RegionEmojiEntry } from './types';

/** 地区 emoji 匹配表分片 1/3（原 REGION_EMOJI_TABLE 第 0–39 项）。顺序即匹配优先级，由 index.ts 按序拼接，禁止重排。 */
export const REGION_EMOJI_PART_1: readonly RegionEmojiEntry[] = [
  {
    flag: '🇺🇸',
    zh: '美[国國]|华盛顿|波特兰|达拉斯|俄勒冈|凤凰城|菲尼克斯|费利蒙|弗里蒙特|硅谷|旧金山|拉斯维加斯|洛杉|圣何塞|圣荷西|圣塔?克拉拉|西雅图|芝加哥|哥伦布|纽约|阿什本',
    en: '(?<![\\da-z.])(USA?)(?!\\d*[a-z])|America|United[^a-z]*States|Washington|Portland|Dallas|Oregon|Phoenix|Fremont|Valley|Francisco|Vegas|Los[^a-z]*Angeles|San[^a-z]*Jose|Santa[^a-z]*Clara|Seattle|Chicago|Columbus|York|Ashburn',
  },
  {
    flag: '🇭🇰',
    allowCN: true,
    zh: '香港',
    en: '(?<![\\da-z.])(HKG?|CMI|HGC|HKT|HKBN|WTT|PCCW)(?!\\d*[a-z])|Hong',
  },
  {
    flag: '🇯🇵',
    zh: '日本|东京|大阪|名古屋|埼玉',
    en: '(?<![\\da-z.])(JPN?)(?!\\d*[a-z])|Japan|Tokyo|Osaka|Nagoya|Saitama',
  },
  {
    flag: '🇸🇬',
    zh: '新加坡|[狮獅]城',
    en: '(?<![\\da-z.])(SGP?)(?!\\d*[a-z])|Singapore',
  },
  {
    flag: '🇹🇼',
    allowCN: true,
    zh: '[台臺][湾灣]|新[北竹]|彰化',
    en: '(?<![\\da-z.])(TWN?|CHT|HiNet)(?!\\d*[a-z])|Taiwan',
  },
  {
    flag: '🇷🇺',
    zh: '俄[国國]|俄[罗羅]斯|莫斯科|圣彼得堡|西伯利亚|伯力|哈巴罗夫斯克',
    en: '(?<![\\da-z.])(RUS?)(?!\\d*[a-z])|Russia|Moscow|Petersburg|Siberia|Khabarovsk',
  },
  {
    flag: '🇬🇧',
    zh: '英[国國]|伦敦|加的夫',
    en: '(?<![\\da-z.])(UK|GBR?)(?!\\d*[a-z])|Kingdom|England|London|Cardiff',
  },
  {
    flag: '🇨🇦',
    zh: '加拿大|[枫楓][叶葉]|多伦多|蒙特利尔|温哥华',
    en: '(?<![\\da-z.])(CAN?)(?!\\d*[a-z])|Canada|Toronto|Montreal|Vancouver',
  },
  {
    flag: '🇫🇷',
    zh: '法[国國]|巴黎|马赛',
    en: '(?<![\\da-z.])(FRA?)(?!\\d*[a-z])|France|Paris|Marseille|Marselha',
  },
  {
    flag: '🇰🇵',
    zh: '朝[鲜鮮]',
    en: '(?<![\\da-z.])(KP|PRK)(?!\\d*[a-z])|North[^a-z]*Korea',
  },
  {
    flag: '🇰🇷',
    zh: '[韩韓][国國]|首尔|春川',
    en: '(?<![\\da-z.])(KO?R)(?!\\d*[a-z])|Korea|Seoul|Chuncheon',
  },
  {
    flag: '🇩🇪',
    zh: '德[国國]|法兰克福',
    en: '(?<![\\da-z.])(DEU?)(?!\\d*[a-z])|Germany|Frankfurt',
  },
  {
    flag: '🇮🇳',
    zh: '印度|孟买|加尔各答|贾坎德|泰米尔纳德|海得拉巴',
    en: '(?<![\\da-z.])(IND?)(?!\\d*[a-z])|India|Mumbai|Kolkata|Jharkhand|Tamil|Hyderabad',
  },
  {
    flag: '🇮🇱',
    zh: '以色列|耶路撒冷',
    en: '(?<![\\da-z.])(IL|ISR)(?!\\d*[a-z])|Israel|Jerusalem|Yerushalayim',
  },
  {
    flag: '🇦🇺',
    zh: '澳大利[亚亞]|澳洲|悉尼|墨尔本',
    en: '(?<![\\da-z.])(AUS?)(?!\\d*[a-z])|Australia|Sydney|Melbourne',
  },
  {
    flag: '🇦🇪',
    zh: '阿联酋|迪拜|阿布扎比',
    en: '(?<![\\da-z.])(AR?E|UAE)(?!\\d*[a-z])|Emirates|Dubai|Dhabi',
  },
  {
    flag: '🇧🇦',
    zh: '波黑|波[士斯]尼亚|[黑赫]塞哥维[纳那]',
    en: '(?<![\\da-z.])(BA|BIH)(?!\\d*[a-z])|Bosnia|Herzegovina',
  },
  {
    flag: '🇧🇷',
    zh: '巴西|圣保罗|维涅杜',
    en: '(?<![\\da-z.])(BRA?)(?!\\d*[a-z])|Brazil|Paulo|Vinhedo',
  },
  {
    flag: '🇲🇴',
    allowCN: true,
    zh: '澳[门門]',
    en: '(?<![\\da-z.])(MO|MAC|CTM)(?!\\d*[a-z])|Macao',
  },
  {
    flag: '🇿🇦',
    zh: '南非|约(翰内斯)?堡',
    en: '(?<![\\da-z.])(ZAF?)(?!\\d*[a-z])|Africa|Johannesburg',
  },
  {
    flag: '🇨🇭',
    zh: '瑞士|苏黎世',
    en: '(?<![\\da-z.])(CHE?)(?!\\d*[a-z])|Switzerland|Zurich',
  },
  {
    flag: '🇮🇪',
    zh: '爱尔兰|都柏林',
    en: '(?<![\\da-z.])(IE|IRL)(?!\\d*[a-z])|Ireland|Dublin',
  },
  {
    flag: '🇮🇩',
    zh: '印尼|印度尼西亚|雅加达',
    en: '(?<![\\da-z.])(IDN?)(?!\\d*[a-z])|Indonesia|Jakarta',
  },
  {
    flag: '🇬🇶',
    zh: '赤道几内亚',
    en: '(?<![\\da-z.])(GN?Q)(?!\\d*[a-z])|Equatorial.*Guinea',
  },
  {
    flag: '🇫🇮',
    zh: '芬兰|赫尔辛基',
    en: '(?<![\\da-z.])(FIN?)(?!\\d*[a-z])|Finland|Helsinki',
  },
  {
    flag: '🇹🇭',
    zh: '泰国|曼谷',
    en: '(?<![\\da-z.])(THA?)(?!\\d*[a-z])|Thailand|Bangkok',
  },
  {
    flag: '🇲🇽',
    zh: '墨西哥|克雷塔罗',
    en: '(?<![\\da-z.])(ME?X)(?!\\d*[a-z])|Mexico|Queretaro',
  },
  {
    flag: '🇸🇪',
    zh: '瑞典|斯德哥尔摩',
    en: '(?<![\\da-z.])(SW?E)(?!\\d*[a-z])|Sweden|Stockholm',
  },
  {
    flag: '🇹🇷',
    zh: '土耳其|伊斯坦布尔',
    en: '(?<![\\da-z.])(TU?R)(?!\\d*[a-z])|Turkey|Istanbul',
  },
  {
    flag: '🇸🇦',
    zh: '沙特|吉达',
    en: '(?<![\\da-z.])(SAU?)(?!\\d*[a-z])|Arabia|J[eu]dda',
  },
  {
    flag: '🇱🇰',
    zh: '斯里兰卡',
    en: '(?<![\\da-z.])(LKA?)(?!\\d*[a-z])|Sri[^a-z]*Lanka',
  },
  {
    flag: '🇦🇹',
    zh: '奥地利|维也纳',
    en: '(?<![\\da-z.])(AU?T)(?!\\d*[a-z])|Austria|Vienna',
  },
  {
    flag: '🇴🇲',
    zh: '阿曼|马斯喀特',
    en: '(?<![\\da-z.])(OMN?)(?!\\d*[a-z])|Oman|Muscat',
  },
  {
    flag: '🇪🇸',
    zh: '西班牙|马德里',
    en: '(?<![\\da-z.])(ESP?)(?!\\d*[a-z])|Spain|Madrid',
  },
  {
    flag: '🇸🇮',
    zh: '斯洛文尼亚',
    en: '(?<![\\da-z.])(SI|SVN)(?!\\d*[a-z])|Slovenia',
  },
  {
    flag: '🇳🇱',
    zh: '荷兰|阿姆斯特丹',
    en: '(?<![\\da-z.])(NLD?)(?!\\d*[a-z])|Netherlands',
  },
  {
    flag: '🇪🇪',
    zh: '爱沙尼亚',
    en: '(?<![\\da-z.])(EE|EST)(?!\\d*[a-z])|Estonia',
  },
  {
    flag: '🇮🇹',
    zh: '意大利|米兰',
    en: '(?<![\\da-z.])(ITA?)(?!\\d*[a-z])|Italy|Milan',
  },
  {
    flag: '🇱🇺',
    zh: '卢森堡',
    en: '(?<![\\da-z.])(LUX?)(?!\\d*[a-z])|Luxembo?urg',
  },
  {
    flag: '🇵🇭',
    zh: '菲律宾',
    en: '(?<![\\da-z.])(PHL?)(?!\\d*[a-z])|Philippines',
  },
];
