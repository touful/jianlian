// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ open: vi.fn(), requestNotifications: vi.fn(), attach: vi.fn(), status: vi.fn(), update: vi.fn(), completeForeground: vi.fn(), addListener: vi.fn() }));
vi.mock('../src/lib/platform', () => ({ isNative: () => true }));
vi.mock('@capacitor/core', () => ({ registerPlugin: () => mocks }));
const status = { enabled: true, exact: true, audible: true, headsUp: true, deliveredToken: '', timer: null,
  notificationsAllowed: true, channelEnabled: true, soundEnabled: true, alarmVolume: 5,
  serviceRunning: false, lastReceivedAt: 0, lastDelayMs: 0, lastError: '' };
const timer = () => ({ ownerId: 1, startedAt: Date.now(), totalSeconds: 60, running: true, paused: false,
  pausedRemaining: null, endTs: Date.now() + 60000, finished: false, token: 'one' });
function snapshot(t = timer(), revision = 11) { return { ...t, revision }; }
beforeEach(async () => {
  vi.resetModules(); vi.clearAllMocks(); mocks.open.mockResolvedValue(undefined); mocks.status.mockResolvedValue(status);
  mocks.requestNotifications.mockResolvedValue({ status: 'settings-opened' });
  const { useTimerStore } = await import('../src/stores/timer');
  useTimerStore.setState({ ownerId: 1, nativeRevision: 10 });
  mocks.update.mockImplementation(async (options) => ({ ...status, accepted: true, scheduled: options.endTs > Date.now(),
    timer: options.id === 9101 ? snapshot({ ...timer(), ...options, endTs: options.paused || !options.token ? null : options.endTs,
      running: !!options.token, pausedRemaining: options.paused ? options.pausedRemaining : null }, (options.expectedRevision ?? 10) + 1) : null,
  }));
  mocks.completeForeground.mockResolvedValue({ ...status, played: true });
  mocks.addListener.mockResolvedValue({ remove: vi.fn() });
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
describe('Android 原生休息交接与通知栏状态仲裁', () => {
  it('后台响应悬挂时前台立即请求完成，与已送达标记去重', async () => {
    const r = await import('../src/lib/rest-notifications'); vi.useFakeTimers();
    const t = timer(); mocks.update.mockImplementationOnce(() => new Promise(() => {}));
    const held = r.syncRestNotification(t); await vi.advanceTimersByTimeAsync(0); vi.setSystemTime(t.endTs);
    const completing = r.completeForegroundRest(t.token, t.endTs); await vi.advanceTimersByTimeAsync(0);
    expect(mocks.completeForeground).toHaveBeenCalledTimes(1); await completing;
    mocks.completeForeground.mockResolvedValueOnce({ ...status, played: false, deliveredToken: t.token });
    await r.completeForegroundRest(t.token, t.endTs); expect(r.useReminderStatus.getState().error).toBe('');
    mocks.completeForeground.mockResolvedValueOnce({ ...status, played: false, deliveredToken: '' });
    await r.completeForegroundRest(t.token, t.endTs); expect(r.useReminderStatus.getState().error).toContain('播放失败');
    await vi.advanceTimersByTimeAsync(8000); await held;
  });
  it('前台兜底绑定所属账号，后台权限不足也调用；迟到或隐藏不补播', async () => {
    const r = await import('../src/lib/rest-notifications');
    mocks.update.mockResolvedValueOnce({ ...status, enabled: false, exact: false, accepted: true, scheduled: false });
    const t = timer(); await r.syncRestNotification(t); vi.spyOn(Date, 'now').mockReturnValue(t.endTs);
    await r.completeForegroundRest(t.token, t.endTs);
    expect(mocks.completeForeground).toHaveBeenCalledWith({ ownerId: 1, token: t.token, endTs: t.endTs });
    await r.completeForegroundRest('old', t.endTs - 6000);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden'); await r.completeForegroundRest('hidden', t.endTs);
    expect(mocks.completeForeground).toHaveBeenCalledTimes(1);
  });
  it('仅缺少的通知授权、提醒类别和精确提醒打开对应入口', async () => {
    const r = await import('../src/lib/rest-notifications');
    mocks.status.mockResolvedValueOnce({ ...status, enabled: false, notificationsAllowed: false }); await r.enableReminders();
    expect(mocks.requestNotifications).toHaveBeenCalledTimes(1); expect(mocks.open).not.toHaveBeenCalled();
    mocks.status.mockResolvedValueOnce({ ...status, enabled: false, channelEnabled: false }); await r.enableReminders();
    expect(mocks.open).toHaveBeenLastCalledWith({ target: 'channel' });
    mocks.status.mockResolvedValueOnce({ ...status, exact: false }); await r.enableReminders();
    expect(mocks.open).toHaveBeenLastCalledWith({ target: 'exact' });
    expect(mocks.open).toHaveBeenCalledTimes(2);
  });
  it('已授权但音量为零、静音或横幅较低时不重复申请或跳转设置', async () => {
    const r = await import('../src/lib/rest-notifications');
    for (const changed of [{ audible: false, alarmVolume: 0 }, { audible: false, soundEnabled: false }, { headsUp: false }]) {
      mocks.status.mockResolvedValueOnce({ ...status, ...changed });
      expect(await r.enableReminders()).toContain('权限已开启');
      expect(r.useReminderStatus.getState()).toMatchObject({ loaded: true, notificationsAllowed: true, exact: true });
    }
    expect(mocks.open).not.toHaveBeenCalled(); expect(mocks.requestNotifications).not.toHaveBeenCalled();
  });
  it('首次通知弹窗被拒绝时不接着打开设置或要求精确提醒', async () => {
    const r = await import('../src/lib/rest-notifications');
    mocks.status.mockResolvedValueOnce({ ...status, enabled: false, notificationsAllowed: false, exact: false });
    mocks.requestNotifications.mockResolvedValueOnce({ status: 'denied' });
    expect(await r.enableReminders()).toContain('通知未授权');
    expect(mocks.open).not.toHaveBeenCalled();
  });
  it('用户在通知弹窗停留超过八秒仍可正常授权，只继续处理缺少的精确提醒', async () => {
    const r = await import('../src/lib/rest-notifications'); vi.useFakeTimers();
    mocks.status.mockResolvedValueOnce({ ...status, enabled: false, notificationsAllowed: false });
    let choose!: (value: unknown) => void;
    mocks.requestNotifications.mockImplementationOnce(() => new Promise(resolve => { choose = resolve; }));
    const opening = r.enableReminders(); await vi.advanceTimersByTimeAsync(12000);
    mocks.status.mockResolvedValueOnce({ ...status, exact: false }); choose({ status: 'granted' });
    await expect(opening).resolves.toContain('闹钟和提醒');
    expect(mocks.open).toHaveBeenCalledExactlyOnceWith({ target: 'exact' });
  });
  it('测试提醒不申请权限，音量为零或静音也直接安排并指出声音问题', async () => {
    const r = await import('../src/lib/rest-notifications');
    for (const changed of [{ audible: false, alarmVolume: 0 }, { audible: false, soundEnabled: false }]) {
      mocks.status.mockResolvedValueOnce({ ...status, ...changed });
      mocks.update.mockResolvedValueOnce({ ...status, ...changed, accepted: true, scheduled: true });
      expect(await r.testReminder()).toMatch(/5 秒后提醒.*(闹钟音量为零|声音已关闭)/);
    }
    expect(mocks.update).toHaveBeenCalledTimes(2); expect(mocks.open).not.toHaveBeenCalled();
    expect(mocks.requestNotifications).not.toHaveBeenCalled();
    mocks.status.mockResolvedValueOnce({ ...status, exact: false });
    await expect(r.testReminder()).rejects.toThrow('精确提醒未开启');
    expect(mocks.update).toHaveBeenCalledTimes(2);
  });
  it('开始只交接一次，调整沿用已提交版本，暂停保存剩余时间', async () => {
    const r = await import('../src/lib/rest-notifications'); const t = timer();
    await r.syncRestNotification(t); await r.syncRestNotification(t);
    expect(mocks.update).toHaveBeenCalledTimes(1); expect(mocks.status).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({ id: 9101, ownerId: 1, token: t.token, endTs: t.endTs, expectedRevision: 10 }));
    const adjusted = t.endTs + 15000; await r.syncRestNotification({ ...t, endTs: adjusted });
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({ expectedRevision: 11 }));
    expect(r.useReminderStatus.getState().scheduledEndTs).toBe(adjusted);
    await r.syncRestNotification({ ...t, paused: true, pausedRemaining: 37000 });
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({ endTs: 0, paused: true, pausedRemaining: 37000, expectedRevision: 12 }));
    expect(r.useReminderStatus.getState().scheduledToken).toBe('');
  });
  it('调短到立即结束仍交接新截止时间，不能保留旧闹钟', async () => {
    const r = await import('../src/lib/rest-notifications'); const t = timer(); await r.syncRestNotification(t);
    const deadline = Date.now(); await r.syncRestNotification({ ...t, endTs: deadline });
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({ endTs: deadline }));
  });
  it('后台未安排成功可再次重试', async () => {
    const r = await import('../src/lib/rest-notifications'); const t = timer();
    mocks.update.mockResolvedValueOnce({ ...status, exact: false, accepted: true, scheduled: false });
    await r.syncRestNotification(t); expect(r.useReminderStatus.getState().scheduledToken).toBe('');
    await r.syncRestNotification(t); expect(mocks.update).toHaveBeenCalledTimes(2);
  });
  it('开始响应晚于新调整时只推进版本，不回写旧截止时间', async () => {
    const r = await import('../src/lib/rest-notifications'); const { useTimerStore } = await import('../src/stores/timer');
    const t = timer(); useTimerStore.setState(t); let release!: (v: unknown) => void;
    mocks.update.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const first = r.syncRestNotification(t); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    useTimerStore.setState({ endTs: t.endTs + 15000 }); const second = r.syncRestNotification(useTimerStore.getState());
    release({ ...status, accepted: true, scheduled: true, timer: snapshot(t, 11) }); await first; await second;
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({ expectedRevision: 11, endTs: t.endTs + 15000 }));
    expect(useTimerStore.getState().endTs).toBe(t.endTs + 15000);
  });
  it('通知栏暂停更高版本覆盖页面，过期或其他账号事件不生效，不产生反向交接', async () => {
    const r = await import('../src/lib/rest-notifications'); const { useTimerStore } = await import('../src/stores/timer');
    const t = timer(); useTimerStore.setState(t);
    const paused = snapshot({ ...t, paused: true, endTs: null, pausedRemaining: 25000 }, 12);
    r.applyNativeRestTimer(paused); expect(useTimerStore.getState()).toMatchObject({ paused: true, pausedRemaining: 25000, nativeRevision: 12 });
    await r.syncRestNotification(useTimerStore.getState()); expect(mocks.update).not.toHaveBeenCalled();
    r.applyNativeRestTimer(snapshot(t, 11)); r.applyNativeRestTimer({ ...snapshot(t, 99), ownerId: 2 });
    expect(useTimerStore.getState().paused).toBe(true);
  });
  it('原生拒绝旧网页状态时承接通知栏跳过，不重新安排闹钟', async () => {
    const r = await import('../src/lib/rest-notifications'); const { useTimerStore } = await import('../src/stores/timer');
    const t = timer(); useTimerStore.setState(t);
    mocks.update.mockResolvedValueOnce({ ...status, accepted: false, scheduled: false,
      timer: snapshot({ ...t, token: '', running: false, endTs: null }, 15) });
    await r.syncRestNotification(t); expect(useTimerStore.getState()).toMatchObject({ running: false, token: '', nativeRevision: 15 });
    await r.syncRestNotification(useTimerStore.getState()); expect(mocks.update).toHaveBeenCalledTimes(1);
  });
  it('完成提示自动收起不取消通知，同版本恢复不反复弹完成提示', async () => {
    const r = await import('../src/lib/rest-notifications'); const { useTimerStore } = await import('../src/stores/timer');
    const t = timer(); useTimerStore.setState(t); r.applyNativeRestTimer(snapshot({ ...t, running: false, finished: true, endTs: null }, 12));
    useTimerStore.getState().clearFinished(); await r.syncRestNotification(useTimerStore.getState());
    r.applyNativeRestTimer(snapshot({ ...t, running: false, finished: true, endTs: null }, 12));
    expect(useTimerStore.getState().finished).toBe(false); expect(mocks.update).not.toHaveBeenCalled();
  });
  it('清理绑定卸载账号，即使全局 owner 已改变也不会清理新账号', async () => {
    const r = await import('../src/lib/rest-notifications'); const { useTimerStore } = await import('../src/stores/timer');
    useTimerStore.setState({ ownerId: 2, nativeRevision: 20 }); await r.clearRestNotifications(1);
    expect(mocks.update.mock.calls.map(c => c[0].ownerId)).toEqual([1, 1]);
    expect(mocks.update.mock.calls[0][0]).toMatchObject({ id: 9101, clearOwner: true, token: '' });
    expect(useTimerStore.getState().nativeRevision).toBe(20);
  });
  it('冷启动以原生通知操作后的状态恢复，旧持久镜像仅交给一次接管入口', async () => {
    const r = await import('../src/lib/rest-notifications'); const t = timer();
    const native = snapshot({ ...t, paused: true, endTs: null, pausedRemaining: 20000 }, 14);
    mocks.attach.mockResolvedValueOnce({ ...status, timer: native }); const check = vi.fn();
    const restored = await r.restoreNativeRestTimer(1, t, check);
    expect(restored).toEqual(native); expect(mocks.update).not.toHaveBeenCalled(); expect(check).toHaveBeenCalledTimes(2);
  });
  it('切换账号后到达的 status 响应不污染新账号', async () => {
    const r = await import('../src/lib/rest-notifications'); const { useTimerStore } = await import('../src/stores/timer');
    let release!: (v: unknown) => void; mocks.status.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const held = r.checkReminderStatus(); useTimerStore.setState({ ownerId: 2 });
    release({ ...status, lastError: '旧账号错误', timer: snapshot(timer(), 20) }); await held;
    expect(r.useReminderStatus.getState().error).toBe(''); expect(useTimerStore.getState().ownerId).toBe(2);
  });
  it('五秒测试绑定当前账号，原生未安排成功明确失败', async () => {
    const r = await import('../src/lib/rest-notifications'); const now = Date.now(); vi.spyOn(Date, 'now').mockReturnValue(now);
    await r.testReminder(); expect(mocks.update.mock.calls[0][0]).toMatchObject({ id: 9102, ownerId: 1, endTs: now + 5000 });
    mocks.update.mockResolvedValueOnce({ ...status, accepted: true, scheduled: false }); await expect(r.testReminder()).rejects.toThrow('未接受');
  });
  it('原生桥超时不提前释放版本屏障，去重调用也限时返回，迟到成功后可继续交接', async () => {
    const r = await import('../src/lib/rest-notifications'); const { useTimerStore } = await import('../src/stores/timer'); vi.useFakeTimers();
    let release!: (value: unknown) => void;
    mocks.update.mockImplementationOnce(() => new Promise(done => { release = done; })); const t = timer(); useTimerStore.setState(t);
    const held = r.syncRestNotification(t), duplicate = r.syncRestNotification(t);
    await vi.advanceTimersByTimeAsync(8000); await held; await duplicate;
    expect(r.useReminderStatus.getState().error).toContain('交接失败');
    useTimerStore.getState().pause(); const next = r.syncRestNotification(useTimerStore.getState());
    await vi.advanceTimersByTimeAsync(0); expect(mocks.update).toHaveBeenCalledTimes(1);
    release({ ...status, accepted: true, scheduled: true, timer: snapshot(t, 11) }); await next;
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({ expectedRevision: 11, paused: true }));
    expect(useTimerStore.getState().paused).toBe(true);
  });
  it('本方交接status回显早于响应时只推进版本，不覆盖排队的暂停', async () => {
    const r = await import('../src/lib/rest-notifications'); const { useTimerStore } = await import('../src/stores/timer');
    const t = timer(); useTimerStore.setState(t); let release!: (value: unknown) => void;
    mocks.update.mockImplementationOnce(() => new Promise(done => { release = done; }));
    const first = r.syncRestNotification(t); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    useTimerStore.getState().pause(); const second = r.syncRestNotification(useTimerStore.getState());
    mocks.status.mockResolvedValueOnce({ ...status, timer: snapshot(t, 11) }); await r.checkReminderStatus();
    expect(useTimerStore.getState()).toMatchObject({ paused: true, nativeRevision: 11 });
    release({ ...status, accepted: true, scheduled: true, timer: snapshot(t, 11) }); await first; await second;
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({ expectedRevision: 11, paused: true }));
    expect(useTimerStore.getState().paused).toBe(true);
  });
  it('本方暂停status规范化endTs=null，不吞掉其后排队的继续', async () => {
    const r = await import('../src/lib/rest-notifications'); const { useTimerStore } = await import('../src/stores/timer');
    const t = timer(); useTimerStore.setState(t); await r.syncRestNotification(t);
    let release!: (value: unknown) => void; mocks.update.mockImplementationOnce(() => new Promise(done => { release = done; }));
    useTimerStore.getState().pause(); const paused = { ...useTimerStore.getState() }; const pausing = r.syncRestNotification(paused);
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    useTimerStore.getState().resume(); const resuming = r.syncRestNotification(useTimerStore.getState());
    const nativePaused = snapshot({ ...paused, endTs: null }, 12);
    mocks.status.mockResolvedValueOnce({ ...status, timer: nativePaused }); await r.checkReminderStatus();
    expect(useTimerStore.getState().paused).toBe(false);
    release({ ...status, accepted: true, scheduled: false, timer: nativePaused }); await pausing; await resuming;
    expect(mocks.update).toHaveBeenCalledTimes(3);
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({ paused: false, expectedRevision: 12 }));
  });
  it('恢复旧页面到点时先承接原生暂停，不把暂停误报为完成或播放失败', async () => {
    const r = await import('../src/lib/rest-notifications'); const { useTimerStore } = await import('../src/stores/timer');
    const t = timer(); useTimerStore.setState(t); vi.spyOn(Date, 'now').mockReturnValue(t.endTs);
    mocks.completeForeground.mockResolvedValueOnce({ ...status, played: false,
      timer: snapshot({ ...t, paused: true, endTs: null, pausedRemaining: 19000 }, 12) });
    await r.completeForegroundRest(t.token, t.endTs);
    expect(useTimerStore.getState()).toMatchObject({ running: true, paused: true, finished: false, pausedRemaining: 19000 });
    expect(r.useReminderStatus.getState().error).toBe('');
  });
  it('改密失败进入guest后，即使JS owner为空仍从已恢复快照取消原生账号', async () => {
    const r = await import('../src/lib/rest-notifications'); const { useTimerStore } = await import('../src/stores/timer');
    r.useReminderStatus.setState({ timer: snapshot(timer(), 12) }); useTimerStore.setState({ ownerId: null });
    await r.clearRestNotifications(undefined);
    expect(mocks.update.mock.calls.map(c => c[0].ownerId)).toEqual([1, 1]);
    expect(mocks.update.mock.calls[0][0]).toMatchObject({ token: '', clearOwner: true });
  });
});
