/**
 * Programmatically extracted from OpenClash-Rules/config/general.ini.
 * Compact O(N) representation (116 regions + 16 special rules) with JS/V8/workerd-safe regexes.
 * Emitted US flag is normalized to 🇺🇸 (U+1F1FA U+1F1F8) while matching both 🇺🇸 and 🇺🇲.
 */

export interface RegionEmojiEntry {
  readonly flag: string;
  readonly allowCN?: boolean;
  readonly zh: string;
  readonly en: string;
}

export interface SpecialEmojiRule {
  readonly id: string;
  readonly tier: 0 | '2b' | 4 | 5 | 6;
  readonly pattern: string;
  readonly flags: 'u' | 'iu';
  readonly emoji: string;
}

export interface RegexSpec {
  readonly pattern: string;
  readonly flags: 'u' | 'iu';
}

export interface RenameRegexSpec extends RegexSpec {
  readonly replace: string;
}

export const EXCLUDE_REMARKS: RegexSpec = {
  "pattern": "(GB|Traffic|Expire|Premium|频道|订阅|ISP|流量|到期|重置|用户|官网|Data Left|Remain:|Traffic:|Expir[ey]|(\\d[\\d.]*\\s*[MG]B[^\\dA-Za-z]+|[:：]\\s*)\\d[\\d.]*\\s*GB(?![\\dA-Za-z])|流量|剩[余餘]|[到过過效]期|重置|Reset|リセット|域名|机场|官网|本站|计划|面板|到期|套餐|更多|关注|购买|QQ|测试|客户端|续费|说明|网址|网站|(?:https?:\\/\\/[^\\s]+|www\\.[a-zA-Z0-9-]+\\.[a-zA-Z]{2,}|[a-zA-Z0-9-]+\\.(com|net|org|io|cn|xyz|me|top|site|online|tech|dev)))",
  "flags": "iu"
};

export const FLAG_FRONTING_RENAME: RenameRegexSpec = {
  "pattern": "^(?!(?:\\[[A-Za-z0-9_-]+\\]\\s*)?[\\u{1F1E6}-\\u{1F1FF}]{2})((?:\\[[A-Za-z0-9_-]+\\]\\s*)?)(.*?)([\\u{1F1E6}-\\u{1F1FF}]{2})\\s*(.*)$",
  "flags": "u",
  "replace": "$1$3 $2$4"
};

