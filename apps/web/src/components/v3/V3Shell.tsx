import { useQuery } from '@tanstack/react-query';
import {
  Cpu,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Server,
  Settings,
  Share2,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { useLocation } from 'wouter';
import { api } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { cn } from '@/lib/format';
import { useTheme } from '@/lib/theme';

export interface V3ShellProps {
  brandingTitle?: string;
  probeRunning?: boolean;
  testNoAuth?: boolean;
  onLogout: () => void;
  children: ReactNode;
}

const NAV_ITEMS = [
  { path: '/overview', label: '总览面板', icon: LayoutDashboard },
  { path: '/nodes', label: '节点池', icon: Server },
  { path: '/strategies', label: '策略规则', icon: GitBranch },
  { path: '/outputs', label: '输出配置', icon: Share2 },
  { path: '/mcp', label: 'MCP 接入', icon: Cpu },
  { path: '/settings', label: '设置与日志', icon: Settings },
] as const;

const SIDEBAR_STORAGE_KEY = 'subdeck:sidebar-collapsed';

export function V3Shell({
  brandingTitle = 'SubDeck',
  probeRunning = false,
  testNoAuth = false,
  onLogout,
  children,
}: V3ShellProps) {
  const [location, setLocation] = useLocation();
  const { theme, toggleTheme } = useTheme();
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);

  const sourcesQuery = useQuery({
    queryKey: queryKeys.sources.all(),
    queryFn: api.listSources,
  });

  const inspectQuery = useQuery({
    queryKey: queryKeys.pools.inspect({ status: 'available', limit: 1 }),
    queryFn: () => api.inspectNodes({ status: 'available', limit: 1 }),
  });

  const mcpQuery = useQuery({
    queryKey: queryKeys.mcp.settings(),
    queryFn: api.getMcpSettings,
  });

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0');
    } catch {
      // ignore
    }
  }, [collapsed]);

  const sources = sourcesQuery.data ?? [];
  const enabledSources = sources.filter((s) => s.enabled);
  const warnSources = enabledSources.filter(
    (s) => s.lastStatus === 'fallback' || s.lastStatus === 'error',
  );
  const okSources = enabledSources.filter((s) => s.lastStatus === 'ok').length;
  const availableNodes = inspectQuery.data?.counts.available ?? 0;

  const mcpSettings = mcpQuery.data?.settings;
  const mcpWriteCount = mcpSettings
    ? (mcpSettings.writeNodesAndPools ? 4 : 0) +
      (mcpSettings.writeStrategies ? 4 : 0) +
      (mcpSettings.writeOutputsAndSys ? 3 : 0)
    : 0;

  const activeNav =
    NAV_ITEMS.find((item) => location === item.path || location.startsWith(`${item.path}/`)) ??
    NAV_ITEMS[0];

  const handleNav = (path: string) => {
    setLocation(path);
    setMobileOpen(false);
  };

  return (
    <div className="flex min-h-dvh bg-[var(--bg-canvas)] text-slate-900 dark:text-slate-100">
      {/* Mobile drawer backdrop when expanded on < 720px */}
      {mobileOpen && (
        <button
          type="button"
          aria-label="收起导航菜单"
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-30 bg-slate-950/40 min-[720px]:hidden"
        />
      )}

      {/* Sidebar: Desktop 164px / Collapsed 56px / <720px persistent 48px icon rail (expandable to 196px overlay) */}
      <aside
        aria-label="主导航"
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex flex-col border-r border-slate-200 bg-white transition-[width] duration-150 dark:border-slate-800 dark:bg-slate-900',
          mobileOpen
            ? 'w-[196px] shadow-xl'
            : collapsed
              ? 'w-[48px] min-[720px]:w-[56px]'
              : 'w-[48px] min-[720px]:w-[164px]',
        )}
      >
        {/* Sidebar header: fits 48px mobile rail & 56px collapsed sidebar with ZERO horizontal overflow */}
        <div
          className={cn(
            'flex h-11 shrink-0 items-center border-b border-slate-200 dark:border-slate-800',
            mobileOpen
              ? 'justify-between px-2.5'
              : collapsed
                ? 'justify-center px-1'
                : 'justify-center px-1 min-[720px]:justify-between min-[720px]:px-2.5',
          )}
        >
          <button
            type="button"
            onClick={() => handleNav('/overview')}
            className={cn(
              'min-w-0 cursor-pointer items-center gap-1.5',
              mobileOpen ? 'flex' : collapsed ? 'hidden' : 'hidden min-[720px]:flex',
            )}
            title={brandingTitle}
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-indigo-600 text-white">
              <ShieldCheck className="h-3.5 w-3.5" />
            </span>
            <span className="truncate text-xs font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {brandingTitle}
            </span>
            <span className="shrink-0 rounded bg-indigo-500/12 px-1 py-0.5 font-mono text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
              V3
            </span>
          </button>

          {/* Desktop collapse toggle */}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? '展开侧栏' : '折叠侧栏'}
            title={collapsed ? '展开侧栏' : '折叠侧栏'}
            className="hidden h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 min-[720px]:inline-flex dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-3.5 w-3.5" />
            )}
          </button>

          {/* Mobile expand/close toggle */}
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={mobileOpen ? '收起菜单' : '展开菜单'}
            title={mobileOpen ? '收起菜单' : '展开完整导航'}
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 min-[720px]:hidden dark:text-slate-400 dark:hover:bg-slate-800"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>

        {/* 6 single-line nav links — ZERO status dots on sidebar */}
        <nav className="flex-1 space-y-0.5 overflow-y-auto p-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = location === item.path || location.startsWith(`${item.path}/`);
            const showLabel = mobileOpen || !collapsed;
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => handleNav(item.path)}
                title={item.label}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-xs font-medium transition-colors',
                  active
                    ? 'bg-indigo-500/10 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100',
                  !mobileOpen && 'justify-center min-[720px]:justify-start',
                  collapsed && !mobileOpen && 'min-[720px]:justify-center',
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span
                  className={cn(
                    'truncate whitespace-nowrap',
                    !mobileOpen && 'hidden',
                    showLabel && 'min-[720px]:inline',
                    collapsed && !mobileOpen && 'min-[720px]:hidden',
                  )}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Sidebar footer: expanded shows single-line "核心在线" + icon actions; collapsed/mobile rail shows icons only */}
        <div
          className={cn(
            'flex shrink-0 items-center border-t border-slate-200 p-1.5 dark:border-slate-800',
            mobileOpen
              ? 'justify-between px-2.5'
              : collapsed
                ? 'flex-col gap-1'
                : 'flex-col gap-1 min-[720px]:flex-row min-[720px]:justify-between min-[720px]:px-2.5',
          )}
        >
          <span
            className={cn(
              'truncate whitespace-nowrap text-[11px] font-medium text-emerald-600 dark:text-emerald-400',
              !mobileOpen && 'hidden',
              !collapsed && 'min-[720px]:inline',
            )}
          >
            核心在线
          </span>
          <div
            className={cn(
              'flex items-center gap-1',
              !mobileOpen && collapsed && 'flex-col',
              !mobileOpen && !collapsed && 'flex-col min-[720px]:flex-row',
            )}
          >
            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
              aria-label="切换明暗外观"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
            </button>
            {!testNoAuth && (
              <button
                type="button"
                onClick={onLogout}
                title="退出登录"
                aria-label="退出登录"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-slate-500 hover:bg-rose-500/10 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div
        className={cn(
          'flex min-w-0 flex-1 flex-col pl-[48px] transition-[padding] duration-150',
          collapsed ? 'min-[720px]:pl-[56px]' : 'min-[720px]:pl-[164px]',
        )}
      >
        {/* Topbar with live clickable status pills ONLY */}
        <header className="sticky top-0 z-20 flex h-11 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-3 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              {activeNav.label}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {testNoAuth && (
              <span
                title="当前以 TEST_NO_AUTH=true 启动（仅限本机环回测试）"
                className="inline-flex h-6 items-center whitespace-nowrap rounded-md border border-amber-500/40 bg-amber-500/15 px-2 text-[11px] font-medium text-amber-700 dark:text-amber-300"
              >
                测试模式 · 免密
              </span>
            )}
            {/* Live Sources & Probe pill -> /nodes */}
            <button
              type="button"
              onClick={() => handleNav('/nodes')}
              className={cn(
                'inline-flex h-6 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border px-2 text-[11px] font-medium transition-colors',
                probeRunning
                  ? 'border-indigo-500/35 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                  : warnSources.length > 0
                    ? 'border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300'
                    : !enabledSources.length || okSources < enabledSources.length
                      ? 'border-slate-500/25 bg-slate-500/10 text-slate-600 dark:text-slate-300'
                      : 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
              )}
            >
              {probeRunning
                ? '⟳ 测活中'
                : !enabledSources.length
                  ? `暂无启用源 · ${availableNodes} 洗后节点`
                  : warnSources.length > 0
                    ? `▲ ${warnSources.length} 源预警 · ${availableNodes} 洗后节点`
                    : `● ${okSources}/${enabledSources.length} 源正常 · ${availableNodes} 洗后节点`}
            </button>

            {/* Live MCP status pill -> /mcp */}
            <button
              type="button"
              onClick={() => handleNav('/mcp')}
              className={cn(
                'inline-flex h-6 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border px-2 font-mono text-[11px] font-medium transition-colors',
                !mcpSettings?.enabled
                  ? 'border-slate-500/20 bg-slate-500/10 text-slate-600 dark:text-slate-300'
                  : mcpWriteCount > 0
                    ? 'border-violet-500/30 bg-violet-500/12 text-violet-700 dark:text-violet-300'
                    : 'border-sky-500/30 bg-sky-500/12 text-sky-700 dark:text-sky-300',
              )}
            >
              {!mcpSettings?.enabled
                ? 'MCP 已停用'
                : mcpWriteCount === 0
                  ? 'MCP 只读 7/18'
                  : `MCP 7读/${mcpWriteCount}写`}
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1720px] flex-1 p-3 sm:p-4">{children}</main>
      </div>
    </div>
  );
}
