import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuthStore } from '../stores/auth';
import { useTimerStore } from '../stores/timer';
import { loadTrainingState, pendingSets, persistedTimer, persistTimer, flushDrafts, usePersistenceStatus } from '../lib/training-persistence';
import { submissionKey, updateSubmission } from '../lib/training-drafts';
import { reconcilePendingSets } from '../lib/set-recovery';
import { checkReminderStatus, syncRestNotification, onRestNotificationTap, restoreNativeRestTimer, onNativeRestTimerChanged } from '../lib/rest-notifications';
import { loadOfflineTraining, resetSyncBackoff, syncOfflineTraining } from '../lib/offline-training';
import { isNative } from '../lib/platform';
import { sessionGeneration } from '../lib/session-boundary';
import { apiErrorMessage } from '../api/client';
import { coalescedTask } from '../lib/coalesced-task';
import { activateSettingsSync, flushPendingSettings, withPendingDefault } from '../lib/pending-settings';
import { DEFAULT_REST_SECONDS } from '@jiansheng/shared';
// use-plan-refresh已静态引入同一插件，动态导入不会拆分chunk，统一为静态导入。
import { App } from '@capacitor/app';

export default function TrainingRecoveryBoundary({ children }: { children: React.ReactNode }) {
  const userId = useAuthStore(s => s.user!.id);
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const storageError = usePersistenceStatus(s => s.errors[userId]);
  useEffect(() => {
    let disposed = false;
    const generation = sessionGeneration();
    void Promise.all([loadTrainingState(userId), loadOfflineTraining(userId)]).then(async () => {
      if (disposed || generation !== sessionGeneration()) return;
      for (const record of pendingSets(userId)) updateSubmission(submissionKey(userId, record.workoutId, record.entryId), {
        busy: false, pending: { weight: record.weight, reps: record.reps }, error: '有待确认记录，请核对或重试同一组',
      });
      const timer = persistedTimer(userId);
      if (isNative()) {
        const native = await restoreNativeRestTimer(userId, timer, () => {
          if (disposed || generation !== sessionGeneration()) throw new Error('训练恢复已取消');
        });
        const { revision: nativeRevision, ...state } = native;
        useTimerStore.setState({ ...state, nativeRevision });
      } else {
        const finished = !!timer && !timer.paused && timer.endTs !== null && timer.endTs <= Date.now();
        useTimerStore.setState({ ownerId: userId, nativeRevision: 0, token: timer?.token ?? '', startedAt: timer?.startedAt ?? 0, running: !!timer && !finished,
          paused: timer?.paused ?? false, endTs: finished ? null : timer?.endTs ?? null,
          pausedRemaining: timer?.pausedRemaining ?? null, totalSeconds: timer?.totalSeconds ?? DEFAULT_REST_SECONDS, finished });
      }
      setError(''); setReady(true);
    }).catch(err => { if (!disposed) setError(apiErrorMessage(err)); });
    return () => { disposed = true; };
  }, [userId, attempt]);

  useEffect(() => {
    if (!ready) return;
    let disposed = false;
    let reconciling = false;
    let removeNative: (() => void) | undefined;
    let removeTap: (() => void) | undefined;
    let removeTimer: (() => void) | undefined;
    const stopSettingsSync = activateSettingsSync(userId, user => {
      if (disposed || useAuthStore.getState().user?.id !== userId) return;
      const effective = withPendingDefault(user);
      useAuthStore.setState({ user: effective });
      useTimerStore.getState().setDefault(effective.defaultRestSeconds);
    });
    const reconcile = async () => {
      if (disposed || reconciling || !pendingSets(userId).length) return;
      reconciling = true;
      try { await reconcilePendingSets(userId); }
      catch (err) { if (!disposed) for (const value of pendingSets(userId)) updateSubmission(submissionKey(userId, value.workoutId, value.entryId), { error: `待确认：${apiErrorMessage(err)}` }); }
      finally { reconciling = false; }
    };
    const foreground = coalescedTask(async () => {
      if (disposed) return;
      resetSyncBackoff();
      void reconcile(); void syncOfflineTraining(userId); void flushPendingSettings(userId);
      if (isNative()) {
        await checkReminderStatus();
      }
    });
    const visible = () => {
      if (document.visibilityState === 'hidden') flushDrafts();
      else foreground.request();
    };
    const subscription = useTimerStore.subscribe((value, previous) => {
      if (value.ownerId !== userId) return;
      if (value.running === previous.running && value.paused === previous.paused && value.endTs === previous.endTs
        && value.pausedRemaining === previous.pausedRemaining && value.token === previous.token && value.finished === previous.finished) return;
      if (!isNative()) void persistTimer(userId, value.running ? { startedAt: value.startedAt, endTs: value.endTs, pausedRemaining: value.pausedRemaining, paused: value.paused, totalSeconds: value.totalSeconds, token: value.token } : null).catch(() => setError('休息状态保存失败，重新打开后可能无法恢复'));
      syncRestNotification(value);
    });
    document.addEventListener('visibilitychange', visible);
    const online = () => { resetSyncBackoff(); void reconcile(); void syncOfflineTraining(userId); void flushPendingSettings(userId); };
    window.addEventListener('online', online);
    window.addEventListener('pagehide', flushDrafts);
    const storage = (event: StorageEvent) => {
      if (event.key === `js_training_offline_v1:${userId}`) void loadOfflineTraining(userId).then(() => syncOfflineTraining(userId)).catch(() => setError('其他页面的训练记录暂时无法恢复，请重试'));
      if (event.key === `js_pending_settings_v1:${userId}`) void flushPendingSettings(userId);
    };
    window.addEventListener('storage', storage);
    if (isNative()) {
      void (async () => {
        const listener = await App.addListener('appStateChange', ({ isActive }) => {
          if (!isActive) flushDrafts();
          else foreground.request(); // 原生事件先于网页可见状态时也能正常恢复。
        });
        if (disposed) void listener.remove(); else removeNative = () => { void listener.remove(); };
      })().catch(() => {});
      void (async () => {
        const listener = await onRestNotificationTap(() => { if (!disposed) navigateRef.current('/today'); });
        if (disposed) void listener.remove(); else removeTap = () => { void listener.remove(); };
      })().catch(() => {});
      void (async () => {
        const listener = await onNativeRestTimerChanged();
        if (disposed) void listener.remove();
        else {
          removeTimer = () => { void listener.remove(); };
          await checkReminderStatus(); // 补齐 attach 与注册监听之间发生的原生状态变化。
        }
      })().catch(() => {});
    }
    void reconcile();
    void syncOfflineTraining(userId);
    return () => {
      disposed = true; subscription(); removeNative?.(); removeTap?.(); removeTimer?.(); flushDrafts();
      stopSettingsSync();
      foreground.dispose(); window.removeEventListener('storage', storage);
      document.removeEventListener('visibilitychange', visible); window.removeEventListener('online', online); window.removeEventListener('pagehide', flushDrafts);
      // 账号退出由 auth 显式取消；同账号改密重建此边界不能丢掉原生休息。
    };
  }, [ready, userId]);
  if (!ready) return <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">{!error && <div aria-hidden className="h-10 w-10 animate-spin rounded-full border-4 border-line border-t-accent" />}<p role="status" className={error ? 'max-w-xs font-semibold' : 'text-sm text-secondary'}>{error || '恢复本机训练记录…'}</p>{error && <button type="button" onClick={() => setAttempt(n => n + 1)} className="min-h-12 rounded-xl bg-accent px-6 font-semibold text-on-accent">重试恢复</button>}</div>;
  return <>{(error || storageError) && <p role="alert" className="bg-accent-soft px-4 py-2 text-sm text-accent-text">{error || storageError}</p>}{children}</>;
}
