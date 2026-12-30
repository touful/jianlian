import { normalizedRecord, type TrainingSyncOperation, type WorkoutDTO, type ExerciseDTO } from '@jiansheng/shared';
import { toLocalDateKey } from '../date';
import type { OfflineTrainingState } from './model';

/** 跨日进行中的训练继续可见；跨日结束后留在完成当天，不混入今日开始的查询缓存。 */
export function isCurrentWorkout(workout: WorkoutDTO): boolean {
  const today = toLocalDateKey(new Date());
  return !workout.finishedAt || toLocalDateKey(workout.startedAt) === today || toLocalDateKey(workout.finishedAt) === today;
}
/** 同一份快照只建立一次条目归属表，包含负 ID；没有归属的请求仍留在队列。 */
export function operationOwner(workouts: WorkoutDTO[]) {
  const entries = new Map(workouts.flatMap(w => w.exercises.map(e => [e.id, w.id] as const)));
  return (op: TrainingSyncOperation) => op.kind === 'workout' ? op.localId : op.kind === 'set' ? entries.get(op.entryId) : op.workoutId;
}
export function pruneIds(value: OfflineTrainingState): void {
  // 草稿7天到期；确认标记多留1天，崩溃后旧草稿不能再次生成相同录入。
  if (value.recordedIntents) for (const [intent, at] of Object.entries(value.recordedIntents)) if (Date.now() - at > 8 * 86400000) delete value.recordedIntents[intent];
  const retained = new Set(value.operations.map(operationOwner(value.workouts)));
  for (const timing of Object.values(value.timings ?? {})) retained.add(timing.workoutId);
  value.workouts = value.workouts.filter(w => isCurrentWorkout(w) || retained.has(w.id));
  if (value.unavailableWorkouts) {
    // 保留有本机内容的全部否定标记；不存在的ID仅保留最近128项，防止无效深链无限积累。
    const retained = new Set(value.workouts.map(w => w.id));
    value.unavailableWorkouts = [...value.unavailableWorkouts.filter(id => retained.has(id)), ...value.unavailableWorkouts.filter(id => !retained.has(id)).slice(-128)];
  }
  const needed = new Set(value.workouts.flatMap(w => [w.id, ...w.exercises.map(e => e.id)]));
  for (const op of [...value.operations, ...(value.batch?.operations ?? [])]) {
    if (op.kind === 'exercise' || op.kind === 'finish') needed.add(op.workoutId);
    if (op.kind === 'set') needed.add(op.entryId);
  }
  for (const [local, remote] of Object.entries(value.ids)) if (!needed.has(Number(local)) && !needed.has(remote)) delete value.ids[local];
}

/** 他端删除训练/动作后，保留未同步组所需的本机名称和归属；不复活已确认后被删除的组。 */
export function pendingBase(previous: WorkoutDTO[], current: WorkoutDTO[], operations: TrainingSyncOperation[], ids: Record<string, number> = {}): WorkoutDTO[] {
  const resolve = (id: number) => ids[String(id)] ?? id;
  const result = structuredClone(current);
  const pendingRows = new Set<number>(), added = new Set<number>(), referenced = new Set<number>(), affected = new Set<number>();
  for (const op of operations) {
    if (op.kind === 'set') { pendingRows.add(op.localId); referenced.add(op.entryId); }
    if (op.kind === 'exercise') added.add(op.localId);
    if ('workoutId' in op) affected.add(op.workoutId);
  }
  for (const original of previous) {
    const workoutId = resolve(original.id);
    const neededEntries = original.exercises.filter(e => referenced.has(resolve(e.id)) || added.has(e.id));
    if (!neededEntries.length && !affected.has(workoutId)) continue;
    let workout = result.find(w => w.id === workoutId);
    if (!workout) { workout = { ...original, id: workoutId, exercises: [] }; result.push(workout); }
    for (const entry of neededEntries) if (!workout.exercises.some(e => e.id === resolve(entry.id))) {
      workout.exercises.push({ ...entry, id: resolve(entry.id), workoutId, sets: entry.sets.filter(row => pendingRows.has(row.id)).map(row => ({ ...row, workoutExerciseId: resolve(entry.id) })) });
    }
  }
  return result;
}
/** 仅在 change 的私有副本或 pendingBase 的新快照内投影，不能传入已发布的对象。 */
export function project(result: WorkoutDTO[], operations: TrainingSyncOperation[], exercises: ExerciseDTO[]): WorkoutDTO[] {
  const byWorkout = new Map(result.map(w => [w.id, w]));
  const byEntry = new Map(result.flatMap(w => w.exercises).map(e => [e.id, e]));
  const byExercise = new Map(exercises.map(e => [e.id, e]));
  for (const op of operations) {
    if (op.kind === 'workout') {
      if (!byWorkout.has(op.localId)) { const w = { id: op.localId, startedAt: op.startedAt, finishedAt: null, exercises: [] } as WorkoutDTO; result.push(w); byWorkout.set(w.id, w); }
    } else if (op.kind === 'exercise') {
      const workout = byWorkout.get(op.workoutId), exercise = byExercise.get(op.exerciseId);
      if (workout && exercise && !byEntry.has(op.localId)) {
        const entry = { id: op.localId, workoutId: workout.id, exerciseId: exercise.id, exercise, order: Math.max(0, ...workout.exercises.map(e => e.order)) + 1, sets: [] };
        workout.exercises.push(entry); byEntry.set(entry.id, entry);
      }
    } else if (op.kind === 'set') {
      const entry = byEntry.get(op.entryId);
      if (entry && !entry.sets.some(s => s.id === op.localId)) entry.sets.push({ id: op.localId, workoutExerciseId: entry.id, ...normalizedRecord(op), setNumber: Math.max(0, ...entry.sets.map(s => s.setNumber)) + 1, completedAt: op.completedAt });
    } else { const workout = byWorkout.get(op.workoutId); if (workout) workout.finishedAt = op.finishedAt; }
  }
  return result;
}

export function remapOp(op: TrainingSyncOperation, ids: Record<string, number>): TrainingSyncOperation {
  if (op.kind === 'exercise' || op.kind === 'finish') return { ...op, workoutId: ids[String(op.workoutId)] ?? op.workoutId };
  if (op.kind === 'set') return { ...op, entryId: ids[String(op.entryId)] ?? op.entryId };
  return op;
}
