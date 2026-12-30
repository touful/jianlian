import { EXERCISE_EQUIPMENT, SYSTEM_EQUIPMENT, recordError, type RecordValues, type TrainingSyncOperation, type WorkoutDTO, type ExerciseDTO } from '@jiansheng/shared';

export interface Batch { key: string; createdAt: number; count: number; operations: TrainingSyncOperation[]; attempted: boolean; blocked?: string }
export interface Backup { key: string; createdAt: number; operations: TrainingSyncOperation[]; workouts: WorkoutDTO[] }
export interface TrainingTiming extends Pick<RecordValues, 'loadType' | 'trainingPurpose' | 'weightConvention' | 'resistanceNote'> { token: string; entryId: number; workoutId: number; startedAt: number; pausedAt: number | null; pausedMs: number; targetSeconds: number | null; weight: number | null; setRole: RecordValues['setRole'] }
export interface OfflineTrainingState { timings?: Record<string, TrainingTiming>; recordedIntents?: Record<string, number>; exercises: ExerciseDTO[]; exercisesLoaded?: boolean; unavailableWorkouts?: number[]; workouts: WorkoutDTO[]; operations: TrainingSyncOperation[]; batch: Batch | null; ids: Record<string, number>; backups?: Backup[]; pendingSince?: Record<string, number> }
export const TRAINING_CHECKPOINT_MS = 15 * 60_000;

export const empty = (): OfflineTrainingState => ({ exercises: [], workouts: [], operations: [], batch: null, ids: {} });

function validOperation(op: TrainingSyncOperation): boolean {
  if (!op || typeof op !== 'object') return false;
  const ref = (id: number) => Number.isSafeInteger(id) && id !== 0;
  const local = (id: number) => ref(id) && id < 0;
  const date = (value: string) => typeof value === 'string' && Number.isFinite(Date.parse(value));
  if (op.kind === 'workout') return local(op.localId) && date(op.startedAt);
  if (op.kind === 'exercise') return local(op.localId) && ref(op.workoutId) && Number.isSafeInteger(op.exerciseId) && op.exerciseId > 0;
  if (op.kind === 'set') return local(op.localId) && ref(op.entryId) && !recordError(op) && date(op.completedAt) && typeof op.supplement === 'boolean';
  return op.kind === 'finish' && ref(op.workoutId) && date(op.finishedAt);
}
const OFFLINE_CORRUPT = '本机离线记录损坏，请保留应用数据后联系维护者';
/** 用户可见文案保持不变；不合格字段放在cause中供诊断。 */
function offlineCorrupt(field: string): Error {
  return new Error(OFFLINE_CORRUPT, { cause: `invalid offline state: ${field}` });
}
function invalidTiming(id: string, t: TrainingTiming, workouts: OfflineTrainingState['workouts']): boolean {
  return !t || typeof t !== 'object' || String(t.entryId) !== id
    || !Number.isSafeInteger(t.entryId) || t.entryId === 0 || !Number.isSafeInteger(t.workoutId) || t.workoutId === 0
    || typeof t.token !== 'string' || !/^[a-f0-9-]{36}$/.test(t.token) || !Number.isFinite(t.startedAt)
    || !Number.isFinite(t.pausedMs) || t.pausedMs < 0 || t.pausedAt !== null && (!Number.isFinite(t.pausedAt) || t.pausedAt < t.startedAt)
    || t.targetSeconds !== null && (!Number.isInteger(t.targetSeconds) || t.targetSeconds < 1 || t.targetSeconds > 86400)
    || !!recordError({ recordType: 'timed', weight: t.weight, reps: null, durationSeconds: 1, setRole: t.setRole, loadType: t.loadType, trainingPurpose: t.trainingPurpose, weightConvention: t.weightConvention, resistanceNote: t.resistanceNote })
    || !workouts.some(w => w.id === t.workoutId && w.exercises.some(e => e.id === t.entryId));
}
/** 逐项校验持久化离线状态（格式不变），返回首个不合格字段名；合格返回null。 */
export function offlineStateProblem(value: OfflineTrainingState): string | null {
  if (!Array.isArray(value.workouts)) return 'workouts';
  if (!Array.isArray(value.exercises)) return 'exercises';
  if (!Array.isArray(value.operations) || !value.operations.every(validOperation)) return 'operations';
  if (value.exercisesLoaded !== undefined && typeof value.exercisesLoaded !== 'boolean') return 'exercisesLoaded';
  if (value.unavailableWorkouts !== undefined && (!Array.isArray(value.unavailableWorkouts) || !value.unavailableWorkouts.every(id => Number.isSafeInteger(id) && id > 0))) return 'unavailableWorkouts';
  if (value.recordedIntents !== undefined && (!value.recordedIntents || typeof value.recordedIntents !== 'object' || Array.isArray(value.recordedIntents)
    || Object.entries(value.recordedIntents).some(([id, time]) => !/^[a-f0-9-]{36}$/.test(id) || !Number.isFinite(time) || time <= 0))) return 'recordedIntents';
  if (value.timings !== undefined && (!value.timings || typeof value.timings !== 'object' || Array.isArray(value.timings)
    || Object.entries(value.timings).some(([id, t]) => invalidTiming(id, t, value.workouts)))) return 'timings';
  if (value.backups !== undefined && !Array.isArray(value.backups)) return 'backups';
  const batch = value.batch;
  if (batch && (!Number.isFinite(batch.createdAt) || !Number.isInteger(batch.count) || batch.count < 1 || batch.count > 50 || batch.count > value.operations.length
    || !Array.isArray(batch.operations) || !batch.operations.every(validOperation) || typeof batch.attempted !== 'boolean' || !/^[0-9a-f-]{36}$/.test(batch.key)
    || JSON.stringify(batch.operations) !== JSON.stringify(value.operations.slice(0, batch.count)))) return 'batch';
  return null;
}
export function decodeSnapshot(raw: string): OfflineTrainingState {
  let value: OfflineTrainingState;
  try { value = JSON.parse(raw) as OfflineTrainingState; } catch { throw offlineCorrupt('json'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw offlineCorrupt('root');
  value.ids ??= {};
  const problem = offlineStateProblem(value);
  if (problem) throw offlineCorrupt(problem);
  // 覆盖升级时只补本机动作目录的新元数据，保留操作、不可变批次、编号和待上传组。
  value.exercises = value.exercises.map(exercise => (EXERCISE_EQUIPMENT as readonly string[]).includes(exercise.equipment)
    ? exercise : { ...exercise, equipment: exercise.isSystem ? SYSTEM_EQUIPMENT[exercise.name] ?? '其他' : '其他' });
  return value;
}

export function timingSeconds(t: TrainingTiming, now = Date.now()): number {
  const ms = (t.pausedAt ?? now) - t.startedAt - t.pausedMs;
  if (ms < 0 || ms > 86400000) throw new Error('设备时间或计时跨度异常，请核对并手动补录');
  return Math.floor(ms / 1000);
}