export const REGION_EMOJI_TABLE: readonly RegionEmojiEntry[] = [
  {
    "flag": "🇺🇸",
    "zh": "美[国國]|华盛顿|波特兰|达拉斯|俄勒冈|凤凰城|菲尼克斯|费利蒙|弗里蒙特|硅谷|旧金山|拉斯维加斯|洛杉|圣何塞|圣荷西|圣塔?克拉拉|西雅图|芝加哥|哥伦布|纽约|阿什本",
    "en": "(?<![\\da-z.])(USA?)(?!\\d*[a-z])|America|United[^a-z]*States|Washington|Portland|Dallas|Oregon|Phoenix|Fremont|Valley|Francisco|Vegas|Los[^a-z]*Angeles|San[^a-z]*Jose|Santa[^a-z]*Clara|Seattle|Chicago|Columbus|York|Ashburn"
  },
  {
    "flag": "🇭🇰",
    "allowCN": true,
    "zh": "香港",
    "en": "(?<![\\da-z.])(HKG?|CMI|HGC|HKT|HKBN|WTT|PCCW)(?!\\d*[a-z])|Hong"
  },
  {
    "flag": "🇯🇵",
    "zh": "日本|东京|大阪|名古屋|埼玉",
    "en": "(?<![\\da-z.])(JPN?)(?!\\d*[a-z])|Japan|Tokyo|Osaka|Nagoya|Saitama"
  },
  {
    "flag": "🇸🇬",
    "zh": "新加坡|[狮獅]城",
    "en": "(?<![\\da-z.])(SGP?)(?!\\d*[a-z])|Singapore"
  },
  {
    "flag": "🇹🇼",
    "allowCN": true,
    "zh": "[台臺][湾灣]|新[北竹]|彰化",
    "en": "(?<![\\da-z.])(TWN?|CHT|HiNet)(?!\\d*[a-z])|Taiwan"
  },
  {
    "flag": "🇷🇺",
    "zh": "俄[国國]|俄[罗羅]斯|莫斯科|圣彼得堡|西伯利亚|伯力|哈巴罗夫斯克",
    "en": "(?<![\\da-z.])(RUS?)(?!\\d*[a-z])|Russia|Moscow|Petersburg|Siberia|Khabarovsk"
  },
  {
    "flag": "🇬🇧",
    "zh": "英[国國]|伦敦|加的夫",
    "en": "(?<![\\da-z.])(UK|GBR?)(?!\\d*[a-z])|Kingdom|England|London|Cardiff"
  },
  {
    "flag": "🇨🇦",
    "zh": "加拿大|[枫楓][叶葉]|多伦多|蒙特利尔|温哥华",
    "en": "(?<![\\da-z.])(CAN?)(?!\\d*[a-z])|Canada|Toronto|Montreal|Vancouver"
  },
  {
    "flag": "🇫🇷",
    "zh": "法[国國]|巴黎|马赛",
    "en": "(?<![\\da-z.])(FRA?)(?!\\d*[a-z])|France|Paris|Marseille|Marselha"
  },
  {
    "flag": "🇰🇵",
    "zh": "朝[鲜鮮]",
    "en": "(?<![\\da-z.])(KP|PRK)(?!\\d*[a-z])|North[^a-z]*Korea"
  },
  {
    "flag": "🇰🇷",
    "zh": "[韩韓][国國]|首尔|春川",
    "en": "(?<![\\da-z.])(KO?R)(?!\\d*[a-z])|Korea|Seoul|Chuncheon"
  },
  {
    "flag": "🇩🇪",
    "zh": "德[国國]|法兰克福",
    "en": "(?<![\\da-z.])(DEU?)(?!\\d*[a-z])|Germany|Frankfurt"
  },
  {
    "flag": "🇮🇳",
    "zh": "印度|孟买|加尔各答|贾坎德|泰米尔纳德|海得拉巴",
    "en": "(?<![\\da-z.])(IND?)(?!\\d*[a-z])|India|Mumbai|Kolkata|Jharkhand|Tamil|Hyderabad"
  },
  {
    "flag": "🇮🇱",
    "zh": "以色列|耶路撒冷",
    "en": "(?<![\\da-z.])(IL|ISR)(?!\\d*[a-z])|Israel|Jerusalem|Yerushalayim"
  },
  {
    "flag": "🇦🇺",
    "zh": "澳大利[亚亞]|澳洲|悉尼|墨尔本",
    "en": "(?<![\\da-z.])(AUS?)(?!\\d*[a-z])|Australia|Sydney|Melbourne"
  },
  {
    "flag": "🇦🇪",
    "zh": "阿联酋|迪拜|阿布扎比",
    "en": "(?<![\\da-z.])(AR?E|UAE)(?!\\d*[a-z])|Emirates|Dubai|Dhabi"
  },
  {
    "flag": "🇧🇦",
    "zh": "波黑|波[士斯]尼亚|[黑赫]塞哥维[纳那]",
    "en": "(?<![\\da-z.])(BA|BIH)(?!\\d*[a-z])|Bosnia|Herzegovina"
  },
  {
    "flag": "🇧🇷",
    "zh": "巴西|圣保罗|维涅杜",
    "en": "(?<![\\da-z.])(BRA?)(?!\\d*[a-z])|Brazil|Paulo|Vinhedo"
  },
  {
    "flag": "🇲🇴",
    "allowCN": true,
    "zh": "澳[门門]",
    "en": "(?<![\\da-z.])(MO|MAC|CTM)(?!\\d*[a-z])|Macao"
  },
  {
    "flag": "🇿🇦",
    "zh": "南非|约(翰内斯)?堡",
    "en": "(?<![\\da-z.])(ZAF?)(?!\\d*[a-z])|Africa|Johannesburg"
  },
  {
    "flag": "🇨🇭",
    "zh": "瑞士|苏黎世",
    "en": "(?<![\\da-z.])(CHE?)(?!\\d*[a-z])|Switzerland|Zurich"
  },
  {
    "flag": "🇮🇪",
    "zh": "爱尔兰|都柏林",
    "en": "(?<![\\da-z.])(IE|IRL)(?!\\d*[a-z])|Ireland|Dublin"
  },
  {
    "flag": "🇮🇩",
    "zh": "印尼|印度尼西亚|雅加达",
    "en": "(?<![\\da-z.])(IDN?)(?!\\d*[a-z])|Indonesia|Jakarta"
  },
  {
    "flag": "🇬🇶",
    "zh": "赤道几内亚",
    "en": "(?<![\\da-z.])(GN?Q)(?!\\d*[a-z])|Equatorial.*Guinea"
  },
  {
    "flag": "🇫🇮",
    "zh": "芬兰|赫尔辛基",
    "en": "(?<![\\da-z.])(FIN?)(?!\\d*[a-z])|Finland|Helsinki"
  },
  {
    "flag": "🇹🇭",
    "zh": "泰国|曼谷",
    "en": "(?<![\\da-z.])(THA?)(?!\\d*[a-z])|Thailand|Bangkok"
  },
  {
    "flag": "🇲🇽",
    "zh": "墨西哥|克雷塔罗",
    "en": "(?<![\\da-z.])(ME?X)(?!\\d*[a-z])|Mexico|Queretaro"
  },
  {
    "flag": "🇸🇪",
    "zh": "瑞典|斯德哥尔摩",
    "en": "(?<![\\da-z.])(SW?E)(?!\\d*[a-z])|Sweden|Stockholm"
  },
  {
    "flag": "🇹🇷",
    "zh": "土耳其|伊斯坦布尔",
    "en": "(?<![\\da-z.])(TU?R)(?!\\d*[a-z])|Turkey|Istanbul"
  },
  {
    "flag": "🇸🇦",
    "zh": "沙特|吉达",
    "en": "(?<![\\da-z.])(SAU?)(?!\\d*[a-z])|Arabia|J[eu]dda"
  },
  {
    "flag": "🇱🇰",
    "zh": "斯里兰卡",
    "en": "(?<![\\da-z.])(LKA?)(?!\\d*[a-z])|Sri[^a-z]*Lanka"
  },
  {
    "flag": "🇦🇹",
    "zh": "奥地利|维也纳",
    "en": "(?<![\\da-z.])(AU?T)(?!\\d*[a-z])|Austria|Vienna"
  },
  {
    "flag": "🇴🇲",
    "zh": "阿曼|马斯喀特",
    "en": "(?<![\\da-z.])(OMN?)(?!\\d*[a-z])|Oman|Muscat"
  },
  {
    "flag": "🇪🇸",
    "zh": "西班牙|马德里",
    "en": "(?<![\\da-z.])(ESP?)(?!\\d*[a-z])|Spain|Madrid"
  },
  {
    "flag": "🇸🇮",
    "zh": "斯洛文尼亚",
    "en": "(?<![\\da-z.])(SI|SVN)(?!\\d*[a-z])|Slovenia"
  },
  {
    "flag": "🇳🇱",
    "zh": "荷兰|阿姆斯特丹",
    "en": "(?<![\\da-z.])(NLD?)(?!\\d*[a-z])|Netherlands"
  },
  {
    "flag": "🇪🇪",
    "zh": "爱沙尼亚",
    "en": "(?<![\\da-z.])(EE|EST)(?!\\d*[a-z])|Estonia"
  },
  {
    "flag": "🇮🇹",
    "zh": "意大利|米兰",
    "en": "(?<![\\da-z.])(ITA?)(?!\\d*[a-z])|Italy|Milan"
  },
  {
    "flag": "🇱🇺",
    "zh": "卢森堡",
    "en": "(?<![\\da-z.])(LUX?)(?!\\d*[a-z])|Luxembo?urg"
  },
  {
    "flag": "🇵🇭",
    "zh": "菲律宾",
    "en": "(?<![\\da-z.])(PHL?)(?!\\d*[a-z])|Philippines"
  },
  {
    "flag": "🇺🇦",
    "zh": "乌克兰",
    "en": "(?<![\\da-z.])(UA|UKR)(?!\\d*[a-z])|Ukraine"
  },
  {
    "flag": "🇦🇿",
    "zh": "阿塞拜疆",
    "en": "(?<![\\da-z.])(AZE?)(?!\\d*[a-z])|Azerbaijan"
  },
  {
    "flag": "🇰🇬",
    "zh": "吉尔吉斯斯坦",
    "en": "(?<![\\da-z.])(KGZ?)(?!\\d*[a-z])|Kyrgyzstan"
  },
  {
    "flag": "🇰🇿",
    "zh": "哈萨克斯坦",
    "en": "(?<![\\da-z.])(KA?Z)(?!\\d*[a-z])|Kazakhstan"
  },
  {
    "flag": "🇷🇸",
    "zh": "塞尔维亚",
    "en": "(?<![\\da-z.])(RS|SRB)(?!\\d*[a-z])|Serbia"
  },
  {
    "flag": "🇺🇿",
    "zh": "乌兹别克斯坦",
    "en": "(?<![\\da-z.])(UZB?)(?!\\d*[a-z])|Uzbekistan"
  },
  {
    "flag": "🇦🇷",
    "zh": "阿根廷",
    "en": "(?<![\\da-z.])(ARG?)(?!\\d*[a-z])|Argentina"
  },
  {
    "flag": "🇲🇰",
    "zh": "前南斯拉夫|马其顿",
    "en": "(?<![\\da-z.])(MKD?)(?!\\d*[a-z])|Macedonia"
  },
  {
    "flag": "🇸🇰",
    "zh": "斯洛伐克",
    "en": "(?<![\\da-z.])(SV?K)(?!\\d*[a-z])|Slovensko"
  },
  {
    "flag": "🇻🇪",
    "zh": "委内瑞拉",
    "en": "(?<![\\da-z.])(VEN?)(?!\\d*[a-z])|Venezuela"
  },
  {
    "flag": "🇬🇱",
    "zh": "格陵兰",
    "en": "(?<![\\da-z.])(GR?L)(?!\\d*[a-z])|Greenland"
  },
  {
    "flag": "🇵🇸",
    "zh": "巴勒斯坦",
    "en": "(?<![\\da-z.])(PSE?)(?!\\d*[a-z])|Palestine"
  },
  {
    "flag": "🇧🇬",
    "zh": "保加利亚",
    "en": "(?<![\\da-z.])(BGR?)(?!\\d*[a-z])|Bulgaria"
  },
  {
    "flag": "🇨🇴",
    "zh": "哥伦比亚",
    "en": "(?<![\\da-z.])(COL?)(?!\\d*[a-z])|Colombia"
  },
  {
    "flag": "🇬🇮",
    "zh": "直布罗陀",
    "en": "(?<![\\da-z.])(GIB?)(?!\\d*[a-z])|Gibraltar"
  },
  {
    "flag": "🇬🇹",
    "zh": "危地马拉",
    "en": "(?<![\\da-z.])(GTM?)(?!\\d*[a-z])|Guatemala"
  },
  {
    "flag": "🇦🇶",
    "zh": "南极",
    "en": "(?<![\\da-z.])(AQ|ATA)(?!\\d*[a-z])|Antarctica"
  },
  {
    "flag": "🇲🇪",
    "zh": "黑山",
    "en": "(?<![\\da-z.])(MN?E)(?!\\d*[a-z])|Montenegro"
  },
  {
    "flag": "🇿🇼",
    "zh": "津巴布韦",
    "en": "(?<![\\da-z.])(ZWE?)(?!\\d*[a-z])|Zimbabwe"
  },
  {
    "flag": "🇰🇭",
    "zh": "柬埔寨",
    "en": "(?<![\\da-z.])(KHM?)(?!\\d*[a-z])|Cambodia"
  },
  {
    "flag": "🇱🇹",
    "zh": "立陶宛",
    "en": "(?<![\\da-z.])(LTU?)(?!\\d*[a-z])|Lietuvos"
  },
  {
    "flag": "🇲🇳",
    "zh": "蒙古",
    "en": "(?<![\\da-z.])(MNG?)(?!\\d*[a-z])|Mongolia"
  },
  {
    "flag": "🇲🇾",
    "zh": "马来",
    "en": "(?<![\\da-z.])(MYS?)(?!\\d*[a-z])|Malaysia"
  },
  {
    "flag": "🇵🇰",
    "zh": "巴基斯坦",
    "en": "(?<![\\da-z.])(PA?K)(?!\\d*[a-z])|Pakistan"
  },
  {
    "flag": "🇵🇹",
    "zh": "葡萄牙",
    "en": "(?<![\\da-z.])(PR?T)(?!\\d*[a-z])|Portugal"
  },
  {
    "flag": "🇸🇴",
    "zh": "索马里",
    "en": "(?<![\\da-z.])(SOM?)(?!\\d*[a-z])|Somalia"
  },
  {
    "flag": "🇩🇰",
    "zh": "丹麦",
    "en": "(?<![\\da-z.])(DN?K)(?!\\d*[a-z])|Denmark"
  },
  {
    "flag": "🇮🇸",
    "zh": "冰岛",
    "en": "(?<![\\da-z.])(ISL?)(?!\\d*[a-z])|Iceland"
  },
  {
    "flag": "🇦🇱",
    "zh": "阿尔巴尼亚",
    "en": "(?<![\\da-z.])(ALB?)(?!\\d*[a-z])|Albania"
  },
  {
    "flag": "🇧🇪",
    "zh": "比利时",
    "en": "(?<![\\da-z.])(BEL?)(?!\\d*[a-z])|Belgium"
  },
  {
    "flag": "🇬🇪",
    "zh": "格鲁吉亚",
    "en": "(?<![\\da-z.])(GEO?)(?!\\d*[a-z])|Georgia"
  },
  {
    "flag": "🇭🇷",
    "zh": "克罗地亚",
    "en": "(?<![\\da-z.])(HRV?)(?!\\d*[a-z])|Croatia"
  },
  {
    "flag": "🇭🇺",
    "zh": "匈牙利",
    "en": "(?<![\\da-z.])(HUN?)(?!\\d*[a-z])|Hungary"
  },
  {
    "flag": "🇲🇩",
    "zh": "摩尔多瓦",
    "en": "(?<![\\da-z.])(MDA?)(?!\\d*[a-z])|Moldova"
  },
  {
    "flag": "🇳🇬",
    "zh": "尼日利亚",
    "en": "(?<![\\da-z.])(NGA?)(?!\\d*[a-z])|Nigeria"
  },
  {
    "flag": "🇳🇿",
    "zh": "新西兰",
    "en": "(?<![\\da-z.])(NZL?)(?!\\d*[a-z])|Zealand"
  },
  {
    "flag": "🇷🇴",
    "zh": "罗马[尼利]亚",
    "en": "(?<![\\da-z.])(ROU?)(?!\\d*[a-z])|Romania"
  },
  {
    "flag": "🇧🇧",
    "zh": "巴巴多斯",
    "en": "(?<![\\da-z.])(BR?B)(?!\\d*[a-z])|Barbados"
  },
  {
    "flag": "🇹🇳",
    "zh": "突尼斯",
    "en": "(?<![\\da-z.])(TU?N)(?!\\d*[a-z])|Tunisia"
  },
  {
    "flag": "🇺🇾",
    "zh": "乌拉圭",
    "en": "(?<![\\da-z.])(UR?Y)(?!\\d*[a-z])|Uruguay"
  },
  {
    "flag": "🇻🇳",
    "zh": "越南",
    "en": "(?<![\\da-z.])(VNM?)(?!\\d*[a-z])|Vietnam"
  },
  {
    "flag": "🇪🇨",
    "zh": "厄瓜多尔",
    "en": "(?<![\\da-z.])(ECU?)(?!\\d*[a-z])|Ecuador"
  },
  {
    "flag": "🇲🇦",
    "zh": "摩洛哥",
    "en": "(?<![\\da-z.])(MAR?)(?!\\d*[a-z])|Morocco"
  },
  {
    "flag": "🇦🇲",
    "zh": "亚美尼亚",
    "en": "(?<![\\da-z.])(AR?M)(?!\\d*[a-z])|Armenia"
  },
  {
    "flag": "🇲🇲",
    "zh": "缅甸",
    "en": "(?<![\\da-z.])(MMR?)(?!\\d*[a-z])|Myanmar"
  },
  {
    "flag": "🇵🇱",
    "zh": "波兰",
    "en": "(?<![\\da-z.])(PO?L)(?!\\d*[a-z])|Poland"
  },
  {
    "flag": "🇨🇾",
    "zh": "塞浦路斯",
    "en": "(?<![\\da-z.])(CYP?)(?!\\d*[a-z])|Cyprus"
  },
  {
    "flag": "🇪🇺",
    "zh": "欧洲",
    "en": "(?<![\\da-z.])(EUE?)(?!\\d*[a-z])|Europe"
  },
  {
    "flag": "🇬🇷",
    "zh": "希腊",
    "en": "(?<![\\da-z.])(GRC?)(?!\\d*[a-z])|Greece"
  },
  {
    "flag": "🇯🇴",
    "zh": "约旦",
    "en": "(?<![\\da-z.])(JOR?)(?!\\d*[a-z])|Jordan"
  },
  {
    "flag": "🇱🇻",
    "zh": "拉脱维亚",
    "en": "(?<![\\da-z.])(LVA?)(?!\\d*[a-z])|Latvia"
  },
  {
    "flag": "🇳🇴",
    "zh": "挪威",
    "en": "(?<![\\da-z.])(NOR?)(?!\\d*[a-z])|Norway"
  },
  {
    "flag": "🇵🇦",
    "zh": "巴拿马",
    "en": "(?<![\\da-z.])(PAN?)(?!\\d*[a-z])|Panama"
  },
  {
    "flag": "🇵🇷",
    "zh": "波多黎各",
    "en": "(?<![\\da-z.])(PRI?)(?!\\d*[a-z])|Puerto"
  },
  {
    "flag": "🇧🇩",
    "zh": "孟加拉",
    "en": "(?<![\\da-z.])(BG?D)(?!\\d*[a-z])|Bengal"
  },
  {
    "flag": "🇧🇳",
    "zh": "[文汶]莱",
    "en": "(?<![\\da-z.])(BR?N)(?!\\d*[a-z])|Brunei"
  },
  {
    "flag": "🇧🇿",
    "zh": "伯利兹",
    "en": "(?<![\\da-z.])(BL?Z)(?!\\d*[a-z])|Belize"
  },
  {
    "flag": "🇧🇹",
    "zh": "不丹",
    "en": "(?<![\\da-z.])(BTN?)(?!\\d*[a-z])|Bhutan"
  },
  {
    "flag": "🇨🇱",
    "zh": "智利",
    "en": "(?<![\\da-z.])(CH?L)(?!\\d*[a-z])|Chile"
  },
  {
    "flag": "🇨🇷",
    "zh": "哥斯达黎加",
    "en": "(?<![\\da-z.])(CRI?)(?!\\d*[a-z])|Costa"
  },
  {
    "flag": "🇨🇿",
    "zh": "捷克",
    "en": "(?<![\\da-z.])(CZE?)(?!\\d*[a-z])|Czech"
  },
  {
    "flag": "🇪🇬",
    "zh": "埃及",
    "en": "(?<![\\da-z.])(EGY?)(?!\\d*[a-z])|Egypt"
  },
  {
    "flag": "🇰🇪",
    "zh": "肯尼亚",
    "en": "(?<![\\da-z.])(KEN?)(?!\\d*[a-z])|Kenya"
  },
  {
    "flag": "🇳🇵",
    "zh": "尼泊尔",
    "en": "(?<![\\da-z.])(NPL?)(?!\\d*[a-z])|Nepal"
  },
  {
    "flag": "🇮🇲",
    "zh": "马恩岛|曼岛",
    "en": "(?<![\\da-z.])(IMN?)(?!\\d*[a-z])|Mann"
  },
  {
    "flag": "🇻🇦",
    "zh": "梵蒂冈",
    "en": "(?<![\\da-z.])(VAT?)(?!\\d*[a-z])|Vatican"
  },
  {
    "flag": "🇮🇷",
    "zh": "伊朗",
    "en": "(?<![\\da-z.])(IRN?)(?!\\d*[a-z])|Iran"
  },
  {
    "flag": "🇵🇪",
    "zh": "秘鲁",
    "en": "(?<![\\da-z.])(PER?)(?!\\d*[a-z])|Peru"
  },
  {
    "flag": "🇱🇦",
    "zh": "老挝|寮国",
    "en": "(?<![\\da-z.])(LAO?)(?!\\d*[a-z])|Lao"
  },
  {
    "flag": "🇷🇼",
    "zh": "卢旺达",
    "en": "(?<![\\da-z.])(RWA?)(?!\\d*[a-z])|Rwanda"
  },
  {
    "flag": "🇹🇱",
    "zh": "东帝汶",
    "en": "(?<![\\da-z.])(TLS?)(?!\\d*[a-z])|Timor"
  },
  {
    "flag": "🇦🇴",
    "zh": "安哥拉",
    "en": "(?<![\\da-z.])(AG?O)(?!\\d*[a-z])|Angola"
  },
  {
    "flag": "🇶🇦",
    "zh": "卡塔尔",
    "en": "(?<![\\da-z.])(QAT?)(?!\\d*[a-z])|Qatar"
  },
  {
    "flag": "🇱🇾",
    "zh": "利比亚",
    "en": "(?<![\\da-z.])(LB?Y)(?!\\d*[a-z])|Libya"
  },
  {
    "flag": "🇧🇭",
    "zh": "巴林",
    "en": "(?<![\\da-z.])(BHR?)(?!\\d*[a-z])|Bahrain"
  },
  {
    "flag": "🇫🇯",
    "zh": "斐济",
    "en": "(?<![\\da-z.])(FJI?)(?!\\d*[a-z])|Fiji"
  }
];

