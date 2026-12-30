import { Type } from '@sinclair/typebox';
import type { Prisma } from '../../generated/prisma';
import { recordFields } from '../../schemas/record';
import { databaseId } from '../../schemas/id';
import type { TrainingSyncOperation, TrainingSyncResult, TrainingSyncResolution } from '@jiansheng/shared';
import { addWorkoutExercise, addWorkoutSets, createWorkout, markWorkoutFinished, getWorkouts, WorkoutError } from './service';
import { CLOCK_SKEW_MS, MAX_RETRY_AGE_MS, operationFingerprint, type ReceiptCodec } from '../mutate';
import { RECEIPT_MAX_BYTES, receiptValue, saveReceipt } from '../receipts';

const ref = Type.Union([databaseId(), Type.Integer({ maximum: -1, minimum: -Number.MAX_SAFE_INTEGER })]);
const localId = Type.Integer({ maximum: -1, minimum: -Number.MAX_SAFE_INTEGER });
const timestamp = Type.String({ format: 'date-time' });
const options = { additionalProperties: false };
export const trainingSyncSchema = Type.Object({ operations: Type.Array(Type.Union([
  Type.Object({ kind: Type.Literal('workout'), localId, startedAt: timestamp }, options),
  Type.Object({ kind: Type.Literal('exercise'), localId, workoutId: ref, exerciseId: databaseId() }, options),
  Type.Object({ kind: Type.Literal('set'), localId, entryId: ref, ...recordFields, completedAt: timestamp, supplement: Type.Boolean() }, options),
  Type.Object({ kind: Type.Literal('finish'), workoutId: ref, finishedAt: timestamp }, options),
]), { minItems: 1, maxItems: 50 }) }, options);

/** 调用方已有用户锁和幂等事务，失败时整个批次回滚，不留下半个动作。 */
export async function syncTraining(tx: Prisma.TransactionClient, userId: number, operations: TrainingSyncOperation[]): Promise<TrainingSyncResult> {
  const ids: Record<string, number> = {};
  const workoutIds = new Map<number, number>(), entryIds = new Map<number, number>();
  const workouts = new Set<number>();
  const resolve = (id: number, references: Map<number, number>) => {
    const result = id > 0 ? id : references.get(id);
    if (!result) throw new WorkoutError('同步引用缺失，请保留本机记录并重试', 400);
    return result;
  };
  const time = (value: string) => {
    const at = new Date(value);
    if (!Number.isFinite(at.getTime()) || at.getTime() > Date.now() + CLOCK_SKEW_MS || Date.now() - at.getTime() > MAX_RETRY_AGE_MS) throw new WorkoutError('本机训练时间超出同步范围，请核对设备时间', 409);
    return at;
  };
  const localIds = new Set<number>();
  for (const op of operations) if ('localId' in op) {
    if (localIds.has(op.localId)) throw new WorkoutError('本机标识重复', 400);
    localIds.add(op.localId);
  }
  for (let index = 0; index < operations.length; index++) {
    const op = operations[index]!;
    if (op.kind === 'workout') {
      const workout = await createWorkout(tx, userId, time(op.startedAt));
      ids[String(op.localId)] = workout.id; workoutIds.set(op.localId, workout.id); workouts.add(workout.id);
    } else if (op.kind === 'exercise') {
      const workoutId = resolve(op.workoutId, workoutIds);
      const entry = await addWorkoutExercise(tx, userId, workoutId, op.exerciseId);
      ids[String(op.localId)] = entry.id; entryIds.set(op.localId, entry.id); workouts.add(workoutId);
    } else if (op.kind === 'set') {
      const chunk: Extract<TrainingSyncOperation, { kind: 'set' }>[] = [op];
      while (operations[index + 1]?.kind === 'set') chunk.push(operations[++index] as typeof op);
      // 只合并连续的组，遇到结束/新增动作先落库，保持原批次的时间及补记顺序语义。
      const rows = await addWorkoutSets(tx, userId, chunk.map(set => ({ workoutExerciseId: resolve(set.entryId, entryIds),
        ...set, completedAt: time(set.completedAt), supplement: set.supplement })), workouts);
      chunk.forEach((set, i) => { ids[String(set.localId)] = rows[i]!.id; });
    } else {
      const workoutId = resolve(op.workoutId, workoutIds);
      await markWorkoutFinished(tx, userId, workoutId, time(op.finishedAt)); workouts.add(workoutId);
    }
  }
  const result = { ids, workouts: await getWorkouts(tx, userId, [...workouts]) };
  if (Buffer.byteLength(JSON.stringify(result), 'utf8') > RECEIPT_MAX_BYTES) {
    throw new WorkoutError('本批训练回执超过4MiB，请减小批次；不会截断或部分保存', 400);
  }
  return result;
}

/** resolve引用原成功回执，不为每次核对再持久化整份快照；旧完整回执仍按原样返回。 */
export function syncResolutionReceipt(userId: number, key: string): ReceiptCodec<TrainingSyncResolution> {
  return {
    encode: value => value.status === 'saved' ? { syncReceiptKey: key } : value,
    decode: async (tx, value) => {
      if (value && typeof value === 'object' && 'syncReceiptKey' in value && value.syncReceiptKey === key) {
        const row = await tx.workoutMutation.findUnique({ where: { userId_key: { userId, key } } });
        const result = row ? await receiptValue(tx, userId, row) as TrainingSyncResult : undefined;
        if (!result?.ids || !Array.isArray(result.workouts)) throw new WorkoutError('原成功回执已过期，请核对当前训练；不会重新提交', 409);
        return { status: 'saved', result };
      }
      return value as TrainingSyncResolution;
    },
  };
}

export const isClosedSync = (value: unknown): value is { syncClosed: true } => !!value && typeof value === 'object' && (value as { syncClosed?: boolean }).syncClosed === true;
/** 调用方持用户锁。核对与关闭一次完成：迟到的原 POST 也不能在重建后再落库。 */
export async function resolveTrainingSync(tx: Prisma.TransactionClient, userId: number, key: string, operations: TrainingSyncOperation[]): Promise<TrainingSyncResolution> {
  const fingerprint = operationFingerprint('POST', '/api/workouts/sync', { operations });
  const old = await tx.workoutMutation.findUnique({ where: { userId_key: { userId, key } } });
  if (old) {
    if (old.fingerprint !== fingerprint) throw new WorkoutError('原批次内容不一致，已保留记录，请核对', 409);
    const value = await receiptValue(tx, userId, old);
    if (isClosedSync(value)) return { status: 'closed' };
    const result = value as TrainingSyncResult;
    if (!result?.ids || !Array.isArray(result.workouts)) throw new WorkoutError('原批次回执无法识别，请保留记录并核对', 409);
    return { status: 'saved', result };
  }
  await saveReceipt(tx, userId, key, fingerprint, { syncClosed: true });
  return { status: 'closed' };
}
