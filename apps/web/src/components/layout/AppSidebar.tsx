import type { SystemHealthDto } from '@subdeck/shared';
import { Languages, LogOut, PanelLeftClose, PanelLeftOpen, Shield, X } from 'lucide-react';
import type React from 'react';
import { useI18n } from '@/lib/i18n';
import type { NavTab } from './AppShell';

export interface NavItem {
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

export function AppSidebar({
  isCollapsed,
  activeTab,
  navItems,
  brandingTitle,
  health,
  username,
  themeTitle,
  ThemeIcon,
  onSelectTab,
  onToggleCollapsed,
  onCloseMobile,
  onToggleTheme,
  onToggleLocale,
  onLogout,
}: {
  isCollapsed: boolean;
  activeTab: NavTab;
  navItems: NavItem[];
  brandingTitle: string;
  health?: SystemHealthDto;
  username?: string;
  themeTitle: string;
  ThemeIcon: React.ComponentType<{ className?: string }>;
  onSelectTab: (tab: NavTab) => void;
  onToggleCollapsed: () => void;
  onCloseMobile: () => void;
  onToggleTheme: () => void;
  onToggleLocale: () => void;
  onLogout: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex h-full flex-col justify-between bg-white dark:bg-slate-900">
      <div>
        <div
          className={`flex h-12 items-center border-b border-slate-100 dark:border-slate-800/80 ${
            isCollapsed ? 'justify-center px-1.5' : 'gap-2 px-3'
          }`}
        >
          {!isCollapsed && (
            <>
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs dark:bg-indigo-500">
                <Shield className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                  {brandingTitle}
                </p>
                <p className="truncate text-[10px] text-slate-400 dark:text-slate-500">
                  {health ? `${health.runtime} · v${health.version}` : 'SubDeck'}
                </p>
              </div>
            </>
          )}
          <button
            type="button"
            title={
              isCollapsed ? t('展开侧边栏', 'Expand sidebar') : t('收起侧边栏', 'Collapse sidebar')
            }
            onClick={onToggleCollapsed}
            className="hidden cursor-pointer rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 lg:inline-flex"
          >
            {isCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className={`space-y-1 ${isCollapsed ? 'p-1.5' : 'p-2'}`}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                onClick={() => onSelectTab(item.id)}
                className={`flex w-full cursor-pointer items-center rounded-lg transition-all duration-150 ${
                  isCollapsed ? 'justify-center p-2' : 'gap-2.5 px-2.5 py-2 text-left'
                } ${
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
                {!isCollapsed && (
                  <span className={`truncate text-xs ${active ? 'font-semibold' : 'font-medium'}`}>
                    {item.label}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-slate-100 p-2 dark:border-slate-800/80">
        <div
          className={`flex items-center rounded-lg border border-slate-100 bg-slate-50/80 dark:border-slate-800/80 dark:bg-slate-950/50 ${
            isCollapsed ? 'flex-col gap-1 py-1.5' : 'justify-between px-2.5 py-1.5'
          }`}
        >
          {!isCollapsed && (
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">
                {username ?? 'admin'}
              </p>
              <p className="text-[10px] text-emerald-600 dark:text-emerald-400">
                ● {t('已加密登录', 'Auth')}
              </p>
            </div>
          )}
          <div className={`flex items-center ${isCollapsed ? 'flex-col gap-1' : 'gap-0.5'}`}>
            <button
              type="button"
              title={themeTitle}
              onClick={onToggleTheme}
              className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
            >
              <ThemeIcon className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={t('切换语言 (中文 / EN)', 'Switch language')}
              onClick={onToggleLocale}
              className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
            >
              <Languages className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={t('退出登录', 'Sign out')}
              onClick={onLogout}
              className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-rose-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-rose-400 transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