export const SPECIAL_EMOJI_RULES: readonly SpecialEmojiRule[] = [
  {
    "id": "tier0-info-prefix",
    "tier": 0,
    "pattern": "^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*(Data Left|Remain:|Traffic:|Expir[ey]|Reset|剩[余餘]流量|流量：|[到过過效]期|[时時][间間]|分割线|残り使用容量|有効期限|リセット|故障转移|距离下次重置|IPV6|重置|流量|用户|本站|漏洞|永久虚通路|车|邀|免翻|邀请|eevpn|域名|机场|刷新|禁止|备用登录|计划|面板|忘记|到期|套餐|官网|更多|关注|25倍率|http|增加|持续|渠道|购买|QQ|Ins|二手|^\\s*[\\u2300-\\u2BFF🀀-🧦]?\\s*[A-Za-z\\x80-\\u2000\\u2C00-\\u2FFF\\u3040-\\uFDFF\\uFE70-\\uFEFFＡ-Ｚａ-ｚ\\uFF65-\\uFFDC]*(: |：))",
    "flags": "u",
    "emoji": "ℹ"
  },
  {
    "id": "tier2b-zh-short-1",
    "tier": "2b",
    "pattern": "^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*(美)",
    "flags": "u",
    "emoji": "🇺🇸"
  },
  {
    "id": "tier2b-zh-short-2",
    "tier": "2b",
    "pattern": "^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*([京沪滬申广廣深莞苏蘇杭厦廈海光川]德|德(?![\\u4E00-\\u9FFF]))",
    "flags": "u",
    "emoji": "🇩🇪"
  },
  {
    "id": "tier2b-zh-short-3",
    "tier": "2b",
    "pattern": "^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*([京沪滬申广廣深莞苏蘇杭厦廈海光川]俄|俄(?![\\u4E00-\\u9FFF]))",
    "flags": "u",
    "emoji": "🇷🇺"
  },
  {
    "id": "tier2b-zh-short-4",
    "tier": "2b",
    "pattern": "^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*([京沪滬申广廣深莞苏蘇杭厦廈海光川]印|印(?![\\u4E00-\\u9FFF]))",
    "flags": "u",
    "emoji": "🇮🇳"
  },
  {
    "id": "tier2b-zh-short-5",
    "tier": "2b",
    "pattern": "^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*([韩韓])",
    "flags": "u",
    "emoji": "🇰🇷"
  },
  {
    "id": "tier2b-zh-short-6",
    "tier": "2b",
    "pattern": "^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*([京沪滬申广廣深莞苏蘇杭厦廈海光川]日|(?<![\\d\\u4E00-\\u9FFF])日(?![\\u4E00-\\u9FFF]))",
    "flags": "u",
    "emoji": "🇯🇵"
  },
  {
    "id": "tier2b-zh-short-7",
    "tier": "2b",
    "pattern": "^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*([京沪滬申广廣深莞苏蘇杭厦廈海光川]新|(?<![\\u4E00-\\u9FFF])新(?![\\u4E00-\\u9FFF]))",
    "flags": "u",
    "emoji": "🇸🇬"
  },
  {
    "id": "tier2b-zh-short-8",
    "tier": "2b",
    "pattern": "^(?!.*(?!🇨🇳)[\\u{1F1E6}-\\u{1F1FF}]{2}).*([京沪滬申广廣深莞苏蘇杭厦廈海光川][台臺]|[台臺](?![\\u4E00-\\u9FFF]))",
    "flags": "u",
    "emoji": "🇹🇼"
  },
  {
    "id": "tier2b-zh-short-9",
    "tier": "2b",
    "pattern": "^(?!.*(?!🇨🇳)[\\u{1F1E6}-\\u{1F1FF}]{2}).*(港)",
    "flags": "u",
    "emoji": "🇭🇰"
  },
  {
    "id": "tier4-en-short-1",
    "tier": 4,
    "pattern": "^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2})(?:h(?![a-z]))",
    "flags": "iu",
    "emoji": "🇭🇰"
  },
  {
    "id": "tier4-en-short-2",
    "tier": 4,
    "pattern": "^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2})(?:t(?![a-z]))",
    "flags": "iu",
    "emoji": "🇹🇼"
  },
  {
    "id": "tier4-en-short-3",
    "tier": 4,
    "pattern": "^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2})(?:j(?![a-z]))",
    "flags": "iu",
    "emoji": "🇯🇵"
  },
  {
    "id": "tier5-cn-fallback-1",
    "tier": 5,
    "pattern": "^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*(中[国國]|[广廣贵貴]州|深圳|北京|上海|[广廣山][东東西]|[河湖][北南]|天津|重[庆慶]|[辽遼][宁寧]|吉林|黑[龙龍]江|江[苏蘇西]|浙江|安徽|福建|[海云雲]南|四川|[陕陝]西|甘[肃肅]|青海|[内內]蒙古|西藏|[宁寧]夏|新疆)",
    "flags": "u",
    "emoji": "🇨🇳"
  },
  {
    "id": "tier5-cn-fallback-2",
    "tier": 5,
    "pattern": "^(?!.*[\\u{1F1E6}-\\u{1F1FF}]{2}).*(?:(?<![\\da-z.])CH?N(?!\\d*[a-z])|China)",
    "flags": "iu",
    "emoji": "🇨🇳"
  },
  {
    "id": "tier6-info-fallback",
    "tier": 6,
    "pattern": "^(?!.*([\\u{1F1E6}-\\u{1F1FF}]{2}|ℹ)).*(官.?网|官方|产品|平台|勿连|修复|恢复|更新|地址|网站|网址|域名|网域|浏览器|导航|群|裙|聊|频道|电报|飞机|扣|微信|售后|客服|工单|联系|使用|购买|续费|公告|版本|出现|没网|情况|开通|数量|注|说明|通知|去除|@|(?:(?<![\\da-z])(tg|telegram|t\\.me|qq?|vx?|wx)(?!\\d*[a-z])))",
    "flags": "iu",
    "emoji": "ℹ"
  }
];
