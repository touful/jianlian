import { recordError, normalizedRecord, type ExerciseDTO, type TrainedExerciseDTO, type TrainingSyncOperation, type WorkoutSetDTO, type RecordValues } from '@jiansheng/shared';
import { newLocalId } from '../training-id';
import { timingSeconds, type TrainingTiming, type OfflineTrainingState } from './model';
import { change, currentState, useOfflineStatus } from './storage';
import { project } from './projection';
import { scheduleSync } from './sync';

/** 只修正选动作的顺序，不把待上传记录写入云端统计或“上次表现”缓存。 */
export function pendingExerciseFrequency(userId: number, trained: TrainedExerciseDTO[]) {
  const value = currentState(userId);
  if (!value?.operations.length) return trained;
  const rows = new Map(trained.map(row => [row.exerciseId, row]));
  const localCounts = new Map<number, number>();
  // 已发出但回执未知的组可能已经在云端，保守处理，避免一次训练重复计频。
  const uncertain = new Set(value.batch?.attempted ? value.batch.operations.flatMap(op => op.kind === 'set' ? [op.localId] : []) : []);
  for (const workout of value.workouts) {
    const counted = new Set<number>();
    const pending = new Map<number, string>();
    for (const { exerciseId, sets } of workout.exercises) for (const set of sets) {
      if (set.id > 0 || uncertain.has(set.id)) counted.add(exerciseId);
      if (set.id < 0 && set.completedAt > (pending.get(exerciseId) ?? '')) pending.set(exerciseId, set.completedAt);
    }
    for (const [exerciseId, time] of pending) {
      const row = rows.get(exerciseId);
      const extra = counted.has(exerciseId) || row?.latest?.workoutId === workout.id ? 0 : 1;
      // 即便一批中有多场未知回执，仍至少练过本机能确认的不同场次。
      const local = (localCounts.get(exerciseId) ?? 0) + 1;
      localCounts.set(exerciseId, local);
      const workoutCount = Math.max(local, (row?.workoutCount ?? Number(!!row)) + extra);
      rows.set(exerciseId, { ...row, exerciseId, workoutCount, lastCompletedAt: row && row.lastCompletedAt > time ? row.lastCompletedAt : time });
    }
  }
  return [...rows.values()];
}

