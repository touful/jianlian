import { CARDIO_TYPES, RECORD_TYPES, type RecordType, type CardioType, type ExerciseProfile, profileOf, profileError } from '@jiansheng/shared';
import type { Prisma } from '../../generated/prisma';
import { toExerciseDTO } from '../../serializers';
import { HttpError } from '../../plugins/error-handler';
import { visibleExerciseWhere } from './visibility';

/** 写函数统一接收事务客户端（由 routes 经 mutate 传入）；读函数仍可用根客户端 */
type Tx = Prisma.TransactionClient;

export class ExerciseError extends HttpError {}
function modeData(recordMode: RecordType = 'reps', cardioType: CardioType | null = null) {
  if (!RECORD_TYPES.includes(recordMode) || recordMode === 'cardio' && (!cardioType || !CARDIO_TYPES.includes(cardioType))
    || recordMode !== 'cardio' && cardioType !== null) throw new ExerciseError('动作记录方式与运动类型不匹配', 400);
  return { recordMode, cardioType };
}

export async function createExercise(
  db: Tx,
  userId: number,
  input: { name: string; category: string; equipment?: string; recordMode?: RecordType; cardioType?: CardioType | null } & Partial<ExerciseProfile>,
) {
  const trimmed = input.name.trim();
  // 同名冲突：系统动作或自己已有的动作（软删除的不算，允许重建）
  const exists = await db.exercise.findFirst({
    where: { name: trimmed, ...visibleExerciseWhere(userId) },
    select: { id: true },
  });
  if (exists) throw new ExerciseError('同名动作已存在', 409);
  const profile = profileOf({ loadType: input.recordMode === 'cardio' ? 'none' : input.recordMode === 'timed' ? 'bodyweight' : 'external', trainingPurpose: input.recordMode === 'cardio' ? 'cardio' : 'resistance', ...input });
  const error = profileError(profile, input.recordMode ?? 'reps'); if (error) throw new ExerciseError(error, 400);
  const created = await db.exercise.create({
    data: { name: trimmed, category: input.category, equipment: input.equipment ?? '其他', isSystem: false, userId, ...modeData(input.recordMode, input.cardioType), ...profile },
  });
  return toExerciseDTO(created);
}

/** 仅允许编辑自己的自定义动作；系统动作与他人动作一律 404 */
export async function getOwnedCustomExercise(db: Tx, userId: number, exerciseId: number) {
  const exercise = await db.exercise.findFirst({
    where: { id: exerciseId, userId, isSystem: false, deletedAt: null },
  });
  if (!exercise) throw new ExerciseError('动作不存在', 404);
  return exercise;
}

export async function updateExercise(
  db: Tx,
  userId: number,
  exerciseId: number,
  input: { name?: string; category?: string; equipment?: string; restSeconds?: number | null; recordMode?: RecordType; cardioType?: CardioType | null } & Partial<ExerciseProfile>,
) {
  // 名称/分类仅限自己的自定义动作；restSeconds 对所有可见动作开放（写用户独立设置表）
  if (input.name !== undefined || input.category !== undefined || input.equipment !== undefined || input.recordMode !== undefined || input.cardioType !== undefined || ['loadType','trainingPurpose','weightConvention','muscleTags','aliases'].some(k => Object.hasOwn(input,k))) {
    const owned = await getOwnedCustomExercise(db, userId, exerciseId);
    const data: { name?: string; category?: string; equipment?: string; recordMode?: string; cardioType?: string | null } & Partial<ExerciseProfile> = {};
    const profile = profileOf({ ...owned as unknown as ExerciseProfile, ...Object.fromEntries(['loadType','trainingPurpose','weightConvention','muscleTags','aliases'].filter(k => Object.hasOwn(input,k)).map(k => [k,input[k as keyof ExerciseProfile]])) });
    const error = profileError(profile, input.recordMode ?? owned.recordMode as RecordType); if (error) throw new ExerciseError(error, 400);
    Object.assign(data, profile);
    if (input.recordMode !== undefined || input.cardioType !== undefined) Object.assign(data,
      modeData(input.recordMode ?? owned.recordMode as RecordType, input.cardioType === undefined ? owned.cardioType as CardioType | null : input.cardioType));
    // 系统目录升级可能与旧自定义动作同名；保留名称时不阻断分类更新。
    // 真正改名仍执行原有冲突及归属检查，不合并或迁移历史 ID。
    if (input.name !== undefined && input.name.trim() !== owned.name) {
      const trimmed = input.name.trim();
      const exists = await db.exercise.findFirst({
        where: { name: trimmed, id: { not: exerciseId }, ...visibleExerciseWhere(userId) },
        select: { id: true },
      });
      if (exists) throw new ExerciseError('同名动作已存在', 409);
      data.name = trimmed;
    }
    if (input.category !== undefined) data.category = input.category;
    if (input.equipment !== undefined) data.equipment = input.equipment;
    await db.exercise.update({ where: { id: exerciseId }, data });
  }
  if (input.restSeconds !== undefined) {
    await setExerciseRest(db, userId, exerciseId, input.restSeconds);
  }
  const exercise = await db.exercise.findFirst({
    where: { id: exerciseId, ...visibleExerciseWhere(userId) },
  });
  if (!exercise) throw new ExerciseError('动作不存在', 404);
  const setting = await db.exerciseSetting.findUnique({
    where: { userId_exerciseId: { userId, exerciseId } },
  });
  return toExerciseDTO(exercise, setting?.restSeconds ?? null);
}

/** 设置/清除动作级组间休息覆盖（用户隔离：写 ExerciseSetting，不改共享动作行） */
export async function setExerciseRest(
  db: Tx,
  userId: number,
  exerciseId: number,
  restSeconds: number | null,
): Promise<void> {
  const exercise = await db.exercise.findFirst({
    where: { id: exerciseId, ...visibleExerciseWhere(userId) },
    select: { id: true },
  });
  if (!exercise) throw new ExerciseError('动作不存在', 404);
  if (restSeconds == null) {
    await db.exerciseSetting.deleteMany({ where: { userId, exerciseId } });
    return;
  }
  await db.exerciseSetting.upsert({
    where: { userId_exerciseId: { userId, exerciseId } },
    create: { userId, exerciseId, restSeconds },
    update: { restSeconds },
  });
}

/**
 * 删除自定义动作：有训练历史则软删除（保留历史记录展示），无历史直接物理删除。
 */
export async function deleteExercise(db: Tx, userId: number, exerciseId: number) {
  const exercise = await getOwnedCustomExercise(db, userId, exerciseId);
  const hasHistory = await db.workoutExercise.findFirst({
    where: { exerciseId },
    select: { id: true },
  });
  if (hasHistory) {
    await db.exercise.update({ where: { id: exercise.id }, data: { deletedAt: new Date() } });
    return { softDeleted: true };
  }
  await db.exercise.delete({ where: { id: exercise.id } });
  return { softDeleted: false };
}
