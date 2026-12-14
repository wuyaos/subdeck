import { ArrowRight, KeyRound, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { ApiError, api } from '@/api/client';
import { Button, Card, FieldLabel, Input } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';

export function AuthScreen({
  initialized,
  brandingTitle = 'SubDeck',
  onSuccess,
}: {
  initialized: boolean;
  brandingTitle?: string;
  onSuccess: () => void;
}) {
  const toast = useToast();
  const { t } = useI18n();
  const { resolvedTheme, toggleTheme } = useTheme();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!initialized) {
      if (password.length < 10) {
        setErrorMsg(t('管理员密码至少需要 10 位字符', 'Password must be at least 10 characters'));
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg(t('两次输入的密码不一致', 'Passwords do not match'));
        return;
      }
    }

    setLoading(true);
    try {
      if (!initialized) {
        await api.setupAdmin({ username: username.trim() || 'admin', password });
        toast.success(
          t('初始化完成', 'Setup complete'),
          t('欢迎使用 SubDeck 控制台', 'Welcome to SubDeck'),
        );
      } else {
        await api.login({ username: username.trim(), password });
        toast.success(t('登录成功', 'Signed in'));
      }
      onSuccess();
    } catch (err) {
      const rawMsg = err instanceof ApiError ? err.message : '';
      const isInvalidCreds = rawMsg.trim().toLowerCase() === 'invalid username or password.';
      const msg = isInvalidCreds
        ? '用户名或密码错误，请检查后重试'
        : rawMsg || t('操作失败，请重试', 'Request failed');
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-50 via-indigo-50/30 to-slate-100 p-4 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={resolvedTheme === 'dark' ? '切换至浅色模式' : '切换至深色模式'}
        className="absolute top-4 right-4 inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/80 px-3 py-1.5 text-xs font-medium text-slate-600 shadow-xs backdrop-blur-sm transition-colors hover:bg-white hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
      >
        {resolvedTheme === 'dark' ? (
          <Sun className="h-3.5 w-3.5" />
        ) : (
          <Moon className="h-3.5 w-3.5" />
        )}
        <span>{resolvedTheme === 'dark' ? '浅色' : '深色'}</span>
      </button>

      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-md shadow-indigo-500/20">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {brandingTitle}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {initialized
              ? t(
                  '订阅编排、链式代理与多客户端分发控制台',
                  'Subscription orchestration & multi-client distribution console',
                )
              : t(
                  '首次运行初始化向导 / 创建管理员账号',
                  'First-run setup wizard / Create admin account',
                )}
          </p>
        </div>

        <Card className="p-6 shadow-sm">
          <form onSubmit={handleSubmit} className="space-y-4">
            {!initialized && (
              <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 p-3 text-xs leading-relaxed text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-200">
                {t(
                  'SubDeck 使用 AES-256-GCM 加密存储您的机场订阅链接与节点凭据。请设置一个高强度管理员密码（至少 10 位）。',
                  'SubDeck encrypts subscription URLs and node credentials with AES-256-GCM. Please set a strong password (min 10 chars).',
                )}
              </div>
            )}

            <FieldLabel label={t('管理员用户名', 'Username')}>
              <Input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                placeholder="admin"
                required
              />
            </FieldLabel>

            <FieldLabel
              label={t('密码', 'Password')}
              hint={!initialized ? t('至少 10 位字符', 'Min 10 chars') : undefined}
            >
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={initialized ? 'current-password' : 'new-password'}
                placeholder="••••••••••"
                required
              />
            </FieldLabel>

            {!initialized && (
              <FieldLabel label={t('确认密码', 'Confirm Password')}>
                <Input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="••••••••••"
                  required
                />
              </FieldLabel>
            )}

            {errorMsg && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
                {errorMsg}
              </div>
            )}

            <Button type="submit" loading={loading} className="w-full">
              {initialized ? <Lock className="h-4 w-4" /> : <KeyRound className="h-4 w-4" />}
              {initialized
                ? t('登录控制台', 'Sign In')
                : t('完成初始化并进入', 'Initialize & Continue')}
              <ArrowRight className="h-4 w-4" />
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
