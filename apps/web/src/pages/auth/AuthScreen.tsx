import { Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { ApiError, api } from '@/api/client';
import { V3Button } from '@/components/v3/Primitives';
import { useTheme } from '@/lib/theme';

export interface AuthScreenProps {
  initialized: boolean;
  onSuccess: () => void;
}

export function AuthScreen({ initialized, onSuccess }: AuthScreenProps) {
  const { theme, toggleTheme } = useTheme();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!initialized) {
      if (password.length < 10) {
        setError('管理员密码长度至少为 10 位。');
        return;
      }
      if (password !== confirm) {
        setError('两次输入的密码不一致。');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (!initialized) {
        await api.setupAdmin({ username: username.trim() || 'admin', password });
      } else {
        await api.login({ username: username.trim() || 'admin', password });
      }
      onSuccess();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '认证失败，请检查账号和密码。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] px-4 pt-12 pb-10 sm:pt-20">
      <div className="mx-auto w-full max-w-[400px]">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
                SubDeck
              </span>
              <span className="rounded bg-indigo-500/12 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                V3
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="切换明暗外观"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <div className="panel-card overflow-hidden">
          <div className="panel-head">
            <div className="flex items-center gap-2">
              <Lock className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              <h1 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {initialized ? '管理员登录' : '首次初始化管理员账号'}
              </h1>
            </div>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {initialized ? 'Cookie 会话鉴权' : '初次部署'}
            </span>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3 p-4">
            {!initialized && (
              <div className="rounded-lg border border-sky-500/25 bg-sky-500/8 px-3 py-2 text-[11px] leading-relaxed text-sky-900 dark:text-sky-200">
                管理员密码（至少 10 位）经 PBKDF2-SHA256
                哈希存库，仅用于控制台登录。订阅链接、节点凭据与 MCP Token 统一由运行时{' '}
                <code className="font-mono font-semibold">APP_SECRET</code> 经 AES-256-GCM
                加密（Cloudflare Workers 需先通过{' '}
                <code className="font-mono">wrangler secret put APP_SECRET</code> 注入）。
              </div>
            )}

            <div className="space-y-1">
              <label
                htmlFor="subdeck-username"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-300"
              >
                管理员账号
              </label>
              <input
                id="subdeck-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                className="v3-input w-full"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="subdeck-password"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-300"
              >
                {initialized ? '密码' : '设置管理员密码（≥ 10 位）'}
              </label>
              <input
                id="subdeck-password"
                type="password"
                autoComplete={initialized ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={initialized ? '输入管理员密码' : '至少 10 位字母、数字或符号组合'}
                required
                className="v3-input w-full"
              />
            </div>

            {!initialized && (
              <div className="space-y-1">
                <label
                  htmlFor="subdeck-password-confirm"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-300"
                >
                  确认密码
                </label>
                <input
                  id="subdeck-password-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="再次输入密码"
                  required
                  className="v3-input w-full"
                />
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
              >
                {error}
              </div>
            )}

            <V3Button
              type="submit"
              variant="primary"
              size="md"
              className="w-full"
              disabled={submitting}
            >
              {submitting ? '正在验证...' : initialized ? '登录控制台' : '完成初始化并进入'}
            </V3Button>
          </form>
        </div>

        <p className="mt-3 text-center text-[11px] text-slate-400 dark:text-slate-500">
          HttpOnly · SameSite=Lax · HMAC-SHA256 会话保护
        </p>
      </div>
    </div>
  );
}
