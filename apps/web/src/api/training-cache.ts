import type { HistoryMonthDTO, WorkoutDTO, TrainingSyncOperation, TrainingSyncResult } from '@jiansheng/shared';
import { invalidateReads, peekRead, putRead, READ_TTL } from './read-cache';
import { isLocalRead, localReadContext } from './local-reads';

export interface TrainingScope { workoutId?: number; exerciseId?: number; startedAt?: string }
export const workoutsReadKey = (from: string, to: string) => `workouts:${from}|${to}`;
function availableWorkout(workout: WorkoutDTO): boolean {
  const context = localReadContext();
  return !context.userId || !context.provider?.workoutUnavailable(context.userId, workout.id);
}
export function publishWorkout(workout: WorkoutDTO): void {
  if (!isLocalRead(workout) && availableWorkout(workout)) putRead(`workout:${workout.id}`, workout, READ_TTL.training);
}
export function publishTodayWorkouts(from: string, to: string, workouts: WorkoutDTO[]): void {
  putRead(workoutsReadKey(from, to), workouts.filter(availableWorkout), READ_TTL.training);
}
export function invalidateTraining(previous = true, known?: number | TrainingScope, recent = true, statistics = true): void {
  const scope: TrainingScope = typeof known === 'number' ? { workoutId: known } : known ?? {};
  const start = scope.startedAt ? Date.parse(scope.startedAt) : NaN;
  invalidateReads(['history:', 'workout:', 'workouts:', ...(statistics ? ['stats:'] : []), ...(recent ? ['trained'] : [])], key => {
    if (key.startsWith('stats:overview:') || key.startsWith('stats:records:')) return false;
    if (key.startsWith('stats:')) return scope.exerciseId !== undefined && !key.startsWith(`stats:${scope.exerciseId}:`);
    if (key.startsWith('workout:')) {
      if (scope.workoutId !== undefined) return key !== `workout:${scope.workoutId}`;
      const cached = peekRead<WorkoutDTO>(key);
      return scope.exerciseId !== undefined && !!cached && !cached.value.exercises.some(entry => entry.exerciseId === scope.exerciseId);
    }
    if (key.startsWith('workouts:')) {
      const [from, to] = key.slice('workouts:'.length).split('|');
      if (Number.isFinite(start)) return start < Date.parse(from!) || start >= Date.parse(to!);
      const cached = peekRead<WorkoutDTO[]>(key);
      return scope.exerciseId !== undefined && !!cached && !cached.value.some(workout => workout.exercises.some(entry => entry.exerciseId === scope.exerciseId));
    }
    if (key.startsWith('history:')) {
      const [, to] = key.slice('history:'.length).split('|');
      // 旧训练会影响其后的参考均值，但不会影响更早月份。
      if (Number.isFinite(start) && Date.parse(to!) <= start) return true;
      const cached = peekRead<HistoryMonthDTO>(key);
      if (cached && scope.exerciseId !== undefined && !cached.value.workouts.some(workout => workout.exerciseSummaries.some(entry => entry.exerciseId === scope.exerciseId))) {
        // 新增动作尚不在本次月份摘要中，目标训练仍然必须失效。
        return !cached.value.workouts.some(workout => workout.id === scope.workoutId);
      }
    }
    return false;
  });
  if (previous) invalidateReads(['previous:'], key => {
    const [, targetWorkout, , targetStart, targetExercise] = key.split(':');
    return Number(targetWorkout) === scope.workoutId
      || (scope.exerciseId !== undefined && Number(targetExercise) > 0 && Number(targetExercise) !== scope.exerciseId)
      || (Number.isFinite(start) && Number(targetStart) > 0 && Number(targetStart) <= start);
  });
}

/** 正常响应、核对成功回执和过期回执共用范围失效，不把恢复路径遗漏。 */
export function invalidateSyncedTraining(operations: TrainingSyncOperation[], result: TrainingSyncResult): void {
  const scopes = new Map<string, { scope: TrainingScope; sets: boolean }>();
  const resolve = (id: number) => result.ids[String(id)] ?? id;
  const workouts = new Map(result.workouts.map(w => [w.id, w]));
  const entries = new Map(result.workouts.flatMap(w => w.exercises.map(e => [e.id, e] as const)));
  for (const op of operations) {
    const entry = op.kind === 'set' ? entries.get(resolve(op.entryId)) : undefined;
    const workoutId = op.kind === 'workout' ? resolve(op.localId) : op.kind === 'set' ? entry?.workoutId : resolve(op.workoutId);
    const workout = workoutId === undefined ? undefined : workouts.get(workoutId);
    const exerciseId = op.kind === 'exercise' ? op.exerciseId : entry?.exerciseId;
    const k = `${workoutId}:${exerciseId}`;
    scopes.set(k, { scope: { workoutId, exerciseId, startedAt: workout?.startedAt }, sets: op.kind === 'set' || scopes.get(k)?.sets === true });
  }
  for (const { scope, sets } of scopes.values()) invalidateTraining(sets, scope, sets, sets);
}
