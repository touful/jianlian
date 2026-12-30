import { useState } from 'react';
import { Dumbbell, Eye, EyeOff } from 'lucide-react';
import { apiErrorMessage } from '../api/client';
import { useAuthStore } from '../stores/auth';
import { useShallow } from 'zustand/react/shallow';
import SourceLink from '../components/SourceLink';

type Mode = 'login' | 'register';

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>('login');
  const [username, setUsername] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const auth = useAuthStore(useShallow(s => ({ login: s.login, register: s.register })));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!username.trim()) return setError('请输入用户名');
    if (pw.length < 8) return setError('密码至少 8 位');
    if (mode === 'register') {
      if (pw !== pw2) return setError('两次输入的密码不一致');
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        return setError('邮箱格式不正确');
      }
    }
    setBusy(true);
    try {
      if (mode === 'login') {
        await auth.login({ username: username.trim(), password: pw });
      } else {
        await auth.register({
          username: username.trim(),
          password: pw,
          email: email.trim() || undefined,
        });
      }
      // 成功后 AuthGate 自动切主页
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const inputCls =
    'w-full rounded-xl border border-line bg-card px-4 py-3 text-base outline-none focus:border-accent focus:ring-2 focus:ring-accent-line';

  return (
    <div className="flex min-h-screen flex-col justify-center px-8 py-10 lg:px-12">
      <div className="mx-auto w-full max-w-sm lg:grid lg:max-w-[960px] lg:grid-cols-[1fr_384px] lg:items-center lg:gap-20">
        <div className="mb-8 text-center lg:mb-0 lg:text-left">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-accent text-on-accent lg:mx-0">
            <Dumbbell className="h-8 w-8" strokeWidth={2} aria-hidden />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-wide lg:mt-6 lg:text-3xl">简练</h1>
          <p className="mt-2 text-sm text-secondary">专注动作录入 · 本机离线先存 · 精确统计回顾</p>
        </div>

        <div className="lg:rounded-3xl lg:border lg:border-line lg:bg-card lg:p-8">
        <div className="mb-5 grid grid-cols-2 rounded-xl bg-sunken p-1 text-sm font-medium">
          {(['login', 'register'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => {
                setMode(m);
                setError('');
              }}
              className={`rounded-lg py-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                mode === m ? 'bg-card text-accent shadow-sm' : 'text-secondary'
              }`}
            >
              {m === 'login' ? '登录' : '注册'}
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="space-y-3">
          <div>
            <label htmlFor="auth-username" className="mb-1.5 block text-sm font-medium text-body">用户名</label>
            <input
              id="auth-username"
              name="username"
              className={inputCls}
              placeholder={mode === 'login' ? '请输入用户名' : '3-32 位字母/数字'}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
            />
          </div>
          <div>
            <label htmlFor="auth-password" className="mb-1.5 block text-sm font-medium text-body">密码</label>
            <div className="relative">
              <input
                id="auth-password"
                name="password"
                className={`${inputCls} pr-14`}
                type={showPassword ? 'text' : 'password'}
                placeholder={mode === 'login' ? '请输入密码' : '设置密码（至少 8 位）'}
                value={pw}
                onChange={(e) => setPw(e.target.value)}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              />
              <button
                type="button"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                aria-controls={mode === 'register' ? 'auth-password auth-confirm-password' : 'auth-password'}
                title={mode === 'register' ? '同时显示或隐藏两次输入的密码' : undefined}
                className="absolute inset-y-1 right-1 flex w-11 items-center justify-center rounded-lg text-secondary hover:bg-subtle focus-visible:outline-2 focus-visible:outline-accent"
              >
                {showPassword ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}
              </button>
            </div>
          </div>
          {mode === 'register' && (
            <>
              <div>
                <label htmlFor="auth-confirm-password" className="mb-1.5 block text-sm font-medium text-body">确认密码</label>
                <input
                  id="auth-confirm-password"
                  name="confirmPassword"
                  className={inputCls}
                  type={showPassword ? 'text' : 'password'}
                  placeholder="请再次输入密码"
                  value={pw2}
                  onChange={(e) => setPw2(e.target.value)}
                  autoComplete="new-password"
                />
              </div>
              <div>
                <label htmlFor="auth-email" className="mb-1.5 block text-sm font-medium text-body">邮箱 <span className="font-normal text-secondary">（选填）</span></label>
                <input
                  id="auth-email"
                  name="email"
                  className={inputCls}
                  type="email"
                  placeholder="请输入邮箱地址"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                />
              </div>
            </>
          )}

          {error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-accent py-3 text-base font-semibold text-on-accent shadow-sm transition hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.98] disabled:opacity-50"
          >
            {busy ? '请稍候…' : mode === 'login' ? '登录' : '注册并登录'}
          </button>
        </form>
        <SourceLink />
        </div>
      </div>
    </div>
  );
}
