import axios from 'axios';
import { http } from '../api/client';
import { apiAddWorkoutSet, apiGetWorkout } from '../api';
import { definitelyRejected, forgetOperation } from '../api/operation';
import { useWorkoutStore } from '../stores/workout';
import { useTimerStore } from '../stores/timer';
import { clearTrainingDraft, submissionKey, updateSubmission } from './training-drafts';
import { markAttempt, pendingSets, removePending, persistedTimer, SAFE_RETRY_MS, type PendingSet, type PersistedTimer } from './training-persistence';
import { sessionGeneration } from './session-boundary';

type Receipt = { key: string; setId: number; entryId: number };
export async function readSetReceipts(records: PendingSet[]): Promise<Receipt[]> {
  const result: Receipt[] = [];
  for (let i = 0; i < records.length; i += 50) result.push(...(await http.get<{ receipts: Receipt[] }>('/api/workout-sets/receipts', {
    params: { ids: records.slice(i, i + 50).map(r => r.id).join(',') },
  })).data.receipts);
  return result;
}
function identity(generation: number): void {
  if (generation !== sessionGeneration()) throw new axios.CanceledError('账号已切换');
}
function restState(userId: number, value: PendingSet, completedAt: string, finished: boolean, recovered: boolean): PersistedTimer | undefined {
  const startedAt = new Date(completedAt).getTime();
  const end = startedAt + value.restSeconds * 1000;
  const current = useTimerStore.getState();
  if (value.supplement || finished || end <= Date.now()) return;
  // 两动作的网络响应可乱序；内存持久快照先更新，覆盖 UI 尚未更新的写盘等待窗口。
  if (Math.max(current.startedAt ?? 0, persistedTimer(userId)?.startedAt ?? 0) >= startedAt) return;
  if (recovered && (current.token === value.id || current.paused || (current.endTs ?? 0) >= end)) return;
  return { startedAt, endTs: end, paused: false, pausedRemaining: null, totalSeconds: value.restSeconds, token: value.id };
}
function startRest(timer: PersistedTimer | undefined): void {
  if (timer?.endTs && (useTimerStore.getState().startedAt ?? 0) <= timer.startedAt) useTimerStore.getState().start(timer.totalSeconds, timer.endTs, timer.token, timer.startedAt);
}
async function acceptReceipt(userId: number, value: PendingSet, receipt: Receipt, generation: number): Promise<void> {
  if (receipt.entryId !== value.entryId) throw new Error('保存回执与原动作不一致，请核对训练');
  let rest: PersistedTimer | undefined;
  try {
    const workout = await apiGetWorkout(value.workoutId, { uncached: true });
    identity(generation);
    // 回执只是首次结果，取当前详情，避免复活后来修改/删除的组。
    if (useWorkoutStore.getState().workouts.some(w => w.id === workout.id)) useWorkoutStore.getState().acceptWorkout(workout);
    const row = workout.exercises.flatMap(e => e.sets).find(s => s.id === receipt.setId);
    if (row) rest = restState(userId, value, row.completedAt, !!workout.finishedAt, true);
  } catch (error) {
    identity(generation);
    if (!axios.isAxiosError(error) || error.response?.status !== 404) throw error;
  }
  await removePending(userId, value, true, rest);
  forgetOperation(value.id);
  identity(generation);
  startRest(rest);
  clearTrainingDraft(userId, value.workoutId, value.entryId);
  updateSubmission(submissionKey(userId, value.workoutId, value.entryId), { pending: null, error: '', saved: true });
}
const active = new Set<string>();
export async function submitPendingSet(userId: number, value: PendingSet): Promise<void> {
  const lock = `${userId}:${value.id}`;
  if (active.has(lock)) return;
  active.add(lock);
  const generation = sessionGeneration();
  const key = submissionKey(userId, value.workoutId, value.entryId);
  const previouslyAttempted = value.attempted;
  updateSubmission(key, { busy: true, pending: { weight: value.weight, reps: value.reps }, error: '', saved: false });
  try {
    if (previouslyAttempted) {
      const receipt = (await readSetReceipts([value])).find(r => r.key === value.id);
      identity(generation);
      if (receipt) { await acceptReceipt(userId, value, receipt, generation); return; }
    }
    if (Date.now() - value.createdAt > SAFE_RETRY_MS || value.createdAt > Date.now() + 600000) throw new Error('已超出安全重试期限，请查看原训练并核对；不会自动新增');
    // 升级前已落盘但尚未发出的单组也可能在他端结束后恢复；这是旧凭据恢复，新增训练走本机批次无需此 GET。
    if (previouslyAttempted || !value.supplement) {
      const workout = await apiGetWorkout(value.workoutId, { uncached: true });
      identity(generation);
      if (workout.finishedAt && !value.supplement) throw new Error('原训练已结束，请核对后通过补记入口记录');
    }
    await markAttempt(userId, value);
    identity(generation);
    const knownWorkout = useWorkoutStore.getState().workouts.find(w => w.id === value.workoutId);
    const knownEntry = knownWorkout?.exercises?.find(e => e.id === value.entryId);
    const saved = await apiAddWorkoutSet(value.entryId, value.weight, value.reps,
      { workoutId: value.workoutId, exerciseId: knownEntry?.exerciseId, startedAt: knownWorkout?.startedAt },
      { key: value.id, createdAt: value.createdAt });
    identity(generation);
    const current = useWorkoutStore.getState().workouts.find(w => w.id === value.workoutId);
    const rest = current ? restState(userId, value, saved.completedAt, !!current.finishedAt, previouslyAttempted) : undefined;
    await removePending(userId, value, true, rest);
    forgetOperation(value.id);
    identity(generation);
    useWorkoutStore.getState().acceptSet(saved);
    clearTrainingDraft(userId, value.workoutId, value.entryId);
    updateSubmission(key, { pending: null, saved: true });
    // 迟到响应按原完成时间计算，不能重启一整段休息。
    startRest(rest);
  } catch (error) {
    identity(generation);
    if (definitelyRejected(error) && !previouslyAttempted) {
      await removePending(userId, value, false);
      updateSubmission(key, { pending: null });
    }
    throw error;
  } finally {
    active.delete(lock);
    if (generation === sessionGeneration()) updateSubmission(key, { busy: false });
  }
}
/** 恢复时只核对回执，未找到回执的组等待用户明确重试。 */
export async function reconcilePendingSets(userId: number): Promise<void> {
  const generation = sessionGeneration();
  const values = pendingSets(userId).filter(value => !active.has(`${userId}:${value.id}`));
  if (!values.length) return;
  const receipts = await readSetReceipts(values);
  identity(generation);
  const byKey = new Map(receipts.map(value => [value.key, value]));
  for (const value of values) {
    const lock = `${userId}:${value.id}`;
    if (active.has(lock)) continue;
    const receipt = byKey.get(value.id);
    if (receipt) {
      active.add(lock);
      const key = submissionKey(userId, value.workoutId, value.entryId);
      updateSubmission(key, { busy: true });
      try { await acceptReceipt(userId, value, receipt, generation); }
      finally { active.delete(lock); if (generation === sessionGeneration()) updateSubmission(key, { busy: false }); }
    }
  }
}
