import type { RegexSpec, RenameRegexSpec } from './types';

export const EXCLUDE_REMARKS: RegexSpec = {
  pattern:
    '(?:^(?:[\\u{1F1E6}-\\u{1F1FF}]{2}\\s*)?[\\s\\u3164\\u2800\\u200B-\\u200F\\uFEFF\\u00A0]+$|(?<![a-zA-Z])\\d[\\d.]*\\s*[MGT]B(?![a-zA-Z])|Traffic\\s*[:：]|(?:Remain(?:ing)?|Used|Total|Reset)\\s+Traffic|Traffic\\s+(?:Left|Remain|Reset|Expire|Usage|\\d[\\d.]*\\s*[KMGT]i?B)|Expir[ey]|Data Left|Remain:|频道|订阅|(?:剩[余餘]|可用|已用|总|總|本月|当月|當月)流量|流量(?:剩[余餘]|重置|到期|过期|過期|清零|统计|統計|详情|詳情|提醒|说明|說明|查询|查詢|更新|不足|耗尽|耗盡|\\s*[:：]|\\s*\\d[\\d.]*\\s*[KMGT]i?B(?![a-zA-Z]))|剩[余餘]|[到过過效]期|重置|Reset|リセット|用户|官网|域名|机场|本站|计划|面板|套餐|更多|关注|购买|QQ|测试|客户端|续费|说明|网址|网站|客服|公告|通知|(?:https?:\\/\\/[^\\s]+|www\\.[a-zA-Z0-9-]+\\.[a-zA-Z]{2,}|[a-zA-Z0-9-]+\\.(?:com|net|org|io|cn|xyz|me|top|site|online|tech|dev)))',
  flags: 'iu',
};

export const FLAG_FRONTING_RENAME: RenameRegexSpec = {
  pattern:
    '^(?!(?:\\[[A-Za-z0-9_-]+\\]\\s*)?[\\u{1F1E6}-\\u{1F1FF}]{2})((?:\\[[A-Za-z0-9_-]+\\]\\s*)?)(.*?)([\\u{1F1E6}-\\u{1F1FF}]{2})\\s*(.*)$',
  flags: 'u',
  replace: '$1$3 $2$4',
};
