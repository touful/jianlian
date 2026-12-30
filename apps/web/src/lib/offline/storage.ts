import axios from 'axios';
import { create } from 'zustand';
import { isLocalRead } from '../../api/local-reads';
import { onSessionBoundary, sessionGeneration } from '../session-boundary';
import { readTrainingStorage, writeTrainingStorage, remapTrainingDrafts } from '../training-persistence';
import { isNative } from '../platform';
import { stabilizeWorkouts } from '../workout-snapshot';
import type { ExerciseDTO, WorkoutDTO } from '@jiansheng/shared';
import { toLocalDateKey } from '../date';
import { decodeSnapshot, empty, type OfflineTrainingState } from './model';
import { isCurrentWorkout, pendingBase, project, pruneIds } from './projection';
import { normalizePendingSince } from './batch';

const states = new Map<number, OfflineTrainingState>();
const diskValues = new Map<number, string | null>();
const views = new Map<number, WorkoutDTO[]>();
const writes = new Map<number, Promise<unknown>>();
const directoryVersions = new Map<number, number>();
const deniedWorkouts = new Map<number, Set<number>>();
const directoryInputs = new WeakMap<ExerciseDTO[], { userId: number; generation: number; version: number; saved?: Promise<void> }>();
const key = (userId: number) => `js_training_offline_v1:${userId}`;
export const useOfflineStatus = create<{ pending: number; syncing: boolean; error: string; remap: Record<string, number>; blocked: boolean; online: boolean; revision: number }>(() => ({ pending: 0, syncing: false, error: '', remap: {}, blocked: false, online: typeof navigator === 'undefined' || navigator.onLine !== false, revision: 0 }));
if (typeof window !== 'undefined') {
  const track = () => useOfflineStatus.setState({ online: navigator.onLine !== false });
  window.addEventListener('online', track); window.addEventListener('offline', track);
}
let sink: (workouts: WorkoutDTO[]) => void = () => {};
export function bindOfflineWorkouts(callback: typeof sink): void { sink = callback; }
function publish(userId: number, value: OfflineTrainingState): void {
  const previous = states.get(userId);
  states.set(userId, value);
  useOfflineStatus.setState(state => ({ pending: value.operations.length, blocked: !!value.batch?.blocked,
    revision: state.revision + (previous?.workouts !== value.workouts || previous?.batch?.key !== value.batch?.key || JSON.stringify(previous?.timings) !== JSON.stringify(value.timings) ? 1 : 0) }));
  const before = views.get(userId);
  const timingWorkouts = new Set(Object.values(value.timings ?? {}).map(t => t.workoutId));
  const current = stabilizeWorkouts(before ?? [], value.workouts.filter(w => isCurrentWorkout(w) || timingWorkouts.has(w.id)));
  if (!before || current !== before) { views.set(userId, current); sink(current); }
}
export function identity(generation: number): void { if (generation !== sessionGeneration()) throw new axios.CanceledError('账号已切换'); }
export async function read(userId: number): Promise<OfflineTrainingState> {
  // 原生单进程只在恢复时读取磁盘；Web 多标签页仍在锁内重读最新快照。
  if (isNative() && states.has(userId)) return states.get(userId)!;
  const raw = await readTrainingStorage(key(userId));
  diskValues.set(userId, raw);
  if (!raw) return empty();
  return decodeSnapshot(raw);
}
/** 每账号串行、写盘成功后发布；无变化零写，辅助批次状态不刷新训练列表。 */
export async function change<T>(userId: number, task: (value: OfflineTrainingState) => T, beforePublish?: (value: OfflineTrainingState, generation: number) => Promise<void>): Promise<T> {
  const generation = sessionGeneration();
  const run = async () => {
    const previous = await read(userId); identity(generation);
    const next = structuredClone(previous);
    const result = task(next);
    // 否定事实先留在内存；此前写盘失败后，后续本机提交仍会尝试持久化，不改pending。
    const denied = deniedWorkouts.get(userId);
    if (denied?.size) next.unavailableWorkouts = [...new Set([...(next.unavailableWorkouts ?? []), ...denied])];
    // 仅有运行计时而无完成组时，也保留其动作上下文供核对，不复活旧完成组。
    for (const timing of Object.values(next.timings ?? {})) {
      const original = previous.workouts.find(w => (next.ids[String(w.id)] ?? w.id) === timing.workoutId);
      let workout = next.workouts.find(w => w.id === timing.workoutId);
      if (!workout && original) { workout = { ...original, id: timing.workoutId, exercises: [] }; next.workouts.push(workout); }
      const entry = original?.exercises.find(e => (next.ids[String(e.id)] ?? e.id) === timing.entryId);
      if (workout && entry && !workout.exercises.some(e => e.id === timing.entryId)) workout.exercises.push({ ...entry, id: timing.entryId, workoutId: timing.workoutId, sets: [] });
    }
    normalizePendingSince(next);
    pruneIds(next);
    const serialized = JSON.stringify(next);
    if (serialized !== diskValues.get(userId) && !(diskValues.get(userId) === null && serialized === JSON.stringify(previous))) {
      await writeTrainingStorage(key(userId), serialized); identity(generation);
      diskValues.set(userId, serialized);
    }
    next.workouts = stabilizeWorkouts(previous.workouts, next.workouts);
    if (beforePublish) { await beforePublish(next, generation); identity(generation); }
    publish(userId, next);
    return result;
  };
  const job = (writes.get(userId) ?? Promise.resolve()).catch(() => {}).then(async () => {
    if (typeof navigator !== 'undefined' && navigator.locks) return await navigator.locks.request(`js_training_offline:${userId}`, async () => await run());
    return await run();
  });
  writes.set(userId, job); return job;
}
export function cachedExercises(userId: number): ExerciseDTO[] { return states.get(userId)?.exercises ?? []; }
export function offlineRecoverySnapshot(userId: number): OfflineTrainingState { return structuredClone(states.get(userId) ?? empty()); }
export function exerciseDirectory(userId: number): ExerciseDTO[] | undefined {
  const value = states.get(userId);
  return value?.exercisesLoaded ? value.exercises : undefined;
}
export function trackExerciseDirectory(userId: number, exercises: ExerciseDTO[]): void {
  if (!directoryInputs.has(exercises)) directoryInputs.set(exercises, { userId, generation: sessionGeneration(), version: directoryVersions.get(userId) ?? 0 });
}
export async function rememberExercises(userId: number, exercises: ExerciseDTO[]): Promise<void> {
  if (isLocalRead(exercises)) return; // 页面延迟重存回退值不能更新目录新鲜度。
  trackExerciseDirectory(userId, exercises);
  const stamp = directoryInputs.get(exercises)!;
  if (stamp.userId !== userId || stamp.generation !== sessionGeneration() || stamp.version !== (directoryVersions.get(userId) ?? 0)) return;
  // 多页面共享同一响应只提交一次；失败清除任务后仍可重试，不重复克隆整份训练队列。
  stamp.saved ??= change(userId, value => {
    // 已接受的完整响应排在后续写镜像之前：执行时不能因后面的写预占版本而丢失完整性。
    value.exercises = exercises; value.exercisesLoaded = true;
  }).catch(error => { stamp.saved = undefined; throw error; });
  await stamp.saved;
}
/** 单条写响应只更新镜像，不把尚未完整读取的目录标为完整；不触碰待上传内容。 */
export async function rememberExerciseChange(userId: number, exercise: ExerciseDTO | number): Promise<void> {
  directoryVersions.set(userId, (directoryVersions.get(userId) ?? 0) + 1);
  await change(userId, value => {
    if (typeof exercise === 'number') value.exercises = value.exercises.filter(item => item.id !== exercise);
    else {
      const index = value.exercises.findIndex(item => item.id === exercise.id);
      if (index < 0) value.exercises.push(exercise); else value.exercises[index] = exercise;
    }
  });
}
export function isWorkoutUnavailable(userId: number, id: number): boolean {
  return deniedWorkouts.get(userId)?.has(id) === true || states.get(userId)?.unavailableWorkouts?.includes(id) === true;
}
export function localWorkout(userId: number, id: number): WorkoutDTO | undefined {
  return isWorkoutUnavailable(userId, id) ? undefined : states.get(userId)?.workouts.find(w => w.id === id);
}
/** 404立刻建立否定屏障，不依赖该ID是否已镜像或写盘是否成功；原队列继续保留。 */
export async function denyLocalWorkout(userId: number, id: number): Promise<void> {
  const denied = deniedWorkouts.get(userId) ?? new Set<number>();
  denied.add(id); deniedWorkouts.set(userId, denied);
  await change(userId, () => {});
}
export async function rememberWorkouts(userId: number, workouts: WorkoutDTO[], day = toLocalDateKey(new Date()), recheckedIds: number[] = []): Promise<boolean> {
  return await change(userId, value => {
    // POST 可能已提交但响应尚未到达/已经丢失。普通 GET 没有 localId 映射，
    // 不能用内容猜测去重，也不能把已提交的正 ID 再叠加到不可变批次上。
    // 保留本机投影直到原回执被确认；本机 queue 仍独立写盘，不等待网络锁。
    if (value.batch?.attempted) return false;
    const accepted = workouts.filter(w => !isWorkoutUnavailable(userId, w.id) && !value.unavailableWorkouts?.includes(w.id));
    const replaced = new Set([...recheckedIds, ...workouts.map(w => w.id)]);
    const existing = value.workouts.filter(w => toLocalDateKey(w.startedAt) !== day && !replaced.has(w.id));
    const current = [...new Map([...existing, ...accepted].map(w => [w.id, w])).values()];
    value.workouts = project(pendingBase(value.workouts, current, value.operations), value.operations, value.exercises);
    return true;
  });
}

export function currentState(userId: number) { return states.get(userId); }
export async function waitForWrites(userId: number) { await writes.get(userId)?.catch(() => {}); }
export async function restoreSnapshot(userId: number) {
  await change(userId, () => {}, async (value, generation) => {
    if (!Object.keys(value.ids).length) return;
    await remapTrainingDrafts(userId, value.ids, () => identity(generation)); identity(generation);
    const previous = useOfflineStatus.getState().remap;
    if (Object.entries(value.ids).some(([local, remote]) => previous[local] !== remote)) {
      useOfflineStatus.setState({ remap: { ...previous, ...value.ids } });
    }
  });
}

onSessionBoundary(() => {
  states.clear(); diskValues.clear(); views.clear(); directoryVersions.clear(); deniedWorkouts.clear();
  useOfflineStatus.setState({ pending: 0, syncing: false, error: '', remap: {}, blocked: false });
});
