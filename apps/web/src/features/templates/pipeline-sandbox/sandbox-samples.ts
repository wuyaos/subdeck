import type { ProxyNode, ProxyProtocol } from '@subdeck/shared';

/** 沙盒内置示例节点（无真实数据时保证流水线可预览）。自 HEAD 原样迁移。 */
export const SANDBOX_SAMPLE_NODES: ProxyNode[] = [
  {
    id: 's1',
    name: '剩余流量：88.5 GB',
    protocol: 'vless',
    server: 'info.example.com',
    port: 443,
    meta: { sourceId: 'huayun', sourceName: '花云', isManual: false },
  },
  {
    id: 's2',
    name: '花云 🇯🇵 东京 IEPL 0.5x 原生',
    protocol: 'vless',
    server: 'jp1.example.com',
    port: 443,
    meta: { sourceId: 'huayun', sourceName: '花云', isManual: false },
  },
  {
    id: 's3',
    name: '花云 日本大阪 1x BGP',
    protocol: 'vless',
    server: 'jp2.example.com',
    port: 443,
    meta: { sourceId: 'huayun', sourceName: '花云', isManual: false },
  },
  {
    id: 's4',
    name: 'Yue 🇺🇸 美国圣何塞 2x 家宽',
    protocol: 'trojan',
    server: 'us1.example.com',
    port: 443,
    meta: { sourceId: 'yue', sourceName: 'Yue', isManual: false },
  },
  {
    id: 's5',
    name: 'Yue 香港01 专线',
    protocol: 'ss',
    server: 'hk1.example.com',
    port: 8388,
    meta: { sourceId: 'yue', sourceName: 'Yue', isManual: false },
  },
  {
    id: 's6',
    name: 'My-Home-VPS-Tokyo',
    protocol: 'vless',
    server: 'home.example.com',
    port: 443,
    meta: { sourceId: 'manual', sourceName: '自建', isManual: true, detectedRegion: 'JP' },
  },
];

/** 常见代理协议选项（协议允许列表编辑用）。自 HEAD 原样迁移。 */
export const PROTOCOL_OPTIONS: ProxyProtocol[] = [
  'vless',
  'vmess',
  'trojan',
  'ss',
  'hysteria2',
  'tuic',
  'wireguard',
  'socks5',
  'http',
  'anytls',
];
