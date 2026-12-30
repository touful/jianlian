import type { ExerciseDTO, TrainingSyncOperation, WorkoutDTO } from '@jiansheng/shared';
import { SAFE_RETRY_MS } from './training-persistence';
import { newLocalId, isSyncExpired } from './training-id';

export interface RecoveryOptions {
  mode: 'new' | 'supplement';
  replacements: Record<number, ExerciseDTO>;
  resetTime: boolean;
  verifiedExpired: boolean;
}
/** 只重建尚未确认的操作，绝不复制原训练中已经确认的组。原批次须先在服务端核对关闭。 */
export function rebuildPendingTraining(workouts: WorkoutDTO[], operations: TrainingSyncOperation[], latest: WorkoutDTO[], options: RecoveryOptions): TrainingSyncOperation[] {
  const entries = new Map(workouts.flatMap(w => w.exercises).map(e => [e.id, e]));
  const byWorkout = new Map(workouts.map(w => [w.id, w]));
  const remoteEntries = new Map(latest.flatMap(w => w.exercises).map(e => [e.id, e]));
  const remoteWorkouts = new Map(latest.map(w => [w.id, w]));
  const result: TrainingSyncOperation[] = [];
  let clock = Date.now();
  const time = (original: string) => {
    const at = Date.parse(original);
    if (options.resetTime) return new Date(clock++).toISOString();
    if (!Number.isFinite(at) || Date.now() - at > SAFE_RETRY_MS || at > Date.now() + 600000) throw new Error('记录时间超出同步范围，请校正设备时间并选择使用当前时间');
    return original;
  };
  if (options.mode === 'supplement') {
    for (const op of operations) {
      if (op.kind !== 'set' && op.kind !== 'finish') throw new Error('这批记录包含新增动作，请选择另存新训练');
      if (op.kind === 'finish') {
        const workout = remoteWorkouts.get(op.workoutId);
        if (!workout) throw new Error('原训练已不可用，请选择另存新训练');
        if (!workout.finishedAt) result.push({ ...op, finishedAt: time(op.finishedAt) });
        continue; // 已结束时对齐服务器状态，不再改写原结束时间。
      }
      const entry = remoteEntries.get(op.entryId);
      if (!entry) throw new Error('原动作已不可用，请选择另存新训练');
      const workout = remoteWorkouts.get(entry.workoutId)!;
      const completedAt = time(op.completedAt);
      if (Date.parse(completedAt) < Date.parse(workout.startedAt)) throw new Error('记录时间早于原训练，请选择使用当前时间');
      result.push({ ...op, localId: newLocalId(), completedAt, supplement: true });
    }
    return result;
  }
  const workoutIds = new Map<number, number>(), entryIds = new Map<number, number>();
  const ensureWorkout = (id: number) => {
    const existing = workoutIds.get(id);
    if (existing !== undefined) return existing;
    const original = byWorkout.get(id);
    if (!original) throw new Error('本机训练信息缺失，已保留原记录');
    const times = operations.flatMap(op => op.kind === 'set' && entries.get(op.entryId)?.workoutId === id ? [Date.parse(time(op.completedAt))] : []);
    const start = Date.parse(original.startedAt);
    const startedAt = options.resetTime ? new Date(clock - times.length).toISOString()
      : new Date(Math.min(...times, Number.isFinite(start) && !isSyncExpired(start) ? start : Date.now())).toISOString();
    const mapped = newLocalId(); workoutIds.set(id, mapped);
    result.push({ kind: 'workout', localId: mapped, startedAt });
    return mapped;
  };
  const ensureEntry = (id: number) => {
    const existing = entryIds.get(id);
    if (existing !== undefined) return existing;
    const entry = entries.get(id);
    if (!entry) throw new Error('本机动作信息缺失，已保留原记录');
    const exercise = options.replacements[entry.exerciseId];
    if (!exercise) throw new Error(`${entry.exercise.name}已不可用，请选择替换动作`);
    const mapped = newLocalId(); entryIds.set(id, mapped);
    result.push({ kind: 'exercise', localId: mapped, workoutId: ensureWorkout(entry.workoutId), exerciseId: exercise.id });
    return mapped;
  };
  for (const op of operations) {
    if (op.kind === 'workout') continue;
    if (op.kind === 'exercise') { ensureEntry(op.localId); continue; }
    if (op.kind === 'set') {
      const entryId = ensureEntry(op.entryId);
      result.push({ ...op, localId: newLocalId(), entryId, completedAt: time(op.completedAt), supplement: false });
    } else {
      const workoutId = workoutIds.get(op.workoutId);
      if (workoutId !== undefined) result.push({ kind: 'finish', workoutId, finishedAt: time(op.finishedAt) });
    }
  }
  if (!result.length && operations.length) throw new Error('没有可另存的动作或组，请补记原训练以核对结束状态');
  return result;
}
