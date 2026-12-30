import { lazy, Suspense, useEffect } from 'react';
import { WifiOff } from 'lucide-react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { useAuthStore } from './stores/auth';
import BottomNav from './components/BottomNav';
import RestTimer from './components/RestTimer';
import LoginPage from './pages/LoginPage';
import TodayPage from './pages/TodayPage';
import HistoryPage from './pages/HistoryPage';
// 统计页独占 echarts（约 900KB），页面级动态导入使其不进入登录/训练首屏包
const StatsPage = lazy(() => import('./pages/StatsPage'));
import ExercisesPage from './pages/ExercisesPage';
import ProfilePage from './pages/ProfilePage';
import RestSettingsPage from './pages/RestSettingsPage';
import McpToolsPage from './pages/McpToolsPage';
import SettingsPage, { SettingsDetailPage } from './pages/SettingsPage';
import AccountSettingsPage from './pages/AccountSettingsPage';
import TrainingDayTypesPage from './pages/TrainingDayTypesPage';
import TrainingRecoveryBoundary from './components/TrainingRecoveryBoundary';
import AsyncPanelBoundary from './components/AsyncPanelBoundary';

function FullscreenSpinner() {
  return (
    <div className="flex h-screen items-center justify-center">
      <div className="h-10 w-10 animate-spin rounded-full border-4 border-line border-t-accent" />
    </div>
  );
}

/** 认证门：启动时先恢复会话（Loading），失败才显示登录页，避免闪屏 */
function AuthGate({ children }: { children: React.ReactNode }) {
  const status = useAuthStore((s) => s.status);
  const bootstrap = useAuthStore((s) => s.bootstrap);
  const error = useAuthStore((s) => s.error);
  const userId = useAuthStore((s) => s.user?.id);
  const recoveryRevision = useAuthStore((s) => s.recoveryRevision);

  useEffect(() => {
    if (status === 'loading') {
      void bootstrap();
    }
  }, [status, bootstrap]);

  if (status === 'loading' || status === 'updating') return <FullscreenSpinner />;
  if (status === 'offline') return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
      <span aria-hidden className="mb-1 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent-text"><WifiOff className="h-7 w-7" strokeWidth={1.75} /></span>
      <h1 className="text-lg font-bold">{error || '暂时无法连接服务器'}</h1>
      <p className="max-w-xs text-sm text-secondary">登录凭据已保留。需联网恢复一次，之后断网也能直接打开记录训练。</p>
      <button className="mt-2 min-h-12 rounded-xl bg-accent px-6 font-semibold text-on-accent active:scale-[0.98]" onClick={() => void bootstrap()}>重试连接</button>
    </div>
  );
  if (status === 'guest') return <>{error && <p role="alert" className="p-4 text-danger">{error}</p>}<LoginPage /></>;
  // 同账号换凭据也清过训练内存，必须重新恢复；普通 token 续期不重挂。
  return <div key={`${userId}:${recoveryRevision}`}><TrainingRecoveryBoundary>{children}</TrainingRecoveryBoundary></div>;
}

const PROTECTED = ['/today', '/history', '/stats', '/exercises', '/profile'];

export default function App() {
  const location = useLocation();
  const isProtected = PROTECTED.some((p) => location.pathname.startsWith(p));

  return (
    <AuthGate>
      <div className={`app-shell mx-auto min-h-screen max-w-xl bg-surface md:max-w-[1120px] lg:px-6 lg:pt-20 ${location.pathname === '/stats' ? 'stats-shell' : ''}`}>
        {/* key 随路由重挂，触发入场动画；同路由参数变化（如历史详情返回列表）行为也更干净 */}
        <div key={location.pathname} className="animate-page-in">
          <Routes>
            <Route path="/" element={<Navigate to="/today" replace />} />
            <Route path="/today" element={<TodayPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/history/:workoutId" element={<HistoryPage />} />
            <Route path="/stats" element={<AsyncPanelBoundary><Suspense fallback={<FullscreenSpinner />}><StatsPage /></Suspense></AsyncPanelBoundary>} />
            <Route path="/exercises" element={<ExercisesPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/profile/training-days" element={<TrainingDayTypesPage />} />
            <Route path="/profile/rest" element={<RestSettingsPage />} />
            <Route path="/profile/mcp" element={<McpToolsPage />} />
            <Route path="/profile/settings" element={<SettingsPage />} />
            <Route path="/profile/settings/reminders" element={<SettingsDetailPage section="reminders" />} />
            <Route path="/profile/settings/appearance" element={<SettingsDetailPage section="appearance" />} />
            <Route path="/profile/settings/update" element={<SettingsDetailPage section="update" />} />
            <Route path="/profile/settings/account" element={<AccountSettingsPage />} />
            <Route path="*" element={<Navigate to="/today" replace />} />
          </Routes>
        </div>
      </div>
      {isProtected && <BottomNav />}
      <RestTimer />
    </AuthGate>
  );
}
