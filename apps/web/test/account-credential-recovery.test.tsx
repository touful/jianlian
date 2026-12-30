import { pendingSet } from './fixtures/pending-set';
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { UserDTO } from '@jiansheng/shared';

const mocks = vi.hoisted(() => ({
  save: vi.fn(), clearRequest: vi.fn(), password: vi.fn(), refresh: vi.fn(), me: vi.fn(),
  native: false, loggedOut: false, token: null as string | null,
  refreshed: null as null | ((user: UserDTO) => void),
  disk: new Map<string, string>(), read: vi.fn(), write: vi.fn(), mounts: 0,
}));
vi.mock('../src/lib/platform', () => ({
  isNative: () => mocks.native, explicitlyLoggedOut: () => mocks.loggedOut,
  markLoggedOut: (value: boolean) => { mocks.loggedOut = value; },
  saveRefreshToken: mocks.save, clearRefreshRequest: mocks.clearRequest, clearRefreshToken: vi.fn(),
  rememberUser: vi.fn(), rememberedUser: () => null, forgetUser: vi.fn(), hasStoredSession: async () => false,
}));
vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({ get: mocks.read, set: mocks.write }) }));
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => ({ remove: vi.fn() }) } }));
vi.mock('../src/api/client', () => ({
  apiErrorMessage: (error: Error) => error.message, isUnauthorized: () => false,
  setAccessToken: (token: string | null) => { mocks.token = token; }, getAccessToken: () => mocks.token, refreshSession: mocks.refresh,
  registerSessionExpiredHandler: vi.fn(), onTokenRefreshed: (fn: (user: UserDTO) => void) => { mocks.refreshed = fn; },
}));
vi.mock('../src/api', () => ({ apiChangePassword: mocks.password, apiMe: mocks.me, apiLogout: vi.fn(async () => {}) }));
vi.mock('../src/lib/rest-notifications', () => ({
  syncRestNotification: vi.fn(), clearRestNotifications: vi.fn(async () => {}), checkReminderStatus: vi.fn(),
  onRestNotificationTap: async () => ({ remove: vi.fn() }),
  onNativeRestTimerChanged: async () => ({ remove: vi.fn() }),
  useReminderStatus: { getState: () => ({ timer: null }) },
  restoreNativeRestTimer: async (ownerId: number, timer: { token: string; endTs: number | null; paused: boolean } | null) => ({
    ownerId, revision: 1, token: '', startedAt: 0, totalSeconds: 90, pausedRemaining: null,
    ...timer, running: !!timer, paused: timer?.paused ?? false, endTs: timer?.endTs ?? null, finished: false,
  }),
}));
// 对账网络不在本测试范围；保留真实 pending、磁盘、离线 store 和恢复边界。
vi.mock('../src/lib/set-recovery', () => ({ reconcilePendingSets: vi.fn(async () => {}) }));
vi.mock('../src/pages/TodayPage', () => ({ default: function TrainingProbe() {
  const pending = useOfflineStatus(s => s.pending);
  mocks.mounts++;
  return <button>可训练：{pending}</button>;
} }));
vi.mock('../src/pages/LoginPage', () => ({ default: () => <p>请登录</p> }));
vi.mock('../src/pages/HistoryPage', () => ({ default: () => null }));
vi.mock('../src/pages/ProfilePage', () => ({ default: () => null }));
vi.mock('../src/pages/ExercisesPage', () => ({ default: () => null }));
vi.mock('../src/pages/TrainingDayTypesPage', () => ({ default: () => null }));
vi.mock('../src/components/BottomNav', () => ({ default: () => null }));
vi.mock('../src/components/RestTimer', () => ({ default: () => null }));

import App from '../src/App';
import { useAuthStore } from '../src/stores/auth';
import { useTimerStore } from '../src/stores/timer';
import { advanceSession, sessionGeneration } from '../src/lib/session-boundary';
import { loadOfflineTraining, offlineRecoverySnapshot, queueExercise, queueRecord, useOfflineStatus } from '../src/lib/offline-training';
import { loadTrainingState, pendingSets, persistedTimer, persistTimer, readTrainingStorage, writeTrainingStorage } from '../src/lib/training-persistence';

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
let id = 800;
let user: UserDTO;
const passwordInput = { oldPassword: 'old-password', newPassword: 'new-password' };
beforeEach(() => {
  vi.clearAllMocks(); advanceSession(); localStorage.clear(); mocks.disk.clear();
  mocks.native = false; mocks.loggedOut = false; mocks.mounts = 0; mocks.token = 'old-token';
  // 离线只隔离同步网络；登录/改密使用独立的可控 API fixture。
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  mocks.read.mockImplementation(async ({ key }: { key: string }) => ({ value: mocks.disk.get(key) ?? null }));
  mocks.write.mockImplementation(async ({ key, value }: { key: string; value: string }) => { mocks.disk.set(key, value); });
  mocks.save.mockResolvedValue(undefined); mocks.clearRequest.mockResolvedValue(undefined);
  mocks.refresh.mockResolvedValue(undefined);
  user = { id: ++id, username: 'recovery', email: null, defaultRestSeconds: 90, createdAt: new Date().toISOString() };
  mocks.password.mockResolvedValue({ user, accessToken: 'new-token', refreshToken: 'new-refresh' });
  useAuthStore.setState({ status: 'authed', user, error: '', recoveryRevision: 0 });
  useTimerStore.setState({ ownerId: null }); useTimerStore.getState().skip();
});
afterEach(() => { cleanup(); advanceSession(); vi.restoreAllMocks(); });

