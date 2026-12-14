import { lazy, Suspense, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, setUnauthorizedHandler } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { ToastProvider, useToast } from '@/components/ui/Toast';
import { I18nProvider } from '@/lib/i18n';
import { ThemeProvider } from '@/lib/theme';
import { AppShell, type NavTab } from '@/components/layout/AppShell';
import type { PreviewDrawerState } from '@/components/PreviewDrawer';
import { AuthScreen } from '@/features/auth/AuthScreen';
import { DashboardPage } from '@/features/dashboard/DashboardPage';

const SourcesPage = lazy(() =>
  import('@/features/sources/SourcesPage').then((m) => ({ default: m.SourcesPage })),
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
  import('@/components/PreviewDrawer').then((m) => ({ default: m.PreviewDrawer })),
);

function PageLoadingFallback() {
  return (
    <div className="flex min-h-[240px] items-center justify-center text-xs text-slate-400 dark:text-slate-500">
      正在加载页面模块...
    </div>
  );
}

function SubDeckConsole() {
  const qc = useQueryClient();
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [previewDrawer, setPreviewDrawer] = useState<PreviewDrawerState>({ open: false });

  const authQuery = useQuery({
    queryKey: queryKeys.auth.status(),
    queryFn: api.authStatus,
    retry: false,
  });

  const healthQuery = useQuery({
    queryKey: queryKeys.system.health(),
    queryFn: api.health,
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
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500 dark:bg-slate-950 dark:text-slate-400">
        正在连接 SubDeck 服务...
      </div>
    );
  }

  if (authQuery.isError || !authQuery.data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 p-4 text-center dark:bg-slate-950">
        <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">
          无法连接 SubDeck 后端 API
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          请确认后端服务已启动，然后点击重试
        </p>
        <button
          type="button"
          onClick={() => authQuery.refetch()}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600"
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
      <AppShell
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        username={auth.user?.username}
        brandingTitle={settingsQuery.data?.brandingTitle ?? 'SubDeck'}
        health={healthQuery.data}
        onLogout={handleLogout}
      >
        {activeTab === 'dashboard' && (
          <DashboardPage
            onNavigate={setActiveTab}
            onOpenPreview={(profileId) =>
              setPreviewDrawer({ open: true, mode: 'profile', profileId })
            }
          />
        )}
        <Suspense fallback={<PageLoadingFallback />}>
          {activeTab === 'sources' && <SourcesPage />}
          {activeTab === 'templates' && (
            <TemplatesPage
              initialTemplateId={editingTemplateId}
              onOpenPreview={(payload) =>
                setPreviewDrawer({ open: true, mode: 'template', ...payload })
              }
            />
          )}
          {activeTab === 'profiles' && (
            <ProfilesPage
              onJumpToPreview={(profileId) =>
                setPreviewDrawer({ open: true, mode: 'profile', profileId })
              }
              onEditTemplate={(templateId) => {
                setEditingTemplateId(templateId);
                setActiveTab('templates');
              }}
            />
          )}
          {activeTab === 'settings' && <SettingsPage />}
        </Suspense>
      </AppShell>

      {previewDrawer.open && (
        <Suspense fallback={null}>
          <PreviewDrawer
            state={previewDrawer}
            onClose={() => setPreviewDrawer({ open: false })}
          />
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
