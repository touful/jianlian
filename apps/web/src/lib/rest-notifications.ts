import { create } from 'zustand';
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { isNative } from './platform';
import { useTimerStore, type TimerState } from '../stores/timer';
import type { PersistedTimer } from './training-persistence';
import { openReminderSettings, reminderCall, requestReminderNotifications } from './reminder-settings';
import { DEFAULT_REST_SECONDS } from '@jiansheng/shared';

export interface NativeRestTimer extends Pick<TimerState, 'ownerId' | 'token' | 'startedAt' | 'totalSeconds' | 'running' | 'paused' | 'endTs' | 'pausedRemaining' | 'finished'> {
  revision: number;
}
interface AlarmStatus {
  enabled: boolean; exact: boolean; audible: boolean; headsUp: boolean; deliveredToken: string;
  notificationsAllowed: boolean; channelEnabled: boolean; soundEnabled: boolean; alarmVolume: number;
  timer: NativeRestTimer | null; serviceRunning: boolean; lastReceivedAt: number; lastDelayMs: number; lastError: string;
}
interface AlarmResult extends AlarmStatus { accepted: boolean; scheduled: boolean }
type TimerInput = Pick<TimerState, 'ownerId' | 'token' | 'startedAt' | 'totalSeconds' | 'running' | 'paused' | 'endTs' | 'pausedRemaining' | 'finished'>;
interface AlarmUpdate {
  id: number; ownerId: number; token: string; endTs: number; expectedRevision?: number; clearOwner?: boolean;
  paused?: boolean; pausedRemaining?: number; startedAt?: number; totalSeconds?: number;
}
const Alarm = registerPlugin<{
  status(options: { ownerId: number }): Promise<AlarmStatus>;
  attach(options: { ownerId: number; legacy: PersistedTimer | null }): Promise<AlarmStatus>;
  update(options: AlarmUpdate): Promise<AlarmResult>;
  completeForeground(options: { ownerId: number; token: string; endTs: number }): Promise<AlarmStatus & { played: boolean }>;
  addListener(event: 'restNotificationTapped', callback: () => void): Promise<PluginListenerHandle>;
  addListener(event: 'restTimerChanged', callback: (timer: NativeRestTimer) => void): Promise<PluginListenerHandle>;
}>('RestAlarm');
export const useReminderStatus = create<AlarmStatus & { loaded: boolean; error: string; scheduledToken: string; scheduledEndTs: number }>(() => ({
  enabled: false, exact: false, audible: false, headsUp: false, deliveredToken: '', timer: null,
  notificationsAllowed: false, channelEnabled: false, soundEnabled: false, alarmVolume: 0, loaded: false,
  serviceRunning: false, lastReceivedAt: 0, lastDelayMs: 0, lastError: '', error: '', scheduledToken: '', scheduledEndTs: 0,
}));
let revision = 0;
let jobs: Promise<void> = Promise.resolve();
let signature = '';
let submitted: { signature: string; expected: number; ownerId: number } | undefined;
function timerSignature(timer: TimerInput): string {
  const running = timer.running && !!timer.token && !timer.finished;
  const paused = running && timer.paused;
  return `${timer.ownerId}:${timer.token}:${running}:${paused}:${running && !paused ? timer.endTs : null}:${paused ? timer.pausedRemaining : null}:${timer.startedAt}:${timer.totalSeconds}`;
}
function statusError(status: AlarmStatus): string {
  if (!status.notificationsAllowed) return '系统通知未开启，请允许简练通知';
  if (!status.channelEnabled) return '组间休息提醒已关闭，请开启该通知类别';
  if (!status.exact) return '精确提醒未开启，请允许闹钟和提醒';
  if (!status.soundEnabled) return '提醒声音已关闭，可在声音与横幅设置中调整';
  if (status.alarmVolume === 0) return '闹钟音量为零，请调整系统闹钟音量';
  if (!status.headsUp) return '横幅优先级较低，可在声音与横幅设置中调整';
  return status.lastError;
}
function acceptStatus(status: AlarmStatus): void {
  useReminderStatus.setState({ ...status, loaded: true, error: statusError(status) });
}
/** 通知操作和原生完成只能用更高版本覆盖当前账号，不能重新交接回原生。 */
export function applyNativeRestTimer(timer: NativeRestTimer | null): void {
  if (!timer) return;
  const current = useTimerStore.getState();
  if (timer.ownerId !== current.ownerId || timer.revision <= current.nativeRevision) return;
  // status/广播可能先于本方交接响应到达；同一提交的回显只推进基线，不撤销排队的新输入。
  if (submitted?.ownerId === timer.ownerId && timer.revision === submitted.expected + 1 && timerSignature(timer) === submitted.signature) {
    useTimerStore.setState({ nativeRevision: timer.revision }); return;
  }
  ++revision; // 真正的通知栏操作/原生完成撤销尚未执行的旧 JS 修改意图。
  signature = timerSignature(timer);
  const { revision: nativeRevision, ...state } = timer;
  useTimerStore.setState({ ...state, nativeRevision });
}
export async function restoreNativeRestTimer(ownerId: number, legacy: PersistedTimer | null, checkCurrent: () => void): Promise<NativeRestTimer> {
  await reminderCall(jobs); checkCurrent();
  const result = await reminderCall(Alarm.attach({ ownerId, legacy }));
  checkCurrent();
  if (!result.timer || result.timer.ownerId !== ownerId) throw new Error('原生休息状态恢复失败');
  acceptStatus(result); signature = timerSignature(result.timer);
  return result.timer;
}
export async function checkReminderStatus(): Promise<void> {
  if (!isNative()) return;
  const ownerId = useTimerStore.getState().ownerId ?? 0;
  const status = await reminderCall(Alarm.status({ ownerId }));
  if (ownerId !== (useTimerStore.getState().ownerId ?? 0)) return;
  acceptStatus(status); applyNativeRestTimer(status.timer);
}
export async function enableReminders(): Promise<string> {
  await checkReminderStatus();
  let status = useReminderStatus.getState();
  if (!status.notificationsAllowed) {
    const result = await requestReminderNotifications();
    if (result.status === 'denied') return '通知未授权，可再次点击开启；其他功能可继续使用';
    if (result.status === 'settings-opened') return '请在系统设置中允许简练通知，然后返回 App';
    await checkReminderStatus();
    status = useReminderStatus.getState();
    if (!status.notificationsAllowed) return statusError(status);
  }
  if (!status.channelEnabled) {
    await reminderCall(openReminderSettings('channel'));
    return '请开启组间休息提醒这一通知类别，然后返回 App';
  }
  if (!status.exact) {
    await reminderCall(openReminderSettings('exact'));
    return '请在系统设置中允许闹钟和提醒，然后返回 App';
  }
  const warning = statusError(status);
  return warning ? `提醒权限已开启；${warning}` : '提醒权限已开启，可以直接测试后台提醒';
}
export async function openNotificationSettings(): Promise<void> {
  await reminderCall(openReminderSettings('channel'));
}
export async function testReminder(): Promise<string> {
  await checkReminderStatus();
  const status = useReminderStatus.getState();
  if (!status.enabled || !status.exact) throw new Error(statusError(status));
  const ownerId = useTimerStore.getState().ownerId;
  if (!ownerId) throw new Error('请先登录并恢复训练状态');
  const result = await reminderCall(Alarm.update({ id: 9102, ownerId, token: crypto.randomUUID(), endTs: Date.now() + 5000 }));
  if (ownerId !== useTimerStore.getState().ownerId) return '';
  acceptStatus(result);
  if (!result.scheduled) throw new Error(statusError(result) || '系统未接受测试提醒，请重试');
  const warning = statusError(result);
  return `5 秒后提醒，请切到其他 App 检查声音和横幅${warning ? `；${warning}` : ''}`;
}
/** 状态变化才交接一次；队列响应推进原生版本，不覆盖尚待提交的新用户输入。 */
export function syncRestNotification(timer: TimerInput, force = false, clearOwner = false): Promise<void> {
  if (!isNative() || !timer.ownerId || timer.finished || (!timer.running && timer.token)) return reminderCall(jobs).catch(() => {});
  const nextSignature = timerSignature(timer);
  if (!force && signature === nextSignature) return reminderCall(jobs).catch(() => {});
  signature = nextSignature;
  const current = ++revision;
  jobs = jobs.catch(() => {}).then(async () => {
    if (current !== revision || (!clearOwner && timer.ownerId !== useTimerStore.getState().ownerId)) return;
    // 队列等待真实原生结果；八秒仅向调用方报告未知，不能放行后续旧revision写入。
    const issued = { signature: nextSignature, expected: useTimerStore.getState().nativeRevision, ownerId: timer.ownerId! };
    submitted = issued;
    const result = await Alarm.update({
      id: 9101, ownerId: timer.ownerId!, token: timer.token,
      endTs: timer.running && !timer.paused ? timer.endTs ?? 0 : 0,
      paused: timer.running && timer.paused,
      pausedRemaining: timer.paused ? timer.pausedRemaining ?? 0 : 0,
      startedAt: timer.startedAt, totalSeconds: timer.totalSeconds,
      expectedRevision: issued.expected, clearOwner,
    }).finally(() => { if (submitted === issued) submitted = undefined; });
    if (timer.ownerId !== useTimerStore.getState().ownerId) return;
    if (!result.accepted) {
      acceptStatus(result); applyNativeRestTimer(result.timer);
      return;
    }
    // 即使新调整已排队，先承接已提交版本，让队尾可沿用它进行原子比较。
    if (result.timer && result.timer.revision > useTimerStore.getState().nativeRevision) {
      useTimerStore.setState({ nativeRevision: result.timer.revision });
    }
    if (current !== revision) return;
    useReminderStatus.setState({ ...result, loaded: true, error: statusError(result),
      scheduledToken: result.scheduled ? timer.token : '', scheduledEndTs: result.scheduled ? timer.endTs ?? 0 : 0 });
    if (!result.scheduled && timer.running && !timer.paused) signature = '';
  });
  const failed = () => {
    if (current === revision && timer.ownerId === useTimerStore.getState().ownerId) {
      signature = ''; useReminderStatus.setState({ error: '后台提醒交接失败，训练记录已保存在本机；请检查提醒设置', scheduledToken: '', scheduledEndTs: 0 });
    }
  };
  // 独立观察真实失败，防止超时后迟到的reject成为未处理异常。
  jobs = jobs.catch(failed);
  return reminderCall(jobs).catch(failed);
}
export async function clearRestNotifications(ownerId = useTimerStore.getState().ownerId ?? useReminderStatus.getState().timer?.ownerId): Promise<void> {
  if (!ownerId || !isNative()) return;
  await syncRestNotification({ ownerId, running: false, paused: false, endTs: null, pausedRemaining: null,
    finished: false, token: '', startedAt: 0, totalSeconds: DEFAULT_REST_SECONDS }, true, true);
  await reminderCall(Alarm.update({ id: 9102, ownerId, token: '', endTs: 0, clearOwner: true }));
}
/** 前台兜底不等待旧交接响应，原生与系统闹钟原子去重。 */
export async function completeForegroundRest(token: string, endTs: number): Promise<void> {
  const ownerId = useTimerStore.getState().ownerId;
  if (!isNative() || !ownerId || document.visibilityState !== 'visible' || Date.now() - endTs > 5000) return;
  try {
    const result = await reminderCall(Alarm.completeForeground({ ownerId, token, endTs }));
    if (ownerId !== useTimerStore.getState().ownerId) return;
    acceptStatus(result); applyNativeRestTimer(result.timer);
    const controlled = result.timer && (result.timer.token !== token || result.timer.paused || !result.timer.running);
    if (!result.played && result.deliveredToken !== token && !controlled) throw new Error('原生未完成提示音播放');
  } catch {
    if (ownerId === useTimerStore.getState().ownerId) useReminderStatus.setState({ error: '前台提示音播放失败，请测试提醒并检查闹钟音量' });
  }
}
export function onRestNotificationTap(callback: () => void): Promise<PluginListenerHandle> {
  return Alarm.addListener('restNotificationTapped', callback);
}
export function onNativeRestTimerChanged(): Promise<PluginListenerHandle> {
  return Alarm.addListener('restTimerChanged', applyNativeRestTimer);
}
