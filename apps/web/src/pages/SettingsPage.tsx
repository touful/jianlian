import { BellRing, Download, LockKeyhole, Palette } from 'lucide-react';
import { Navigate, useLocation } from 'react-router';
import ProfileSettingsLayout, { SettingsLink } from '../components/ProfileSettingsLayout';
import ThemeSettings from '../components/ThemeSettings';
import ReminderSettings from '../components/ReminderSettings';
import AppUpdate from '../components/AppUpdate';
import { supportsApkUpdates } from '../lib/app-updater';
import { isNative } from '../lib/platform';
import { THEME_OPTIONS, useTheme } from '../lib/theme';

export default function SettingsPage() {
  const theme = useTheme(state => state.preference);
  return <ProfileSettingsLayout title="设置">
    <h2 className="section-label">提醒与显示</h2>
    <div className="surface-card mb-6 divide-y divide-line-soft overflow-hidden">
      {isNative() && <SettingsLink to="/profile/settings/reminders" icon={BellRing} title="提醒与声音" />}
      <SettingsLink to="/profile/settings/appearance" icon={Palette} title="外观" value={THEME_OPTIONS.find(option => option.value === theme)?.label} />
    </div>
    <h2 className="section-label">应用与账户</h2>
    <div className="surface-card divide-y divide-line-soft overflow-hidden">
      {supportsApkUpdates() && <SettingsLink to="/profile/settings/update" icon={Download} title="应用更新" />}
      <SettingsLink to="/profile/settings/account" icon={LockKeyhole} title="账户与安全" />
    </div>
  </ProfileSettingsLayout>;
}

const DETAIL_TITLES = { reminders: '提醒与声音', appearance: '外观', update: '应用更新' } as const;
export function SettingsDetailPage({ section }: { section: keyof typeof DETAIL_TITLES }) {
  const fromProfile = useLocation().state?.from === '/profile';
  const backTo = fromProfile ? '/profile' : '/profile/settings';
  if ((section === 'reminders' && !isNative()) || (section === 'update' && !supportsApkUpdates())) return <Navigate to={backTo} replace />;
  return <ProfileSettingsLayout title={DETAIL_TITLES[section]} backTo={backTo} backLabel={fromProfile ? '我的' : '设置'}>
    {section === 'reminders' ? <ReminderSettings /> : section === 'appearance' ? <ThemeSettings /> : <AppUpdate />}
  </ProfileSettingsLayout>;
}
