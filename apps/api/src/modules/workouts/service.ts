import { Prisma } from '../../generated/prisma';
import type { WorkoutDTO, WorkoutExerciseDTO, WorkoutSetDTO, RecordValues } from '@jiansheng/shared';
import { toExerciseDTO } from '../../serializers';
import { HttpError } from '../../plugins/error-handler';
import { visibleExerciseWhere } from '../exercises/visibility';
import { recordInput, recordDto, recordSelect } from '../record-values';
import { readWorkoutRows } from '../training-details';
import { startedAtCursorWhere } from '../sql-fragments';

/** 同时接受根客户端及事务客户端，让多步新增在同一事务内复用。 */
type PrismaClient = Prisma.TransactionClient;

export class WorkoutError extends HttpError {}

type WorkoutRow = Awaited<ReturnType<typeof readWorkoutRows>>[number];

function toWorkoutSetDTO(set: {
  id: number;
  workoutExerciseId: number;
  weight: Prisma.Decimal | null;
  reps: number | null;
  [key: string]: unknown;
  setNumber: number;
  completedAt: Date;
}): WorkoutSetDTO {
  return {
    id: set.id,
    workoutExerciseId: set.workoutExerciseId,
    ...recordDto(set),
    setNumber: set.setNumber,
    completedAt: set.completedAt.toISOString(),
  };
}

function toEntryDTO(entry: WorkoutRow['exercises'][number]): WorkoutExerciseDTO {
  return {
    id: entry.id, workoutId: entry.workoutId, exerciseId: entry.exerciseId, order: entry.order,
    exercise: toExerciseDTO(entry.exercise), sets: entry.sets.map(toWorkoutSetDTO),
  };
}

function toWorkoutDTO(workout: WorkoutRow): WorkoutDTO {
  return {
    id: workout.id,
    startedAt: workout.startedAt.toISOString(),
    finishedAt: workout.finishedAt?.toISOString() ?? null,
    exercises: workout.exercises.map(toEntryDTO),
  };
}

export async function listWorkouts(
  db: PrismaClient,
  userId: number,
  range?: { from: Date; to: Date },
  page: { limit: number; cursor?: { startedAt: Date; id: number } } = { limit: 50 },
) {
  const rows = await db.workout.findMany({
    where: {
      userId,
      ...(range ? { startedAt: { gte: range.from, lt: range.to } } : {}),
      ...startedAtCursorWhere(page.cursor),
    },
    select: { id: true, startedAt: true },
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    take: page.limit + 1,
  });
  const items = rows.slice(0, page.limit);
  return { workouts: (await readWorkoutRows(db, userId, items.map(w => w.id))).map(toWorkoutDTO),
    nextCursor: rows.length > page.limit ? { startedAt: items.at(-1)!.startedAt.toISOString(), id: items.at(-1)!.id } : null };
}

/** 归属校验：非本人训练一律 404，不泄露存在性 */
export async function getWorkout(db: PrismaClient, userId: number, workoutId: number): Promise<WorkoutDTO> {
  return (await getWorkouts(db, userId, [workoutId]))[0]!;
}

/** 同步回执与列表共用整批明细预算，不为每场训练重新放宽上限。 */
export async function getWorkouts(db: PrismaClient, userId: number, workoutIds: number[]): Promise<WorkoutDTO[]> {
  return (await readWorkoutRows(db, userId, workoutIds)).map(toWorkoutDTO);
}

export async function createWorkout(db: PrismaClient, userId: number, startedAt?: Date): Promise<WorkoutDTO> {
  const row = await db.workout.create({ data: { userId, ...(startedAt ? { startedAt } : {}) },
    select: { id: true, startedAt: true, finishedAt: true } });
  return toWorkoutDTO({ ...row, exercises: [] });
}

export async function finishWorkout(db: PrismaClient, userId: number, workoutId: number, finishedAt?: Date): Promise<WorkoutDTO> {
  await markWorkoutFinished(db, userId, workoutId, finishedAt);
  return getWorkout(db, userId, workoutId);
}
export async function markWorkoutFinished(db: PrismaClient, userId: number, workoutId: number, finishedAt?: Date): Promise<void> {
  const row = await db.workout.findFirst({ where: { id: workoutId, userId }, select: { id: true, startedAt: true, finishedAt: true } });
  if (!row) throw new WorkoutError('训练记录不存在', 404);
  // 用户锁内保留第一次有效结束；另一个操作标识或迟到的请求不会改写训练时长。
  if (row.finishedAt) return;
  const candidate = finishedAt ?? new Date();
  const latest = await db.workoutSet.aggregate({ where: { workoutExercise: { workoutId } }, _max: { completedAt: true } });
  if (candidate < row.startedAt || (latest._max.completedAt && candidate < latest._max.completedAt)) throw new WorkoutError('结束时间早于训练记录，请校正设备时间', 409);
  await db.workout.update({
    where: { id: row.id },
    data: { finishedAt: candidate },
    select: { id: true },
  });
}

async function getOwnedWorkout(db: PrismaClient, userId: number, workoutId: number) {
  const row = await db.workout.findFirst({ where: { id: workoutId, userId }, select: { id: true, finishedAt: true } });
  if (!row) throw new WorkoutError('训练记录不存在', 404);
  return row;
}

