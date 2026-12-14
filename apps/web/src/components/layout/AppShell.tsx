import type { SystemHealthDto } from '@subdeck/shared';
import {
  Database,
  Languages,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Settings,
  Share2,
  Shield,
  Sun,
  X,
} from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';

export type NavTab = 'dashboard' | 'sources' | 'templates' | 'profiles' | 'settings';

export function AppShell({
  activeTab,
  onSelectTab,
  username,
  brandingTitle = 'SubDeck',
  health,
  onLogout,
  children,
}: {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  username?: string;
  brandingTitle?: string;
  health?: SystemHealthDto;
  onLogout: () => void;
  children: React.ReactNode;
}) {
  const { locale, setLocale, t } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  const ThemeIcon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;
  const themeTitle =
    theme === 'light'
      ? t('浅色模式 (点击切换)', 'Light mode (click to cycle)')
      : theme === 'dark'
        ? t('深色模式 (点击切换)', 'Dark mode (click to cycle)')
        : t('跟随系统 (点击切换)', 'System theme (click to cycle)');

  const navItems: Array<{
    id: NavTab;
    label: string;
    subLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'dashboard',
      label: t('总览面板', 'Dashboard'),
      subLabel: t('资产健康与快捷入口', 'Health & quick actions'),
      icon: LayoutDashboard,
    },
    {
      id: 'sources',
      label: t('订阅与节点池', 'Sources & Nodes'),
      subLabel: t('机场源与自建节点', 'Feeds & manual nodes'),
      icon: Database,
    },
    {
      id: 'templates',
      label: t('策略模板工坊', 'Template Studio'),
      subLabel: t('清洗 / 策略组 / 拓扑 / DNS', 'Pipeline / Groups / Rules'),
      icon: Layers,
    },
    {
      id: 'profiles',
      label: t('分发中心', 'Distribution'),
      subLabel: t('多设备 Token 与二维码', 'Tokens & QR links'),
      icon: Share2,
    },
    {
      id: 'settings',
      label: t('系统与备份', 'Settings & Backup'),
      subLabel: t('加密备份 / 代理 / 日志', 'Backup / Proxy / Logs'),
      icon: Settings,
    },
  ];

  const SidebarContent = (
    <div className="flex h-full flex-col justify-between bg-white dark:bg-slate-900">
      <div>
        <div className="flex h-16 items-center gap-3 border-b border-slate-100 px-5 dark:border-slate-800/80">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs dark:bg-indigo-500">
            <Shield className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
              {brandingTitle}
            </p>
            <p className="truncate text-[11px] text-slate-400 dark:text-slate-500">
              {health ? `${health.runtime} | v${health.version}` : 'Subscription Engine'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="space-y-1 p-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  setMobileOpen(false);
                }}
                className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-all duration-150 ${
                  active
                    ? 'border border-indigo-100/80 bg-indigo-50/80 font-semibold text-indigo-700 shadow-2xs dark:border-indigo-800/50 dark:bg-indigo-950/60 dark:text-indigo-300'
                    : 'border border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active
                      ? 'text-indigo-600 dark:text-indigo-400'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <p className={`truncate text-sm ${active ? 'font-semibold' : 'font-medium'}`}>
                    {item.label}
                  </p>
                  <p className="truncate text-[11px] opacity-70">{item.subLabel}</p>
                </div>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-2 border-t border-slate-100 p-3 dark:border-slate-800/80">
        <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2 dark:border-slate-800/80 dark:bg-slate-950/50">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">
              {username ?? 'admin'}
            </p>
            <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
              ● {t('已加密登录', 'Authenticated')}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              title={themeTitle}
              onClick={toggleTheme}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
            >
              <ThemeIcon className="h-4 w-4" />
            </button>
            <button
              type="button"
              title={t('切换语言 (中文 / EN)', 'Switch language')}
              onClick={() => setLocale(locale === 'zh-CN' ? 'en' : 'zh-CN')}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
            >
              <Languages className="h-4 w-4" />
            </button>
            <button
              type="button"
              title={t('退出登录', 'Sign out')}
              onClick={onLogout}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-rose-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-rose-400 transition-colors"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:block">
        <div className="sticky top-0 h-screen">{SidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px] dark:bg-slate-950/70"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 h-full w-68 border-r border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            {SidebarContent}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white/90 px-4 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90 lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {brandingTitle}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
              {navItems.find((n) => n.id === activeTab)?.label}
            </span>
            <button
              type="button"
              title={themeTitle}
              onClick={toggleTheme}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ThemeIcon className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
