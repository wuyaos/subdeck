import type { TargetFormat } from '@subdeck/shared';

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '-';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / 1024 ** idx;
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

export function formatExpiry(expireSeconds: number | null | undefined): {
  label: string;
  daysLeft: number | null;
  expired: boolean;
} {
  if (!expireSeconds || expireSeconds <= 0) {
    return { label: '永久', daysLeft: null, expired: false };
  }
  const expireMs = expireSeconds > 1e12 ? expireSeconds : expireSeconds * 1000;
  const now = Date.now();
  const diffDays = Math.ceil((expireMs - now) / (1000 * 60 * 60 * 24));
  const dateStr = new Date(expireMs).toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  if (diffDays < 0) {
    return {
      label: `${dateStr} (已过期 ${Math.abs(diffDays)} 天)`,
      daysLeft: diffDays,
      expired: true,
    };
  }
  if (diffDays === 0) {
    return { label: `${dateStr} (今日到期)`, daysLeft: 0, expired: false };
  }
  return { label: `${dateStr} (剩 ${diffDays} 天)`, daysLeft: diffDays, expired: false };
}

export function formatRelativeTime(timestampMs: number | null | undefined): string {
  if (!timestampMs) return '从未';
  const diffSec = Math.floor((Date.now() - timestampMs) / 1000);
  if (diffSec < 10) return '刚刚';
  if (diffSec < 60) return `${diffSec} 秒前`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay} 天前`;
  return new Date(timestampMs).toLocaleString('zh-CN');
}

export function formatDateTime(timestampMs: number | null | undefined): string {
  if (!timestampMs) return '-';
  return new Date(timestampMs).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const TARGET_FORMAT_META: Record<
  TargetFormat,
  { label: string; shortLabel: string; ext: string; capability: string }
> = {
  mihomo: {
    label: 'Mihomo / Clash Meta',
    shortLabel: 'Mihomo',
    ext: 'yaml',
    capability: '全量策略 + 链式代理 + Anti-Leak DNS',
  },
  'mihomo-js': {
    label: 'Mihomo JS 覆写脚本',
    shortLabel: 'Mihomo JS',
    ext: 'js',
    capability: 'main(config) 规则/多端口覆写（复用客户端节点）',
  },
  singbox: {
    label: 'Sing-box 1.12+',
    shortLabel: 'Sing-box',
    ext: 'json',
    capability: '全量策略 + Detour 链式 + Typed DNS',
  },
  surge: { label: 'Surge', shortLabel: 'Surge', ext: 'conf', capability: '节点与基础策略组' },
  loon: { label: 'Loon', shortLabel: 'Loon', ext: 'conf', capability: '节点与基础策略组' },
  shadowrocket: {
    label: 'Shadowrocket (URI)',
    shortLabel: '小火箭 URI',
    ext: 'txt',
    capability: '纯节点 URI 订阅（兼容）',
  },
  'shadowrocket-conf': {
    label: 'Shadowrocket (.conf)',
    shortLabel: '小火箭 .conf',
    ext: 'conf',
    capability: '完整策略组与分流规则 .conf',
  },
  quanx: { label: 'Quantumult X', shortLabel: '圈 X', ext: 'conf', capability: '节点与基础列表' },
  base64: { label: 'Base64 URI 列表', shortLabel: 'Base64', ext: 'txt', capability: '仅节点 URI' },
};

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function downloadTextFile(
  filename: string,
  content: string,
  mime = 'text/plain;charset=utf-8',
) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
