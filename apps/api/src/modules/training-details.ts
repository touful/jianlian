import type { Prisma } from '../generated/prisma';
import { recordSelect } from './record-values';
import { HttpError } from '../plugins/error-handler';

export const MAX_DETAIL_ENTRIES = 2000;
export const MAX_DETAIL_SETS = 10000;
export const MAX_MCP_SETS = 2000;

/** 在同一事务内有界读取，不先加载全部嵌套行再检查大小。REST 和 MCP 共用归属及排序。 */
export async function readWorkoutRows(db: Prisma.TransactionClient, userId: number, workoutIds: number[], maxSets = MAX_DETAIL_SETS) {
  if (!workoutIds.length) return [];
  const workouts = await db.workout.findMany({ where: { userId, id: { in: workoutIds } },
    select: { id: true, startedAt: true, finishedAt: true } });
  if (workouts.length !== workoutIds.length) throw new HttpError('训练记录不存在，请重新查询列表', 404);
  const entries = await db.workoutExercise.findMany({
    where: { workoutId: { in: workoutIds }, workout: { userId } },
    orderBy: [{ workoutId: 'asc' }, { order: 'asc' }, { id: 'asc' }], take: MAX_DETAIL_ENTRIES + 1,
    select: { id: true, workoutId: true, exerciseId: true, order: true, exercise: {
      select: { id: true, name: true, category: true, equipment: true, muscleTags: true, aliases: true, loadType: true, trainingPurpose: true, weightConvention: true, recordMode: true, cardioType: true, isSystem: true, createdAt: true, updatedAt: true },
    } },
  });
  if (entries.length > MAX_DETAIL_ENTRIES) throw new HttpError(`本页训练超过 ${MAX_DETAIL_ENTRIES} 个动作条目，请缩小查询范围；不会截断记录`, 400);
  const sets = await db.workoutSet.findMany({
    where: { workoutExercise: { workoutId: { in: workoutIds }, workout: { userId } } },
    select: { id: true, workoutExerciseId: true, setNumber: true, weight: true, reps: true, completedAt: true, ...recordSelect },
    orderBy: [{ workoutExerciseId: 'asc' }, { setNumber: 'asc' }, { id: 'asc' }], take: maxSets + 1,
  });
  if (sets.length > maxSets) throw new HttpError(`本页训练超过 ${maxSets} 组，请减小分页数量；不会截断记录`, 400);
  const byEntry = new Map<number, typeof sets>();
  for (const set of sets) {
    const rows = byEntry.get(set.workoutExerciseId) ?? [];
    rows.push(set); byEntry.set(set.workoutExerciseId, rows);
  }
  const byWorkout = new Map<number, Array<(typeof entries)[number] & { sets: typeof sets }>>();
  for (const entry of entries) {
    const rows = byWorkout.get(entry.workoutId) ?? [];
    rows.push({ ...entry, sets: byEntry.get(entry.id) ?? [] }); byWorkout.set(entry.workoutId, rows);
  }
  const byId = new Map(workouts.map(row => [row.id, row]));
  return workoutIds.map(id => ({ ...byId.get(id)!, exercises: byWorkout.get(id) ?? [] }));
}