export async function queueExercise(userId: number, exercise: ExerciseDTO, activeId: number | null): Promise<void> {
  await change(userId, value => {
    const from = value.operations.length;
    let workoutId = activeId == null ? null : value.ids[String(activeId)] ?? activeId;
    if (value.workouts.find(w => w.id === workoutId)?.finishedAt) workoutId = null;
    if (!value.exercises.some(e => e.id === exercise.id)) value.exercises.push(exercise);
    if (workoutId == null) { workoutId = newLocalId(); value.operations.push({ kind: 'workout', localId: workoutId, startedAt: new Date().toISOString() }); }
    else if (!value.workouts.some(w => w.id === workoutId)) throw new Error('训练尚未恢复，请重试');
    value.operations.push({ kind: 'exercise', localId: newLocalId(), workoutId, exerciseId: exercise.id });
    value.workouts = project(value.workouts, value.operations.slice(from), value.exercises);
  });
  scheduleSync(userId);
}
export async function queueRecord(userId: number, entryId: number, fields: RecordValues, supplement = false, timingToken?: string, manualIntent?: string, completedAt = Date.now()): Promise<{ token: string; completedAt: number }> {
  if (!Number.isFinite(completedAt) || completedAt > Date.now()) throw new Error('记录完成时间无效，请核对设备时间');
  const token = crypto.randomUUID();
  await change(userId, value => {
    const targetId = value.ids[String(entryId)] ?? entryId;
    const workout = value.workouts.find(w => w.exercises.some(e => e.id === targetId));
    if (!workout) throw new Error('动作尚未恢复，请重试');
    if (workout.finishedAt && !supplement) throw new Error('这次训练已结束，请先开启补记');
    if (completedAt < Date.parse(workout.startedAt)) throw new Error('设备时间早于训练开始，请校正设备时间后重试');
    if (manualIntent && value.recordedIntents?.[manualIntent] !== undefined) throw new Error('本次录入已保存，请开始新的记录');
    const timing = value.timings?.[String(targetId)];
    if (timing && timing.token !== timingToken) throw new Error('此动作正在计时，请先完成或取消计时');
    if (timingToken !== undefined && (!timing || timing.token !== timingToken)) throw new Error('计时已经完成或变化，不会重复记录');
    const record = timing ? { ...fields, recordType: 'timed' as const, weight: timing.weight, setRole: timing.setRole, loadType: timing.loadType, trainingPurpose: timing.trainingPurpose, weightConvention: timing.weightConvention, resistanceNote: timing.resistanceNote, durationSeconds: timingSeconds(timing, completedAt) } : fields;
    const error = recordError(record); if (error) throw new Error(error);
    const operation: TrainingSyncOperation = { kind: 'set', localId: newLocalId(), entryId: targetId, ...normalizedRecord(record), completedAt: new Date(completedAt).toISOString(), supplement };
    if (timing) delete value.timings![String(targetId)];
    if (manualIntent) (value.recordedIntents ??= {})[manualIntent] = Date.now();
    value.operations.push(operation);
    value.workouts = project(value.workouts, [operation], value.exercises);
  });
  scheduleSync(userId); return { token, completedAt };
}
export async function queueFinish(userId: number, workoutId: number): Promise<void> {
  await change(userId, value => {
    const id = value.ids[String(workoutId)] ?? workoutId, workout = value.workouts.find(w => w.id === id);
    if (!workout) throw new Error('训练尚未恢复，请重试');
    if (Object.values(value.timings ?? {}).some(t => t.workoutId === id)) throw new Error('还有未完成计时，请先完成或明确取消');
    if (workout.finishedAt) return;
    const at = Date.now();
    if (at < Math.max(Date.parse(workout.startedAt), ...workout.exercises.flatMap(e => e.sets.map(s => Date.parse(s.completedAt))))) throw new Error('设备时间早于已记录的训练时间，请校正设备时间后重试');
    const operation: TrainingSyncOperation = { kind: 'finish', workoutId: id, finishedAt: new Date(at).toISOString() };
    value.operations.push(operation);
    value.workouts = project(value.workouts, [operation], value.exercises);
  });
  scheduleSync(userId);
}
/** 本机 ID 同步后改用服务器 ID；仍为负数说明还在本机队列。组的映射不长期保存，最近一批的映射保留在 remap。 */
export function resolveTrainingId(userId: number, id: number): number {
  return id < 0 ? currentState(userId)?.ids[String(id)] ?? useOfflineStatus.getState().remap[String(id)] ?? id : id;
}
/** 有已发出但未确认的批次：远端修改必须等它确认，避免响应顺序覆盖修改结果。 */
export function hasOutstandingBatch(userId: number): boolean { return !!currentState(userId)?.batch; }
/** 未同步组引用该动作时不能远端删除，否则这些组同步时找不到动作。 */
export function hasQueuedSetsFor(userId: number, entryId: number): boolean {
  return !!currentTiming(userId, entryId) || !!currentState(userId)?.operations.some(op => op.kind === 'set' && op.entryId === entryId);
}
/** 修改目标位于已发出未确认的批次中；等该批次确认后才能按服务器 ID 修改。 */
export class SendingBatchError extends Error {}
function unsentIndexes(value: OfflineTrainingState, match: (op: TrainingSyncOperation) => boolean, sending: string): number[] {
  const indexes = value.operations.flatMap((op, index) => match(op) ? [index] : []);
  if (!indexes.length) throw new Error('这条记录已同步，请联网后再操作');
  // 已发出的批次内容不可变（服务端按原内容核对幂等），只能改写其后的本机操作。
  if (value.batch && indexes.some(index => index < value.batch!.count)) throw new SendingBatchError(sending);
  return indexes;
}
/** 尚未发出的本机组：直接改写队列中的原操作，离线也立即生效，不额外产生同步请求。 */
export async function editQueuedRecord(userId: number, setId: number, fields: Partial<RecordValues>): Promise<WorkoutSetDTO> {
  return change(userId, value => {
    const [index] = unsentIndexes(value, op => op.kind === 'set' && op.localId === setId, '这组正在同步，完成后再修改');
    const previous = value.operations[index!] as Extract<TrainingSyncOperation, { kind: 'set' }>;
    if (fields.recordType && fields.recordType !== (previous.recordType ?? 'reps')) throw new Error('已保存记录不能切换类型');
    const record = { ...previous, ...fields }; const error = recordError(record); if (error) throw new Error(error);
    value.operations[index!] = record;
    const row = value.workouts.flatMap(w => w.exercises).flatMap(e => e.sets).find(row => row.id === setId);
    if (!row) throw new Error('本机组信息缺失，请保留记录后重试');
    Object.assign(row, normalizedRecord(record));
    return row;
  });
}

