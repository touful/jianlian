import { hasVolume, recordTypeOf } from '@jiansheng/shared';
import type { WorkoutDTO, WorkoutSummaryDTO } from '@jiansheng/shared';
import type { OfflineTrainingState } from './offline-training';
import { operationOwner } from './offline/projection';

/** 历史、详情与导出共用待上传归属；只按稳定 ID 合并，不用内容猜测已保存。 */
export function pendingWorkoutIds(state: OfflineTrainingState): Set<number> {
  return new Set(state.operations.map(operationOwner(state.workouts)).filter(id => id !== undefined));
}
export function localWorkoutsInRange(state: OfflineTrainingState, from: string, to: string): WorkoutDTO[] {
  return state.workouts.filter(w => Date.parse(w.startedAt) >= Date.parse(from) && Date.parse(w.startedAt) < Date.parse(to));
}
/** 新建训练的响应未知时，服务器可能已出现正 ID，未取回映射前禁止把新读取结果叠加。 */
export function hasUnconfirmedCreation(state: OfflineTrainingState, from: string, to: string): boolean {
  return !!state.batch?.attempted && state.batch.operations.some(op => op.kind === 'workout'
    && Date.parse(op.startedAt) >= Date.parse(from) && Date.parse(op.startedAt) < Date.parse(to));
}
export function summarizeLocalWorkout(workout: WorkoutDTO, previous?: WorkoutSummaryDTO): WorkoutSummaryDTO {
  return {
    id: workout.id, startedAt: workout.startedAt, finishedAt: workout.finishedAt,
    exerciseNames: workout.exercises.map(e => e.exercise.name), categories: [...new Set(workout.exercises.map(e => e.exercise.category))],
    exerciseCount: workout.exercises.length, setCount: workout.exercises.reduce((n, e) => n + e.sets.filter(s => recordTypeOf(s) !== 'cardio').length, 0),
    exerciseSummaries: workout.exercises.map(e => ({ id: e.id, exerciseId: e.exerciseId, name: e.exercise.name,
      setCount: e.sets.filter(s => recordTypeOf(s) !== 'cardio').length,
      maxWeight: e.sets.some(hasVolume) ? Math.max(...e.sets.filter(hasVolume).map(s => s.weight!)) : null,
      durationSeconds: e.sets.reduce((n, s) => n + (s.durationSeconds ?? 0), 0), cardioCount: e.sets.filter(s => recordTypeOf(s) === 'cardio').length,
      previousMaxAverage: previous?.exerciseSummaries.find(row => row.id === e.id)?.previousMaxAverage ?? null,
    })),
  };
}
export function mergeLocalHistory(remote: WorkoutSummaryDTO[], state: OfflineTrainingState, from: string, to: string, fallback = false): WorkoutSummaryDTO[] {
  const uncertain = hasUnconfirmedCreation(state, from, to);
  const rows = new Map((uncertain ? [] : remote).filter(w => Date.parse(w.startedAt) >= Date.parse(from) && Date.parse(w.startedAt) < Date.parse(to)).map(w => [w.id, w]));
  const pending = pendingWorkoutIds(state);
  for (const w of localWorkoutsInRange(state, from, to)) if (pending.has(w.id) || !rows.has(w.id) && (w.id < 0 || fallback || uncertain)) rows.set(w.id, summarizeLocalWorkout(w, rows.get(w.id)));
  return [...rows.values()].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt) || b.id - a.id);
}