async function seedAndMount() {
  const pending = pendingSet({ workoutId: 10, entryId: 20, exerciseName: '卧推', weight: 60, reps: 8, restSeconds: 90, supplement: false });
  const raw = await readTrainingStorage(`js_training_state_v2:${user.id}`);
  await writeTrainingStorage(`js_training_state_v2:${user.id}`, JSON.stringify({ ...(raw ? JSON.parse(raw) : { drafts: {}, timer: null }), pending: { [pending.id]: pending } }));
  await loadTrainingState(user.id); await loadOfflineTraining(user.id);
  const exercise = { id: 7, name: '深蹲', category: '腿', equipment: '杠铃' as const, isSystem: true, restSeconds: null, createdAt: '', updatedAt: '' };
  await queueExercise(user.id, exercise, null);
  const entry = offlineRecoverySnapshot(user.id).workouts[0]!.exercises[0]!;
  await queueRecord(user.id, entry.id, { weight: 80, reps: 8 });
  const timer = { startedAt: Date.now(), endTs: Date.now() + 90000, pausedRemaining: null, paused: false, totalSeconds: 90, token: 'rest-before-password' };
  await persistTimer(user.id, timer);
  render(<MemoryRouter initialEntries={['/today']}><App /></MemoryRouter>);
  await screen.findByRole('button', { name: '可训练：3' });
  return { pending, timer, snapshot: offlineRecoverySnapshot(user.id) };
}
function diskSnapshot() { return mocks.native ? mocks.disk.get(`js_training_offline_v1:${user.id}`) : localStorage.getItem(`js_training_offline_v1:${user.id}`); }