/** 确认组更新只合并目标，不以今日投影替换历史pending快照。 */
export async function rememberSetChange(userId: number, changeSet: WorkoutSetDTO | number): Promise<void> {
  await change(userId, value => {
    for (const entry of value.workouts.flatMap(w => w.exercises)) {
      if (typeof changeSet === 'number') entry.sets = entry.sets.filter(row => row.id !== changeSet);
      else if (entry.id === changeSet.workoutExerciseId) {
        const at = entry.sets.findIndex(row => row.id === changeSet.id);
        if (at >= 0) entry.sets[at] = changeSet;
      }
    }
  });
}
export async function deleteQueuedSet(userId: number, setId: number): Promise<void> {
  await change(userId, value => {
    const [index] = unsentIndexes(value, op => op.kind === 'set' && op.localId === setId, '这组正在同步，完成后再删除');
    value.operations.splice(index!, 1);
    for (const entry of value.workouts.flatMap(w => w.exercises)) entry.sets = entry.sets.filter(row => row.id !== setId);
  });
}
/** 删除本机新加的动作及其未同步组；若训练也是为它新开的，一并撤销，避免同步出空训练。 */
export async function deleteQueuedExercise(userId: number, entryId: number): Promise<void> {
  await change(userId, value => {
    if (value.timings?.[String(value.ids[String(entryId)] ?? entryId)]) throw new Error('动作正在计时，请先完成或取消');
    const related = (op: TrainingSyncOperation) => op.kind === 'exercise' && op.localId === entryId || op.kind === 'set' && op.entryId === entryId;
    unsentIndexes(value, op => op.kind === 'exercise' && op.localId === entryId, '这个动作正在同步，完成后再删除');
    unsentIndexes(value, related, '这个动作正在同步，完成后再删除');
    value.operations = value.operations.filter(op => !related(op));
    const workout = value.workouts.find(w => w.exercises.some(e => e.id === entryId));
    if (!workout) return;
    workout.exercises = workout.exercises.filter(e => e.id !== entryId);
    const own = (op: TrainingSyncOperation) => op.kind === 'workout' && op.localId === workout.id || op.kind === 'finish' && op.workoutId === workout.id;
    const index = value.operations.findIndex(op => op.kind === 'workout' && op.localId === workout.id);
    if (!workout.exercises.length && index >= 0 && !(value.batch && index < value.batch.count)
      && !value.operations.some(op => op.kind === 'exercise' && op.workoutId === workout.id)) {
      value.operations = value.operations.filter(op => !own(op));
      value.workouts = value.workouts.filter(w => w.id !== workout.id);
    }
  });
}
export function recordedIntent(userId: number, intent: string): boolean { return currentState(userId)?.recordedIntents?.[intent] !== undefined; }
export function currentTiming(userId: number, entryId: number): TrainingTiming | undefined {
  return currentState(userId)?.timings?.[String(resolveTrainingId(userId, entryId))];
}
export async function changeTiming(userId: number, entryId: number, action: 'start' | 'pause' | 'resume' | 'cancel',
  input?: { weight: number | null; targetSeconds: number | null; setRole: RecordValues['setRole'] } & Pick<RecordValues, 'loadType' | 'trainingPurpose' | 'weightConvention' | 'resistanceNote'>, expectedToken = currentTiming(userId, entryId)?.token): Promise<void> {
  const now = Date.now(); // 操作点击时刻；磁盘/锁等待不计入完成或暂停之前的额外训练。
  await change(userId, value => {
    const id = value.ids[String(entryId)] ?? entryId;
    const workout = value.workouts.find(w => w.exercises.some(e => e.id === id));
    if (!workout) throw new Error('动作尚未恢复');
    const timings = value.timings ??= {}, t = timings[String(id)];
    if (action === 'start') {
      if (t) throw new Error('计时已开始');
      if (workout.finishedAt) throw new Error('已结束训练请手动补记');
      if (!input || input.targetSeconds !== null && (!Number.isInteger(input.targetSeconds) || input.targetSeconds < 1 || input.targetSeconds > 86400)) throw new Error('目标时长无效');
      if (recordError({ ...input, reps: null, recordType: 'timed', durationSeconds: 1 })) throw new Error('计时设置无效，请核对负重和动作设置');
      timings[String(id)] = { token: crypto.randomUUID(), workoutId: workout.id, entryId: id, startedAt: now, pausedAt: null, pausedMs: 0, ...input };
    } else {
      if (!t || !expectedToken || t.token !== expectedToken) throw new Error('计时已经变化，请重新核对');
      if (action === 'cancel') delete timings[String(id)];
      else if (action === 'pause' && t.pausedAt === null) { timingSeconds(t, now); t.pausedAt = now; }
      else if (action === 'resume' && t.pausedAt !== null) { if (now < t.pausedAt) throw new Error('设备时间倒退，请核对'); t.pausedMs += now - t.pausedAt; t.pausedAt = null; }
    }
  });
}