/** 向训练添加动作：动作必须是系统动作或本人未删除的自定义动作 */
export async function addWorkoutExercise(
  db: PrismaClient,
  userId: number,
  workoutId: number,
  exerciseId: number,
): Promise<WorkoutExerciseDTO> {
  const workout = await getOwnedWorkout(db, userId, workoutId);
  if (workout.finishedAt) throw new WorkoutError('这次训练已结束，请开始新的训练再添加动作', 409);
  const exercise = await db.exercise.findFirst({
    where: { id: exerciseId, ...visibleExerciseWhere(userId) },
  });
  if (!exercise) throw new WorkoutError('动作不存在', 404);
  // 用当前最大序号递增而非 count+1：删除中间动作后 count 会回退，导致新序号与既有序号重复
  const latest = await db.workoutExercise.aggregate({ where: { workoutId }, _max: { order: true } });
  const created = await db.workoutExercise.create({
    data: { workoutId, exerciseId, order: (latest._max.order ?? 0) + 1 },
  });
  return toEntryDTO({ ...created, exercise, sets: [] });
}

/** 归属链校验：workoutExercise → workout.userId */
async function getOwnedWorkoutExercise(db: PrismaClient, userId: number, workoutExerciseId: number) {
  const row = await db.workoutExercise.findFirst({
    where: { id: workoutExerciseId, workout: { userId } },
    select: { id: true, workoutId: true },
  });
  if (!row) throw new WorkoutError('训练动作不存在', 404);
  return row;
}

export async function deleteWorkoutExercise(
  db: PrismaClient,
  userId: number,
  workoutExerciseId: number,
): Promise<void> {
  await getOwnedWorkoutExercise(db, userId, workoutExerciseId);
  // sets 通过 onDelete: Cascade 级联删除
  await db.workoutExercise.delete({ where: { id: workoutExerciseId } });
}

interface SetInput extends RecordValues { workoutExerciseId: number; completedAt?: Date; supplement: boolean }

/** 连续组共用归属、序号读取和批量插入；按 entryId+setNumber 映射 RETURNING，不依赖返回顺序。 */
export async function addWorkoutSets(db: PrismaClient, userId: number, inputs: SetInput[], touchedWorkouts?: Set<number>): Promise<WorkoutSetDTO[]> {
  if (!inputs.length) return [];
  const entryIds = [...new Set(inputs.map(input => input.workoutExerciseId))];
  const locked = await db.$queryRaw<Array<{ id: number; workoutId: number; startedAt: Date; finishedAt: Date | null; legacyRecordProfile: unknown }>>`
    SELECT we.id, we."workoutId", w."startedAt", w."finishedAt", e."legacyRecordProfile" FROM "WorkoutExercise" we
    JOIN "Workout" w ON w.id = we."workoutId" JOIN "Exercise" e ON e.id=we."exerciseId"
    WHERE we.id IN (${Prisma.join(entryIds)}) AND w."userId" = ${userId}
    ORDER BY we.id FOR UPDATE OF we`;
  if (locked.length !== entryIds.length) throw new WorkoutError('训练动作不存在', 404);
  const entries = new Map(locked.map(row => [row.id, row]));
  const completed = inputs.map(input => ({ ...input, completedAt: input.completedAt ?? new Date() }));
  for (const input of completed) {
    const entry = entries.get(input.workoutExerciseId)!;
    if (input.completedAt < entry.startedAt) throw new WorkoutError('组完成时间早于训练开始，请校正设备时间', 409);
    if (entry.finishedAt && !input.supplement) throw new WorkoutError('这次训练已结束，请明确开启补记', 409);
  }
  const latest = await db.workoutSet.groupBy({ by: ['workoutExerciseId'], where: { workoutExerciseId: { in: entryIds } }, _max: { setNumber: true } });
  const numbers = new Map(latest.map(row => [row.workoutExerciseId, row._max.setNumber ?? 0]));
  const data = completed.map(input => {
    const setNumber = (numbers.get(input.workoutExerciseId) ?? 0) + 1;
    numbers.set(input.workoutExerciseId, setNumber);
    return { workoutExerciseId: input.workoutExerciseId, ...recordInput(input, entries.get(input.workoutExerciseId)!.legacyRecordProfile), setNumber, completedAt: input.completedAt };
  });
  const created = await db.workoutSet.createManyAndReturn({ data,
    select: { id: true, workoutExerciseId: true, weight: true, reps: true, setNumber: true, completedAt: true, ...recordSelect } });
  const rows = new Map(created.map(row => [`${row.workoutExerciseId}:${row.setNumber}`, row]));
  for (const entry of locked) touchedWorkouts?.add(entry.workoutId);
  return data.map(input => toWorkoutSetDTO(rows.get(`${input.workoutExerciseId}:${input.setNumber}`)!));
}

async function getOwnedWorkoutSet(db: PrismaClient, userId: number, setId: number) {
  const row = await db.workoutSet.findFirst({
    where: { id: setId, workoutExercise: { workout: { userId } } },
  });
  if (!row) throw new WorkoutError('训练组不存在', 404);
  return row;
}

export async function updateWorkoutSet(
  db: PrismaClient,
  userId: number,
  setId: number,
  input: Partial<RecordValues>,
): Promise<WorkoutSetDTO> {
  const current = await getOwnedWorkoutSet(db, userId, setId);
  const previous = recordDto(current);
  if (input.recordType !== undefined && input.recordType !== previous.recordType) throw new WorkoutError('已保存记录不能切换类型，请按原类型编辑', 400);
  const data = recordInput({ ...previous, ...input });
  const updated = await db.workoutSet.update({ where: { id: setId }, data });
  return toWorkoutSetDTO(updated);
}

export async function deleteWorkoutSet(db: PrismaClient, userId: number, setId: number): Promise<void> {
  await getOwnedWorkoutSet(db, userId, setId);
  await db.workoutSet.delete({ where: { id: setId } });
}
