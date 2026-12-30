import type { TrainedExerciseDTO, TrainingDayScheduleDTO, WorkoutDTO } from '@jiansheng/shared';
import type { PreviousPerformance } from '../api/shortcuts';
import { onSessionBoundary } from './session-boundary';

/**
 * 训练参考（非关键数据）：练过的动作及各自最近一次的组、今日条目的“上次”、今日计划。
 * 只用于断网或弱网时先显示；每次服务器读取成功即整体覆盖，丢失也只是退回联网读取。
 */
interface References {
  trained: TrainedExerciseDTO[];
  trainedLoaded?: boolean;
  previous: Record<string, PreviousPerformance | null>;
  schedule?: { date: string; value: TrainingDayScheduleDTO | null };
}
const key = (userId: number) => `js_training_refs_v1:${userId}`;
const memory = new Map<number, References>();

function load(userId: number): References {
  const cached = memory.get(userId);
  if (cached) return cached;
  let value: References = { trained: [], previous: {} };
  try {
    const parsed = JSON.parse(localStorage.getItem(key(userId)) ?? 'null') as References | null;
    if (parsed && Array.isArray(parsed.trained) && parsed.previous && typeof parsed.previous === 'object') value = parsed;
  } catch { /* 损坏或不可读时当作没有参考。 */ }
  memory.set(userId, value);
  return value;
}
function save(userId: number, patch: Partial<References>): void {
  const next = { ...load(userId), ...patch };
  memory.set(userId, next);
  try { localStorage.setItem(key(userId), JSON.stringify(next)); } catch { /* 写入失败只影响离线参考。 */ }
}

export function cachedTrained(userId: number): TrainedExerciseDTO[] { return load(userId).trained; }
export function trainedReference(userId: number): TrainedExerciseDTO[] | undefined {
  const value = load(userId);
  return value.trainedLoaded ? value.trained : undefined;
}
export function rememberTrained(userId: number, trained: TrainedExerciseDTO[]): void { save(userId, { trained, trainedLoaded: true }); }
export function cachedSchedule(userId: number, date: string): { value: TrainingDayScheduleDTO | null } | null {
  const schedule = load(userId).schedule;
  return schedule?.date === date ? { value: schedule.value } : null;
}
export function rememberSchedule(userId: number, date: string, value: TrainingDayScheduleDTO | null): void { save(userId, { schedule: { date, value } }); }
/** 只保留当前条目的服务器“上次”结果，旧条目自然淘汰。 */
export function rememberPrevious(userId: number, result: Record<number, PreviousPerformance | null>, keep: number[]): void {
  const merged: Record<string, PreviousPerformance | null> = { ...load(userId).previous, ...result };
  const retained = new Set(keep);
  const previous = Object.fromEntries(Object.entries(merged).filter(([id]) => retained.has(Number(id))));
  save(userId, { previous });
}

export type TrainingReference = PreviousPerformance & { localWorkoutId?: number };

/**
 * 本机推算的“上次”：先用此前存下的该条目服务器结果；否则在服务器最近一次与今天更早的训练中，
 * 取开始时间早于本次训练、且不是本次训练的最近一次。
 */
export function localPrevious(userId: number, entry: { id: number; exerciseId: number; workoutId: number }, workouts: WorkoutDTO[]): TrainingReference | null | undefined {
  const stored = load(userId).previous;
  if (stored[String(entry.id)] !== undefined) return stored[String(entry.id)]!;
  const current = workouts.find(w => w.id === entry.workoutId);
  // “上次”只取决于动作和本次训练开始时间：同一次训练里同一动作的其他条目结果相同。
  const sibling = current?.exercises.find(e => e.id !== entry.id && e.exerciseId === entry.exerciseId && stored[String(e.id)] !== undefined);
  if (sibling) return stored[String(sibling.id)]!;
  const boundary = current ? Date.parse(current.startedAt) : Date.now();
  const candidates: TrainingReference[] = [];
  const latest = load(userId).trained.find(row => row.exerciseId === entry.exerciseId)?.latest;
  // 同一场的本机投影包含未同步的增删改，不能用旧目录快照覆盖它。
  if (latest && latest.workoutId !== entry.workoutId && Date.parse(latest.startedAt) < boundary && latest.sets.length
    && !workouts.some(w => w.id === latest.workoutId)) candidates.push({ startedAt: latest.startedAt, sets: latest.sets });
  for (const workout of workouts) {
    if (workout.id === entry.workoutId || Date.parse(workout.startedAt) >= boundary) continue;
    const sets = workout.exercises.filter(e => e.exerciseId === entry.exerciseId).sort((a, b) => a.order - b.order || a.id - b.id)
      .flatMap(e => e.sets.map(row => ({ ...row })));
    if (sets.length) candidates.push({ startedAt: workout.startedAt, sets, localWorkoutId: workout.id });
  }
  // undefined 尚未查明；服务器已经明确无上次时，上面直接返回 null。
  return candidates.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0];
}

onSessionBoundary(() => memory.clear());
