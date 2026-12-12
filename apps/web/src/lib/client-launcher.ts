export type SupportedClient =
  | 'clash'
  | 'mihomo-party'
  | 'shadowrocket'
  | 'singbox'
  | 'surge'
  | 'stash'
  | 'loon'
  | 'quanx';

export interface ClientMeta {
  id: SupportedClient;
  name: string;
  badge?: string;
  platform: string;
  description: string;
  buildSchemeUrl: (url: string, name: string) => string;
}

function isJsOverrideUrl(url: string): boolean {
  return /[?&]target=mihomo-js(?:&|$)/i.test(url) || /\.js(?:\?|$)/i.test(url);
}

function toBase64Utf8(str: string): string {
  try {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin);
  } catch {
    return btoa(str);
  }
}

export const CLIENT_REGISTRY: ClientMeta[] = [
  {
    id: 'clash',
    name: 'Clash / Mihomo',
    badge: '推荐',
    platform: '全平台 (Windows / macOS / Linux / Android)',
    description: '支持 Clash Verge Rev、Mihomo Party、FlClash、Clash for Windows（自动识别 JS 覆写）',
    buildSchemeUrl: (url, name) => {
      const action = isJsOverrideUrl(url) ? 'install-override' : 'install-config';
      return `clash://${action}?url=${encodeURIComponent(url)}&name=${encodeURIComponent(name || 'SubDeck')}`;
    },
  },
  {
    id: 'mihomo-party',
    name: 'Mihomo Party / Clash Party',
    badge: '桌面端',
    platform: 'Windows / macOS / Linux',
    description: '使用 mihomo:// 专属协议直唤 Mihomo Party（支持订阅与 JS 覆写导入）',
    buildSchemeUrl: (url, name) => {
      const action = isJsOverrideUrl(url) ? 'install-override' : 'install-config';
      return `mihomo://${action}?url=${encodeURIComponent(url)}&name=${encodeURIComponent(name || 'SubDeck')}`;
    },
  },
  {
    id: 'shadowrocket',
    name: 'Shadowrocket (小火箭)',
    badge: 'iOS 推荐',
    platform: 'iOS / iPadOS',
    description: '一键调起小火箭并自动添加订阅',
    buildSchemeUrl: (url, name) =>
      `shadowrocket://add/sub://${toBase64Utf8(url)}?remarks=${encodeURIComponent(name || 'SubDeck')}`,
  },
  {
    id: 'singbox',
    name: 'Sing-box',
    badge: '通用',
    platform: 'Android / iOS / macOS',
    description: '新一代通用代理核心客户端，一键导入远程配置',
    buildSchemeUrl: (url, name) =>
      `sing-box://import-remote-profile?url=${encodeURIComponent(url)}#${encodeURIComponent(name || 'SubDeck')}`,
  },
  {
    id: 'surge',
    name: 'Surge',
    platform: 'macOS / iOS',
    description: 'Surge 高级代理调试工具，一键导入配置文件',
    buildSchemeUrl: (url) => `surge:///install-config?url=${encodeURIComponent(url)}`,
  },
  {
    id: 'stash',
    name: 'Stash',
    platform: 'iOS / macOS',
    description: '基于 Clash 规则内核的现代化客户端',
    buildSchemeUrl: (url, name) =>
      `stash://install-config?url=${encodeURIComponent(url)}&name=${encodeURIComponent(name || 'SubDeck')}`,
  },
  {
    id: 'loon',
    name: 'Loon',
    platform: 'iOS',
    description: 'iOS 轻量化网络分析与代理工具',
    buildSchemeUrl: (url, name) =>
      `loon://import?url=${encodeURIComponent(url)}&name=${encodeURIComponent(name || 'SubDeck')}`,
  },
  {
    id: 'quanx',
    name: 'Quantumult X',
    platform: 'iOS',
    description: '导入到 Quantumult X server_remote 资源引用',
    buildSchemeUrl: (url, name) => {
      const payload = { server_remote: [`${url}, tag=${name || 'SubDeck'}`] };
      return `quantumult-x:///add-resource?remote-resource=${encodeURIComponent(JSON.stringify(payload))}`;
    },
  },
];

export function getClientSchemeUrl(client: SupportedClient, url: string, name: string): string {
  const meta = CLIENT_REGISTRY.find((c) => c.id === client) ?? CLIENT_REGISTRY[0]!;
  return meta.buildSchemeUrl(url, name);
}

export function launchClient(schemeUrl: string): void {
  try {
    const a = document.createElement('a');
    a.href = schemeUrl;
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } catch {
    try {
      window.location.href = schemeUrl;
    } catch {
      window.open(schemeUrl, '_blank');
    }
  }
}
