export const QURE_COLOR_ICON_BASE =
  'https://cdn.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/';

export interface QureIconRule {
  readonly keyword: string;
  readonly file: string;
}

export function qureIconUrl(file: string): string {
  return `${QURE_COLOR_ICON_BASE}${file}`;
}

/**
 * First substring match wins; fallback is Global.png.
 * Order matters: more specific rules (e.g. `刮削🇯🇵` / `刮削日本`) MUST precede `刮削`.
 */
export const QURE_ICON_RULES: readonly QureIconRule[] = [
  { keyword: '节点选择', file: 'Proxy.png' },
  { keyword: 'PROXY', file: 'Proxy.png' },
  { keyword: '自动选择', file: 'Auto.png' },
  { keyword: '自动测速', file: 'Speedtest.png' },
  { keyword: '故障转移', file: 'Available.png' },
  { keyword: '负载均衡', file: 'Speedtest.png' },
  { keyword: '回家', file: 'Home.png' },
  { keyword: '电报', file: 'Telegram.png' },
  { keyword: 'TG', file: 'Telegram.png' },
  { keyword: '谷歌', file: 'Google_Search.png' },
  { keyword: 'GPT', file: 'ChatGPT.png' },
  { keyword: 'AI', file: 'AI.png' },
  { keyword: 'PT', file: 'Download.png' },
  { keyword: '刮削🇯🇵', file: 'Japan.png' },
  { keyword: '刮削日本', file: 'Japan.png' },
  { keyword: '刮削', file: 'Media.png' },
  { keyword: 'EMBY', file: 'Emby.png' },
  { keyword: 'Emby', file: 'Emby.png' },
  { keyword: 'Apple', file: 'Apple.png' },
  { keyword: 'APPLE', file: 'Apple.png' },
  { keyword: 'Netflix', file: 'Netflix.png' },
  { keyword: 'Disney', file: 'Disney.png' },
  { keyword: 'Spotify', file: 'Spotify.png' },
  { keyword: 'YouTube', file: 'YouTube.png' },
  { keyword: 'YOUTUBE', file: 'YouTube.png' },
  { keyword: 'TikTok', file: 'TikTok.png' },
  { keyword: 'TIKTOK', file: 'TikTok.png' },
  { keyword: 'GitHub', file: 'GitHub.png' },
  { keyword: '开发', file: 'GitHub.png' },
  { keyword: '微软云盘', file: 'OneDrive.png' },
  { keyword: '微软服务', file: 'Microsoft.png' },
  { keyword: '国外媒体', file: 'ForeignMedia.png' },
  { keyword: '哔哩哔哩', file: 'bilibili.png' },
  { keyword: '广告拦截', file: 'AdBlack.png' },
  { keyword: 'BLOCK', file: 'Reject.png' },
  { keyword: 'REJECT', file: 'Reject.png' },
  { keyword: '全球直连', file: 'Direct.png' },
  { keyword: 'Final', file: 'Final.png' },
  { keyword: 'FINAL', file: 'Final.png' },
  { keyword: '香港', file: 'Hong_Kong.png' },
  { keyword: 'TW', file: 'Taiwan.png' },
  { keyword: '台湾', file: 'Taiwan.png' },
  { keyword: '中国', file: 'China.png' },
  { keyword: '狮城', file: 'Singapore.png' },
  { keyword: '日本', file: 'Japan.png' },
  { keyword: '美国', file: 'United_States.png' },
  { keyword: '其他', file: 'Global.png' },
  { keyword: 'Global', file: 'Global.png' },
  { keyword: 'GLOBAL', file: 'Global.png' },
  { keyword: '手动选择', file: 'Available.png' },
];

export function pickQureIcon(groupName: string): string {
  for (const rule of QURE_ICON_RULES) {
    if (groupName.includes(rule.keyword)) {
      return qureIconUrl(rule.file);
    }
  }
  return qureIconUrl('Global.png');
}
