import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import PageHeader from './PageHeader';

/** 设置子页共用外框，返回路径明确，直接打开子页也能回到所属菜单。 */
export default function ProfileSettingsLayout({ title, backTo = '/profile', backLabel = '我的', children }: {
  title: string; backTo?: string; backLabel?: string; children: ReactNode;
}) {
  const navigate = useNavigate();
  return <div className="mx-auto max-w-2xl px-4 pb-6 pt-4">
    <PageHeader title={title} back={{ label: backLabel, onClick: () => navigate(backTo) }} />
    {children}
  </div>;
}

export function SettingsLink({ to, from, icon: Icon, title, value }: {
  to: string; from?: '/profile'; icon: LucideIcon; title: string; value?: string;
}) {
  return <Link to={to} state={from ? { from } : undefined} className="flex min-h-16 items-center gap-3 px-4 py-3 text-left active:bg-subtle">
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sunken text-secondary" aria-hidden><Icon className="h-4.5 w-4.5" strokeWidth={1.8} /></span>
    <span className="min-w-0 flex-1 text-sm font-semibold text-ink">{title}</span>
    {value && <span className="shrink-0 text-xs text-secondary">{value}</span>}
    <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
  </Link>;
}
