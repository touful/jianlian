import axios from 'axios';
import { getWorkoutIfExists } from '../workout-reads';
import { apiSyncTraining, apiTrainingSyncReceipt, apiResolveTrainingSync, publishWorkout, publishTodayWorkouts } from '../../api';
import { apiErrorMessage } from '../../api/client';
import { forgetOperation } from '../../api/operation';
import { onSessionBoundary, sessionGeneration } from '../session-boundary';
import { localDayRange, toLocalDateKey } from '../date';
import { isNative } from '../platform';
import type { RecoveryOptions } from '../sync-conflict';
import type { TrainingSyncResult, WorkoutDTO } from '@jiansheng/shared';
import { remapTrainingDrafts } from '../training-persistence';
import { isSyncExpired } from '../training-id';
import { type Batch, type Backup, TRAINING_CHECKPOINT_MS } from './model';
import { applyReceipt, eligibleWorkouts, prepareBatch } from './batch';
import { project, operationOwner } from './projection';
import { change, currentState, identity, read, restoreSnapshot, useOfflineStatus, waitForWrites } from './storage';

export async function loadOfflineTraining(userId: number): Promise<void> {
  await restoreSnapshot(userId);
  scheduleSync(userId);
}
let retryJob: ReturnType<typeof setTimeout> | undefined;
let nextRetryAt = 0, failures = 0;
export function scheduleSync(userId: number, delay = 0, force = false): void {
  if (retryJob) { clearTimeout(retryJob); retryJob = undefined; }
  const value = currentState(userId);
  if (!value?.operations.length || value.batch?.blocked || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
  const due = force || value.batch || eligibleWorkouts(value).size ? Date.now()
    : Math.min(...Object.values(value.pendingSince ?? {}).map(time => time + TRAINING_CHECKPOINT_MS));
  if (!Number.isFinite(due)) return;
  const generation = sessionGeneration();
  retryJob = setTimeout(() => { retryJob = undefined; if (generation === sessionGeneration()) void syncOfflineTraining(userId, force); }, Math.max(delay, due - Date.now(), nextRetryAt - Date.now()));
}
const syncing = new Map<number, Promise<void>>(), remoteWrites = new Map<number, Promise<unknown>>();
/** 回到前台或用户主动同步时立即重试，不沿用后台失败累积的等待。 */
export function resetSyncBackoff(): void { failures = 0; nextRetryAt = 0; }
export async function withRemoteTrainingLock<T>(userId: number, task: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) return await navigator.locks.request(`js_training_sync:${userId}`, async () => await task());
  const job = (remoteWrites.get(userId) ?? Promise.resolve()).catch(() => {}).then(task);
  remoteWrites.set(userId, job); return job;
}
async function currentResults(result: TrainingSyncResult): Promise<TrainingSyncResult> {
  return { ...result, workouts: (await Promise.all(result.workouts.map(w => getWorkoutIfExists(w.id))))
    .filter((w): w is WorkoutDTO => w !== null) };
}
async function acceptBatch(userId: number, batch: Batch, result: TrainingSyncResult, generation: number): Promise<void> {
  await remapTrainingDrafts(userId, result.ids, () => identity(generation)); identity(generation);
  await change(userId, value => applyReceipt(value, batch, result), async value => {
    // 先发布映射，再发布换编号后的动作；页面效果不能在两者之间把它当成未知新条目补读。
    const retained = new Set(value.workouts.flatMap(w => [w.id, ...w.exercises.flatMap(e => [e.id, ...e.sets.map(s => s.id)])]));
    useOfflineStatus.setState(state => ({ remap: { ...Object.fromEntries(Object.entries(state.remap).filter(([, remote]) => retained.has(remote))), ...result.ids }, error: '' }));
  });
  identity(generation);
  for (const workout of result.workouts) publishWorkout(workout);
  if (!currentState(userId)?.operations.length) {
    const { from, to } = localDayRange();
    publishTodayWorkouts(from, to, (currentState(userId)?.workouts ?? []).filter(w => toLocalDateKey(w.startedAt) === toLocalDateKey(from)));
  }
  forgetOperation(batch.key);
  resetSyncBackoff();
  if (retryJob) { clearTimeout(retryJob); retryJob = undefined; }
  if (currentState(userId)?.operations.length) scheduleSync(userId, 100);
}
export function syncOfflineTraining(userId: number, force = false): Promise<void> {
  const existing = syncing.get(userId); if (existing) return existing;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return Promise.resolve();
  if (isNative() && !currentState(userId)?.operations.length && !force) return Promise.resolve();
  if (!force && currentState(userId)?.batch?.blocked) return Promise.resolve();
  if (!force && Date.now() < nextRetryAt) { scheduleSync(userId); return Promise.resolve(); }
  if (retryJob) { clearTimeout(retryJob); retryJob = undefined; }
  const generation = sessionGeneration();
  const run = async () => {
    useOfflineStatus.setState({ syncing: true });
    try {
      await withRemoteTrainingLock(userId, async () => {
        await waitForWrites(userId); identity(generation);
        const { batch, attempted } = await change(userId, value => prepareBatch(value, force));
        identity(generation);
        if (!batch) { scheduleSync(userId); return; }
        let result: TrainingSyncResult | null = null;
        if (isSyncExpired(batch.createdAt)) {
          if (attempted) result = await apiTrainingSyncReceipt(batch.key, batch.operations);
          if (!result) throw new Error('记录已超出安全同步期限，请核对后处理；已保留在本机');
        } else result = await apiSyncTraining(batch.operations, { key: batch.key, createdAt: batch.createdAt });
        identity(generation);
        if (attempted) result = await currentResults(result);
        identity(generation); await acceptBatch(userId, batch, result, generation);
      });
    } catch (error) {
      if (generation !== sessionGeneration()) return;
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      const recoverable = status === undefined && axios.isAxiosError(error) || status === 429 || (status !== undefined && status >= 500);
      const message = apiErrorMessage(error);
      if (!recoverable && currentState(userId)?.batch) {
        await change(userId, value => { if (value.batch) value.batch.blocked = message; }).catch(() => {});
        if (generation !== sessionGeneration()) return;
      }
      useOfflineStatus.setState({ error: `已保存在本机：${message}` });
      // 前台单个小批次重试代价低，上限 1 分钟，避免弱网恢复后长时间停在待同步。
      failures++; nextRetryAt = Date.now() + Math.min(60000, 15000 * 2 ** Math.min(failures - 1, 2));
      if (recoverable) scheduleSync(userId);
    } finally { if (generation === sessionGeneration()) useOfflineStatus.setState({ syncing: false }); }
  };
  const promise = run().finally(() => {
    if (syncing.get(userId) === promise) syncing.delete(userId);
    // 新会话的恢复可能先遇到旧single-flight；旧任务结束后交还同账号调度机会。
    if (generation === sessionGeneration() || currentState(userId)) scheduleSync(userId);
  });
  syncing.set(userId, promise); return promise;
}
/** 用户确认后才关闭未知批次；原回执存在时只接受已保存结果，绝不重建第二份。 */
export async function recoverOfflineTraining(userId: number, options: RecoveryOptions): Promise<'saved' | 'rebuilt'> {
  const generation = sessionGeneration();
  return withRemoteTrainingLock(userId, async () => {
    await waitForWrites(userId); identity(generation);
    const snapshot = await read(userId); identity(generation);
    const batch = snapshot.batch;
    if (Object.keys(snapshot.timings ?? {}).length) throw new Error('请先完成或取消计时，再核对另存');
    if (!batch) throw new Error('这批记录已完成同步，无需处理');
    if (isSyncExpired(batch.createdAt) && !options.verifiedExpired) throw new Error('超期记录须先查看原训练并确认未保存，才可另存');
    const resolution = await apiResolveTrainingSync(batch.key, batch.operations); identity(generation);
    if (resolution.status === 'saved') {
      const result = await currentResults(resolution.result); identity(generation);
      await acceptBatch(userId, batch, result, generation); return 'saved';
    }
    const current = await read(userId); identity(generation);
    const expected = JSON.stringify(current.operations);
    const affected = new Set(current.operations.map(operationOwner(current.workouts)));
    const positive = [...affected].filter((id): id is number => id !== undefined && id > 0);
    const latest = (await Promise.all(positive.map(getWorkoutIfExists))).filter((w): w is WorkoutDTO => w !== null);
    identity(generation);
    const { rebuildPendingTraining } = await import('../sync-conflict');
    identity(generation);
    await change(userId, value => {
      if (value.batch?.key !== batch.key) throw new Error('待同步内容已经变化，请重新核对');
      if (JSON.stringify(value.operations) !== expected) throw new Error('核对期间有新记录，已保留全部内容，请再次处理');
      if (Object.keys(value.timings ?? {}).length) throw new Error('核对期间新增了计时，请先完成或取消再处理');
      const operations = rebuildPendingTraining(value.workouts, value.operations, latest, options);
      const targets = new Set(value.operations.map(operationOwner(value.workouts)));
      const backup: Backup = { key: batch.key, createdAt: Date.now(), operations: value.operations, workouts: value.workouts.filter(w => targets.has(w.id)) };
      value.backups = [...(value.backups ?? []).filter(b => b.key !== batch.key), backup];
      for (const exercise of Object.values(options.replacements)) if (!value.exercises.some(e => e.id === exercise.id)) value.exercises.push(exercise);
      value.operations = operations; value.batch = null;
      value.workouts = project([...value.workouts.filter(w => !targets.has(w.id)), ...structuredClone(latest)], operations, value.exercises);
    });
    identity(generation); forgetOperation(batch.key); useOfflineStatus.setState({ error: '' });
    resetSyncBackoff(); scheduleSync(userId, 100, true); return 'rebuilt';
  });
}
onSessionBoundary(() => {
  if (retryJob) clearTimeout(retryJob);
  retryJob = undefined; resetSyncBackoff();
});
