import { NavLink } from 'react-router';
import { CalendarDays, Dumbbell, LayoutGrid, TrendingUp, User } from 'lucide-react';

const TABS = [
  { to: '/today', label: '训练', Icon: Dumbbell },
  { to: '/history', label: '历史', Icon: CalendarDays },
  { to: '/stats', label: '统计', Icon: TrendingUp },
  { to: '/exercises', label: '动作库', Icon: LayoutGrid },
  { to: '/profile', label: '我的', Icon: User },
] as const;

export default function BottomNav() {
  return (
    <nav aria-label="主导航" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-card/95 backdrop-blur lg:bottom-auto lg:top-0 lg:border-b lg:border-t-0">
      <div
        className="mx-auto flex max-w-xl items-stretch justify-between px-2 pb-[env(safe-area-inset-bottom)] lg:h-16 lg:max-w-[1120px] lg:items-center lg:justify-end lg:gap-1 lg:px-10 lg:pb-0"
      >
        <NavLink to="/today" className="mr-auto hidden items-center gap-3 rounded-lg font-bold tracking-wide focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent lg:flex">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-on-accent">
            <Dumbbell className="h-5 w-5" aria-hidden />
          </span>
          简练
        </NavLink>
        {TABS.map(({ to, label, Icon }) => (
          <NavLink key={to} to={to} className={({ isActive }) => `flex flex-1 flex-col items-center gap-0.5 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent lg:flex-none lg:flex-row lg:gap-2 lg:rounded-lg lg:px-4 lg:py-2.5 ${isActive ? 'lg:bg-accent-soft' : 'lg:hover:bg-subtle'}`}>
            {({ isActive }) => (
              <>
                <Icon
                  className={`h-6 w-6 transition-colors lg:h-4 lg:w-4 ${isActive ? 'text-accent' : 'text-secondary'}`}
                  strokeWidth={isActive ? 2.25 : 2}
                  aria-hidden
                />
                <span className={`text-[11px] transition-colors lg:text-sm ${isActive ? 'text-accent font-semibold' : 'text-secondary'}`}>
                  {label}
                </span>
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
