import { useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Redirect, Route, Switch, useLocation } from 'wouter';
import { api, setUnauthorizedHandler } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import type { PreviewDrawerState } from '@/components/preview-drawer';
import { ToastProvider, useToast } from '@/components/ui/Toast';
import { V3Shell } from '@/components/v3/V3Shell';
import { I18nProvider } from '@/lib/i18n';
import { ThemeProvider } from '@/lib/theme';
import { AuthScreen } from '@/pages/auth/AuthScreen';

const OverviewPage = lazy(() =>
  import('@/pages/overview/OverviewPage').then((m) => ({ default: m.OverviewPage })),
);
const NodesPoolPage = lazy(() =>
  import('@/pages/nodes/NodesPoolPage').then((m) => ({ default: m.NodesPoolPage })),
);
const TemplatesPage = lazy(() =>
  import('@/features/templates/TemplatesPage').then((m) => ({ default: m.TemplatesPage })),
);
const ProfilesPage = lazy(() =>
  import('@/features/profiles/ProfilesPage').then((m) => ({ default: m.ProfilesPage })),
);
const SettingsPage = lazy(() =>
  import('@/features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const PreviewDrawer = lazy(() =>
  import('@/components/preview-drawer').then((m) => ({ default: m.PreviewDrawer })),
);

function PageLoadingFallback() {
  return (
    <div className="flex min-h-[240px] items-center justify-center text-xs text-slate-400 dark:text-slate-500">
      正在加载页面模块...
    </div>
  );
}

function McpStagePlaceholder() {
  return (
    <div className="panel-card p-6 text-center text-xs text-slate-500 dark:text-slate-400">
      MCP 接入控制台将在 Stage 6 落地；后端 `POST /api/mcp` 18 工具与管理接口已在线。
    </div>
  );
}

function SubDeckConsole() {
  const qc = useQueryClient();
  const toast = useToast();
  const [, setLocation] = useLocation();
  const [previewDrawer, setPreviewDrawer] = useState<PreviewDrawerState>({ open: false });
  const [probeRunning, setProbeRunning] = useState(false);

  const authQuery = useQuery({
    queryKey: queryKeys.auth.status(),
    queryFn: api.authStatus,
    retry: false,
  });

  const settingsQuery = useQuery({
    queryKey: queryKeys.system.settings(),
    queryFn: api.getSettings,
    enabled: Boolean(authQuery.data?.authenticated),
    retry: false,
  });

  useEffect(() => {
    setUnauthorizedHandler(() => {
      qc.invalidateQueries({ queryKey: queryKeys.auth.status() });
    });
    return () => setUnauthorizedHandler(null);
  }, [qc]);

  const handleLogout = async () => {
    try {
      await api.logout();
      qc.clear();
      await qc.invalidateQueries({ queryKey: queryKeys.auth.status() });
      toast.info('已安全退出登录');
    } catch {
      // ignore
    }
  };

  if (authQuery.isLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] text-xs text-slate-500 dark:text-slate-400">
        正在连接 SubDeck 服务...
      </div>
    );
  }

  if (authQuery.isError || !authQuery.data) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[var(--bg-canvas)] p-4 text-center">
        <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">
          无法连接 SubDeck 后端 API
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          请确认后端服务已启动，然后点击重试
        </p>
        <button
          type="button"
          onClick={() => authQuery.refetch()}
          className="cursor-pointer rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700"
        >
          重试连接
        </button>
      </div>
    );
  }

  const auth = authQuery.data;

  if (!auth.initialized || !auth.authenticated) {
    return (
      <AuthScreen
        initialized={auth.initialized}
        onSuccess={() => {
          qc.invalidateQueries({ queryKey: queryKeys.auth.status() });
        }}
      />
    );
  }

  return (
    <>
      <V3Shell
        brandingTitle={settingsQuery.data?.brandingTitle ?? 'SubDeck'}
        probeRunning={probeRunning}
        onLogout={handleLogout}
      >
        <Suspense fallback={<PageLoadingFallback />}>
          <Switch>
            <Route path="/overview">
              <OverviewPage />
            </Route>
            <Route path="/nodes">
              <NodesPoolPage onProbingChange={setProbeRunning} />
            </Route>
            <Route path="/strategies/:schemeId?">
              {(params) => (
                <TemplatesPage
                  initialTemplateId={params.schemeId ?? null}
                  onOpenPreview={(payload) =>
                    setPreviewDrawer({ open: true, mode: 'template', ...payload })
                  }
                />
              )}
            </Route>
            <Route path="/outputs/:profileId?">
              <ProfilesPage
                onJumpToPreview={(profileId) =>
                  setPreviewDrawer({ open: true, mode: 'profile', profileId })
                }
                onEditTemplate={(templateId) => setLocation(`/strategies/${templateId}`)}
              />
            </Route>
            <Route path="/mcp">
              <McpStagePlaceholder />
            </Route>
            <Route path="/settings">
              <SettingsPage />
            </Route>
            <Route>
              <Redirect to="/overview" />
            </Route>
          </Switch>
        </Suspense>
      </V3Shell>

      {previewDrawer.open && (
        <Suspense fallback={null}>
          <PreviewDrawer state={previewDrawer} onClose={() => setPreviewDrawer({ open: false })} />
        </Suspense>
      )}
    </>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <I18nProvider>
        <ToastProvider>
          <SubDeckConsole />
        </ToastProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
export default App;
