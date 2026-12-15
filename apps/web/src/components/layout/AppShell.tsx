import type { SystemHealthDto } from '@subdeck/shared';
import {
  Database,
  Layers,
  LayoutDashboard,
  Menu,
  Monitor,
  Moon,
  Settings,
  Share2,
  Sun,
} from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';
import { AppSidebar, type NavItem } from './AppSidebar';

export type NavTab = 'dashboard' | 'sources' | 'templates' | 'profiles' | 'settings';

const SIDEBAR_COLLAPSED_KEY = 'subdeck:sidebar-collapsed';

function readInitialCollapsed(): boolean {
  try {
    return (
      typeof window !== 'undefined' && window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1'
    );
  } catch {
    return false;
  }
}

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
  const [collapsed, setCollapsed] = useState<boolean>(readInitialCollapsed);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // ignore storage failures
      }
      return next;
    });
  };

  const ThemeIcon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;
  const themeTitle =
    theme === 'light'
      ? t('浅色模式 (点击切换)', 'Light mode (click to cycle)')
      : theme === 'dark'
        ? t('深色模式 (点击切换)', 'Dark mode (click to cycle)')
        : t('跟随系统 (点击切换)', 'System theme (click to cycle)');

  const navItems: NavItem[] = [
    { id: 'dashboard', label: t('总览面板', 'Dashboard'), icon: LayoutDashboard },
    { id: 'sources', label: t('订阅与节点池', 'Sources & Nodes'), icon: Database },
    { id: 'templates', label: t('策略模板工坊', 'Template Studio'), icon: Layers },
    { id: 'profiles', label: t('分发中心', 'Distribution'), icon: Share2 },
    { id: 'settings', label: t('系统与备份', 'Settings & Backup'), icon: Settings },
  ];

  const sidebarProps = {
    activeTab,
    navItems,
    brandingTitle,
    health,
    username,
    themeTitle,
    ThemeIcon,
    onSelectTab: (tab: NavTab) => {
      onSelectTab(tab);
      setMobileOpen(false);
    },
    onToggleCollapsed: toggleCollapsed,
    onCloseMobile: () => setMobileOpen(false),
    onToggleTheme: toggleTheme,
    onToggleLocale: () => setLocale(locale === 'zh-CN' ? 'en' : 'zh-CN'),
    onLogout,
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <aside
        className={`hidden shrink-0 border-r border-slate-200 bg-white transition-all duration-150 dark:border-slate-800 dark:bg-slate-900 lg:block ${
          collapsed ? 'lg:w-14' : 'lg:w-48'
        }`}
      >
        <div className="sticky top-0 h-screen">
          <AppSidebar {...sidebarProps} isCollapsed={collapsed} />
        </div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px] dark:bg-slate-950/70"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 h-full w-56 border-r border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <AppSidebar {...sidebarProps} isCollapsed={false} />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-12 items-center justify-between border-b border-slate-200 bg-white/90 px-3 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90 lg:hidden">
          <div className="flex items-center gap-2">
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

        <main className="mx-auto w-full max-w-[1720px] flex-1 p-3 sm:p-4 lg:px-5 lg:py-4">
          {children}
        </main>
      </div>
    </div>
  );
}
