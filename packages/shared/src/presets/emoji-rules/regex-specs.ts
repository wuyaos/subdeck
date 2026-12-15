import type { RegexSpec, RenameRegexSpec } from './types';

export const EXCLUDE_REMARKS: RegexSpec = {
  pattern:
    '(GB|Traffic|Expire|Premium|频道|订阅|ISP|流量|到期|重置|用户|官网|Data Left|Remain:|Traffic:|Expir[ey]|(\\d[\\d.]*\\s*[MG]B[^\\dA-Za-z]+|[:：]\\s*)\\d[\\d.]*\\s*GB(?![\\dA-Za-z])|流量|剩[余餘]|[到过過效]期|重置|Reset|リセット|域名|机场|官网|本站|计划|面板|到期|套餐|更多|关注|购买|QQ|测试|客户端|续费|说明|网址|网站|(?:https?:\\/\\/[^\\s]+|www\\.[a-zA-Z0-9-]+\\.[a-zA-Z]{2,}|[a-zA-Z0-9-]+\\.(com|net|org|io|cn|xyz|me|top|site|online|tech|dev)))',
  flags: 'iu',
};

export const FLAG_FRONTING_RENAME: RenameRegexSpec = {
  pattern:
    '^(?!(?:\\[[A-Za-z0-9_-]+\\]\\s*)?[\\u{1F1E6}-\\u{1F1FF}]{2})((?:\\[[A-Za-z0-9_-]+\\]\\s*)?)(.*?)([\\u{1F1E6}-\\u{1F1FF}]{2})\\s*(.*)$',
  flags: 'u',
  replace: '$1$3 $2$4',
};
