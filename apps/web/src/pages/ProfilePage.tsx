import { Link } from 'react-router';
import { BellRing, Blocks, CalendarRange, ChevronRight, Download, Palette, Timer, UserRound } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import SourceLink from '../components/SourceLink';
import { SettingsLink } from '../components/ProfileSettingsLayout';
import { THEME_OPTIONS, useTheme } from '../lib/theme';
import { supportsApkUpdates } from '../lib/app-updater';
import { isNative } from '../lib/platform';
import { DEFAULT_REST_SECONDS } from '@jiansheng/shared';
import { useAuthStore } from '../stores/auth';

export default function ProfilePage() {
  const user = useAuthStore(state => state.user);
  const savedDefault = user?.defaultRestSeconds ?? DEFAULT_REST_SECONDS;
  const theme = useTheme(state => state.preference);
  return <div className="mx-auto max-w-2xl px-4 pb-6 pt-4">
    <PageHeader title="我的" />
    <Link to="/profile/settings/account" state={{ from: '/profile' }} className="surface-card mb-6 flex min-h-22 items-center gap-3 p-4 active:bg-subtle">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-text" aria-hidden><UserRound className="h-5 w-5" strokeWidth={1.8} /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-lg font-semibold text-ink">{user?.username}</span>
        <span className="mt-0.5 flex items-center gap-2 text-xs text-secondary">
          <span className="shrink-0">账户与安全</span>
          {user?.email && <><span aria-hidden className="text-muted">·</span><span className="truncate">{user.email}</span></>}
        </span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
    </Link>
    <section aria-labelledby="profile-training-title" className="mb-6">
      <h2 id="profile-training-title" className="section-label">训练</h2>
      <div className="surface-card divide-y divide-line-soft overflow-hidden">
        <SettingsLink to="/profile/training-days" icon={CalendarRange} title="训练计划" />
        <SettingsLink to="/profile/rest" icon={Timer} title="组间休息" value={`默认 ${savedDefault} 秒`} />
      </div>
    </section>
    <section aria-labelledby="profile-application-title">
      <h2 id="profile-application-title" className="section-label">应用</h2>
      <div className="surface-card divide-y divide-line-soft overflow-hidden">
        <SettingsLink to="/profile/mcp" icon={Blocks} title="MCP接入" />
        {isNative() && <SettingsLink to="/profile/settings/reminders" from="/profile" icon={BellRing} title="提醒与声音" />}
        <SettingsLink to="/profile/settings/appearance" from="/profile" icon={Palette} title="外观" value={THEME_OPTIONS.find(option => option.value === theme)?.label} />
        {supportsApkUpdates() && <SettingsLink to="/profile/settings/update" from="/profile" icon={Download} title="应用更新" />}
      </div>
    </section>
    <SourceLink />
  </div>;
}
