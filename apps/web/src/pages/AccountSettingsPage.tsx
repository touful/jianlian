import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { LockKeyhole } from 'lucide-react';
import DisclosureIcon from '../components/DisclosureIcon';
import ConfirmDialog from '../components/ConfirmDialog';
import ProfileSettingsLayout from '../components/ProfileSettingsLayout';
import { apiErrorMessage } from '../api/client';
import { useAuthStore } from '../stores/auth';

export default function AccountSettingsPage() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const doChangePw = useAuthStore((s) => s.changePassword);
  const navigate = useNavigate();
  const fromProfile = useLocation().state?.from === '/profile';

  const [showChange, setShowChange] = useState(false);
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [newPw2, setNewPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [okMsg, setOkMsg] = useState('');
  const [askLogout, setAskLogout] = useState(false);

  async function submitChange() {
    setError('');
    if (newPw.length < 8) return setError('新密码至少 8 位');
    if (newPw !== newPw2) return setError('两次输入的新密码不一致');
    setBusy(true);
    try {
      await doChangePw({ 'oldPassword': oldPw, 'newPassword': newPw });
      setShowChange(false);
      setOldPw('');
      setNewPw('');
      setNewPw2('');
      setOkMsg('密码已修改');
      setTimeout(() => setOkMsg(''), 3000);
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const inputCls =
    'w-full rounded-xl border border-line bg-card px-4 py-3 text-base outline-none focus:border-accent';
  return <ProfileSettingsLayout title="账户与安全" backTo={fromProfile ? '/profile' : '/profile/settings'} backLabel={fromProfile ? '我的' : '设置'}>
    <div className="surface-card mb-6 px-4 py-3">
      <div className="flex min-h-11 items-center justify-between gap-4 text-sm"><span className="text-secondary">用户名</span><span className="truncate font-medium">{user?.username}</span></div>
      {user?.email && <div className="flex min-h-11 items-center justify-between gap-4 text-sm"><span className="shrink-0 text-secondary">邮箱</span><span className="truncate">{user.email}</span></div>}
    </div>
    {okMsg && <p role="status" className="mb-4 rounded-xl bg-success-soft px-3 py-2 text-sm text-success">{okMsg}</p>}
    <div className="surface-card overflow-hidden">
      <button type="button" onClick={() => setShowChange(value => !value)} aria-expanded={showChange} className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-sm font-semibold active:bg-subtle">
        <LockKeyhole className="h-5 w-5 text-secondary" aria-hidden /><span className="flex-1 text-left">修改密码</span><DisclosureIcon expanded={showChange} />
      </button>
    {showChange && (
      <div className="space-y-3 border-t border-line-soft px-4 py-4">
        <input
          className={inputCls}
          type="password"
          aria-label="当前密码"
          placeholder="当前密码"
          autoComplete="current-password"
          value={oldPw}
          onChange={(e) => setOldPw(e.target.value)}
        />
        <input
          className={inputCls}
          type="password"
          aria-label="新密码"
          placeholder="新密码（至少 8 位）"
          autoComplete="new-password"
          value={newPw}
          onChange={(e) => setNewPw(e.target.value)}
        />
        <input
          className={inputCls}
          type="password"
          aria-label="确认新密码"
          placeholder="确认新密码"
          autoComplete="new-password"
          value={newPw2}
          onChange={(e) => setNewPw2(e.target.value)}
        />
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <button
          type="button"
          disabled={busy}
          onClick={submitChange}
          className="min-h-12 w-full rounded-xl bg-accent py-3 font-bold text-on-accent active:scale-[0.98] disabled:opacity-50"
        >
          {busy ? '提交中…' : '确认修改'}
        </button>
      </div>
    )}
    </div>
    <button type="button" onClick={() => setAskLogout(true)} className="mt-8 min-h-12 w-full rounded-xl border border-line bg-card text-sm font-medium text-danger active:bg-danger-soft">退出登录</button>
    <ConfirmDialog
        open={askLogout}
        title="退出登录？"
        description="退出后需要重新输入密码登录。"
        danger
        confirmText="退出"
        onCancel={() => setAskLogout(false)}
        onConfirm={async () => {
          setAskLogout(false);
          await logout();
          navigate('/today');
        }}
    />
  </ProfileSettingsLayout>;
}
