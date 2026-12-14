import { z } from 'zod';

/**
 * 订阅下发目标设备端单一事实源。
 *
 * 取值集合与 `ir/schema.ts` 中既有的 `PlatformFilterSchema` 完全一致（`/sub/:token?platform=` 已在使用），
 * 这里补充面向用户的中文元数据，供 Profile 的 `defaultPlatform` 选择器与列表徽章复用。
 *
 * - `auto`    按请求 User-Agent 自动识别（OpenClash / PassWall / Clash Party / Sing-box Android）
 * - `all`     全端保留：不过滤进程规则，桌面与软路由规则同时下发
 * - `router`  iStoreOS OpenClash / PassWall：自动剔除 `.exe` 与 Android 包名进程规则
 * - `desktop` Windows / macOS Clash Party、Clash Verge：保留桌面进程规则
 * - `mobile`  Sing-box / v2rayNG Android：保留 Android 包名规则，剔除桌面进程规则
 */
export const PLATFORM_ROLES = [
  {
    id: 'auto',
    label: '自动识别',
    description: '按客户端 User-Agent 自动判定 OpenClash / Clash Party / Sing-box Android',
  },
  {
    id: 'router',
    label: '软路由',
    description: 'iStoreOS OpenClash / PassWall，自动剔除 .exe 与 Android 包名进程规则',
  },
  {
    id: 'desktop',
    label: '桌面端',
    description: 'Windows / macOS Clash Party、Clash Verge，保留桌面进程规则',
  },
  {
    id: 'mobile',
    label: '移动端',
    description: 'Sing-box / v2rayNG Android，保留 Android 包名规则并剔除桌面进程规则',
  },
  {
    id: 'all',
    label: '全端保留',
    description: '不过滤进程规则，桌面与软路由规则同时下发',
  },
] as const satisfies readonly { id: string; label: string; description: string }[];

export const PlatformRoleSchema = z.enum(['auto', 'all', 'router', 'desktop', 'mobile']);
export type PlatformRole = z.infer<typeof PlatformRoleSchema>;

export const PLATFORM_ROLE_IDS: readonly PlatformRole[] = PLATFORM_ROLES.map((r) => r.id);

export type PlatformRoleEntry = (typeof PLATFORM_ROLES)[number];

export function getPlatformRoleEntry(id: string): PlatformRoleEntry | undefined {
  return PLATFORM_ROLES.find((r) => r.id === id);
}