describe('同账号改密后的真实 App / 训练恢复边界', () => {
  it.each([false, true])('Web/native=%s：保留 pending 与计时，不重启即可重新恢复和继续记录', async native => {
    mocks.native = native;
    const { pending, timer, snapshot } = await seedAndMount();
    const disk = diskSnapshot(), generation = sessionGeneration();
    const saved = deferred(); mocks.save.mockReturnValueOnce(saved.promise);
    let changing!: Promise<void>;
    await act(async () => { changing = useAuthStore.getState().changePassword(passwordInput); });
    expect(useAuthStore.getState().status).toBe('updating');
    expect(screen.queryByRole('button', { name: /可训练/ })).toBeNull();
    expect(mocks.me).not.toHaveBeenCalled();
    expect(mocks.token).toBeNull();
    await act(async () => { mocks.refreshed!({ ...user }); });
    expect(useAuthStore.getState().status).toBe('updating');
    expect(screen.queryByRole('button', { name: /可训练/ })).toBeNull();
    expect(sessionGeneration()).toBe(generation + 1);
    expect(offlineRecoverySnapshot(user.id).operations).toEqual([]);
    expect(diskSnapshot()).toBe(disk);
    expect(useTimerStore.getState().running).toBe(false);

    // 原生磁盘恢复挂起时，同样不能提前显示训练按钮。
    const read = deferred<{ value: string | null }>();
    if (native) mocks.read.mockImplementationOnce(() => read.promise);
    await act(async () => { saved.resolve(); await changing; });
    expect(useAuthStore.getState().recoveryRevision).toBe(1);
    if (native) {
      expect(screen.getByRole('status').textContent).toContain('恢复本机训练记录');
      expect(screen.queryByRole('button', { name: /可训练/ })).toBeNull();
      await act(async () => { read.resolve({ value: disk! }); });
    }
    await screen.findByRole('button', { name: '可训练：3' });
    expect(offlineRecoverySnapshot(user.id)).toEqual(snapshot);
    expect(pendingSets(user.id)).toEqual([pending]);
    expect(useTimerStore.getState()).toMatchObject({ ...timer, ownerId: user.id, running: true });
    expect(mocks.token).toBe('new-token');
    expect(diskSnapshot()).toBe(disk);
    await act(async () => { await queueRecord(user.id, snapshot.workouts[0]!.exercises[0]!.id, { weight: 82, reps: 9 }); });
    expect(offlineRecoverySnapshot(user.id).operations).toHaveLength(4);
    expect(screen.getByRole('button', { name: '可训练：4' })).toBeTruthy();
  });

  it.each(['save', 'clearRequest'] as const)('新凭据 %s 失败：停在 guest、安全边界保留，重新登录可恢复磁盘 pending', async step => {
    const { snapshot, pending } = await seedAndMount();
    const disk = diskSnapshot(), generation = sessionGeneration();
    mocks[step].mockRejectedValueOnce(new Error('安全存储失败'));
    await act(async () => { await expect(useAuthStore.getState().changePassword(passwordInput)).rejects.toThrow('安全存储失败'); });
    expect(useAuthStore.getState()).toMatchObject({ status: 'guest', user: null, recoveryRevision: 0 });
    expect(sessionGeneration()).toBeGreaterThan(generation);
    expect(mocks.loggedOut).toBe(true); expect(mocks.token).toBeNull();
    expect(screen.queryByRole('button', { name: /可训练/ })).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('新凭据保存失败');
    expect(diskSnapshot()).toBe(disk);
    expect(offlineRecoverySnapshot(user.id).operations).toEqual([]);
    await act(async () => { await useAuthStore.getState().applyTokens({ user, accessToken: 'login-token' }); });
    await screen.findByRole('button', { name: '可训练：3' });
    expect(offlineRecoverySnapshot(user.id)).toEqual(snapshot);
    expect(pendingSets(user.id)).toEqual([pending]);
  });

  it('新凭据成功但磁盘恢复失败：训练仍被阻断，重试后恢复原 pending', async () => {
    mocks.native = true;
    const { snapshot } = await seedAndMount();
    mocks.read.mockRejectedValueOnce(new Error('本机读取失败'));
    await act(async () => { await useAuthStore.getState().changePassword(passwordInput); });
    expect(useAuthStore.getState().status).toBe('authed');
    expect(screen.getByRole('status').textContent).toContain('本机读取失败');
    expect(screen.queryByRole('button', { name: /可训练/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重试恢复' }));
    await screen.findByRole('button', { name: '可训练：3' });
    expect(offlineRecoverySnapshot(user.id)).toEqual(snapshot);
  });

  it.each([false, true])('Web/native=%s：refresh 切身份先解绑计时，旧订阅不抹磁盘，保留刚刷新的 token', async native => {
    mocks.native = native;
    const { timer } = await seedAndMount();
    const disk = diskSnapshot(), generation = sessionGeneration();
    expect(useTimerStore.getState()).toMatchObject({ ownerId: user.id, running: true });
    mocks.token = 'refreshed-other-account';
    await act(async () => { mocks.refreshed!({ ...user, id: user.id + 10000 }); });
    expect(useAuthStore.getState().user?.id).toBe(user.id + 10000);
    expect(sessionGeneration()).toBe(generation + 1);
    expect(mocks.token).toBe('refreshed-other-account');
    expect(diskSnapshot()).toBe(disk);
    await loadTrainingState(user.id);
    expect(persistedTimer(user.id)).toEqual(timer);
  });

  it('普通 refresh 不改变 generation/revision，也不重挂恢复页面', async () => {
    const { snapshot } = await seedAndMount();
    const generation = sessionGeneration(), mounts = mocks.mounts;
    await act(async () => { mocks.refreshed!({ ...user }); });
    expect(useAuthStore.getState().recoveryRevision).toBe(0);
    expect(sessionGeneration()).toBe(generation);
    expect(mocks.mounts).toBe(mounts);
    expect(offlineRecoverySnapshot(user.id)).toEqual(snapshot);
  });

  it('同账号直接 applyTokens 成功也重挂恢复边界，不能仅靠 updating 分支', async () => {
    await seedAndMount();
    const mounts = mocks.mounts;
    await act(async () => {
      advanceSession();
      await useAuthStore.getState().applyTokens({ user, accessToken: 'replacement' });
    });
    await screen.findByRole('button', { name: '可训练：3' });
    expect(mocks.mounts).toBeGreaterThan(mounts);
    expect(useAuthStore.getState().recoveryRevision).toBe(1);
  });

  it('新凭据落盘挂起时退出，晚完成不能解除 guest 或递增恢复版本', async () => {
    await seedAndMount();
    const saved = deferred(); mocks.save.mockReturnValueOnce(saved.promise);
    let changing!: Promise<void>;
    await act(async () => { changing = useAuthStore.getState().changePassword(passwordInput); });
    expect(useAuthStore.getState().status).toBe('updating');
    await act(async () => {
      useAuthStore.getState().forceGuest();
      saved.resolve();
      await expect(changing).rejects.toThrow('登录操作已取消');
    });
    expect(useAuthStore.getState()).toMatchObject({ status: 'guest', user: null, recoveryRevision: 0 });
    expect(mocks.token).toBeNull();
    expect(screen.queryByRole('button', { name: /可训练/ })).toBeNull();
  });

  it('改密旧响应在切账号后到达，不能覆盖新身份', async () => {
    await seedAndMount();
    const response = deferred<{ user: UserDTO; accessToken: string }>();
    mocks.password.mockReturnValueOnce(response.promise);
    let changing!: Promise<void>;
    await act(async () => { changing = useAuthStore.getState().changePassword(passwordInput); });
    await act(async () => {
      advanceSession();
      useAuthStore.setState({ status: 'guest', user: null });
      response.resolve({ user, accessToken: 'stale' });
      await expect(changing).rejects.toThrow('改密操作已取消');
    });
    expect(useAuthStore.getState().status).toBe('guest');
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
