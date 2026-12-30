import { Prisma, type PrismaClient } from '../../generated/prisma';
import { weightRecordSql, strengthRecordSql } from '../record-semantics';
import { aggregateNumber } from '../aggregate-number';
import { cardioDistances } from '../record-progress';
import { recordDto, recordSelect } from '../record-values';
import { HttpError } from '../../plugins/error-handler';
import { visibleExerciseWhere } from '../exercises/visibility';
import { localTrainingDate, type TrainingRange } from '../calendar-time';
import { readSnapshot } from '../read-snapshot';
import { readWorkoutRows, MAX_MCP_SETS, MAX_DETAIL_ENTRIES } from '../training-details';
import { finishedOnlySql, localTimeSql, startedAtCursorWhere } from '../sql-fragments';

type ReadDb = Prisma.TransactionClient;
export interface TrainingFilters { finishedOnly: boolean; hasSetsOnly: boolean }

/** 索引过滤先于日期转换；所有 MCP 区间查询复用同一归属和完成状态谓词。 */
export function trainingWhere(userId: number, range: TrainingRange, filters: TrainingFilters): Prisma.WorkoutWhereInput {
  return { userId, startedAt: { gte: range.from, lt: range.to },
    ...(filters.finishedOnly ? { finishedAt: { not: null } } : {}),
    ...(filters.hasSetsOnly ? { exercises: { some: { sets: { some: {} } } } } : {}) };
}
function scope(userId: number, range: TrainingRange, finishedOnly: boolean) {
  return Prisma.sql`w."userId" = ${userId} AND w."startedAt" >= ${range.from} AND w."startedAt" < ${range.to}
    ${finishedOnlySql(finishedOnly)}`;
}
function localDate(timeZone: string) {
  return Prisma.sql`(${localTimeSql(Prisma.sql`w."startedAt"`, timeZone)})::date`;
}
export const exerciseSelect = { id: true, name: true, category: true, recordMode: true, cardioType: true, equipment: true, muscleTags: true, aliases: true, loadType: true, trainingPurpose: true, weightConvention: true } as const;

/** 一页训练一次聚合，不查询逐组记录，不按动作发 N 次查询。 */
export async function entryTotals(db: ReadDb, userId: number, workoutIds: number[]) {
  if (!workoutIds.length) return new Map<number, { setCount: number; volume: number; durationSeconds: number; cardioCount: number; workSets: number }>();
  const rows = await db.$queryRaw<Array<{ entryId: number; setCount: bigint; volume: Prisma.Decimal; durationSeconds: bigint; cardioCount: number; workSets: number }>>`
    SELECT we.id AS "entryId", COUNT(*) FILTER(WHERE ${strengthRecordSql}) AS "setCount",
      COALESCE(SUM(s.weight * s.reps) FILTER(WHERE ${weightRecordSql}),0) AS volume,
      COALESCE(SUM(s."durationSeconds"),0) AS "durationSeconds", COUNT(*) FILTER(WHERE s."recordType"='cardio')::int AS "cardioCount", COUNT(*) FILTER(WHERE s."setRole"='work' AND ${strengthRecordSql})::int AS "workSets"
    FROM "Workout" w JOIN "WorkoutExercise" we ON we."workoutId" = w.id
    JOIN "WorkoutSet" s ON s."workoutExerciseId" = we.id
    WHERE w."userId" = ${userId} AND w.id IN (${Prisma.join(workoutIds)}) GROUP BY we.id`;
  return new Map(rows.map(row => [row.entryId, { setCount: Number(row.setCount), volume: Number(row.volume), durationSeconds: aggregateNumber(row.durationSeconds), cardioCount: row.cardioCount, workSets: row.workSets }]));
}

/** 同一只读快照中限量取组，超限直接报错；不会先读取全部组或静默截断。 */
export async function readTrainingDetails(db: PrismaClient, userId: number, workoutIds: number[], includeSetMetadata: boolean) {
  if (!workoutIds.length) return [];
  return readSnapshot(db, tx => readTrainingDetailsInSnapshot(tx, userId, workoutIds, includeSetMetadata));
}

/** 供按日工具将日期筛选、明细和当天安排放在同一个快照里读取。 */
export async function readTrainingDetailsInSnapshot(tx: ReadDb, userId: number, workoutIds: number[], includeSetMetadata: boolean) {
  if (!workoutIds.length) return [];
  const rows = await readWorkoutRows(tx, userId, workoutIds, MAX_MCP_SETS);
  return rows.map(w => {
    return { id: w.id, startedAt: w.startedAt.toISOString(), finishedAt: w.finishedAt?.toISOString() ?? null,
      exercises: w.exercises.map(e => ({ exerciseId: e.exerciseId, name: e.exercise.name, category: e.exercise.category,
        ...(includeSetMetadata ? { entryId: e.id } : {}),
        sets: e.sets.map(s => ({ setNumber: s.setNumber, ...recordDto(s),
          ...(includeSetMetadata ? { id: s.id, completedAt: s.completedAt.toISOString() } : {}) })) })) };
  });
}

export async function exerciseProgress(db: ReadDb, userId: number, exerciseId: number, range: TrainingRange, finishedOnly: boolean) {
  const exercise = await db.exercise.findFirst({ where: { id: exerciseId, ...visibleExerciseWhere(userId) }, select: exerciseSelect });
  if (!exercise) throw new HttpError('动作不存在', 404);
  const rows = await db.$queryRaw<Array<{ date: string; maxWeight: Prisma.Decimal | null; maxReps: number | null; durationSeconds: bigint | null; distanceMeters: number | null; workSets: number;
    volume: Prisma.Decimal; setCount: bigint; workoutIds: number[] }>>`
    SELECT to_char(${localDate(range.timeZone)}, 'YYYY-MM-DD') AS date,
      MAX(s.weight) FILTER(WHERE ${weightRecordSql}) AS "maxWeight", MAX(s.reps) FILTER(WHERE s."recordType"='reps') AS "maxReps",
      COALESCE(SUM(s.weight * s.reps) FILTER(WHERE ${weightRecordSql}),0) AS volume,
      SUM(s."durationSeconds") AS "durationSeconds", CASE WHEN COUNT(DISTINCT s."cardioType")=1 THEN SUM(s."distanceMeters") ELSE NULL END AS "distanceMeters", COUNT(*) FILTER(WHERE s."setRole"='work' AND ${strengthRecordSql})::int AS "workSets",
      COUNT(*) FILTER(WHERE ${strengthRecordSql}) AS "setCount", array_agg(DISTINCT w.id ORDER BY w.id) AS "workoutIds"
    FROM "Workout" w JOIN "WorkoutExercise" we ON we."workoutId" = w.id
    JOIN "WorkoutSet" s ON s."workoutExerciseId" = we.id
    WHERE ${scope(userId, range, finishedOnly)} AND we."exerciseId" = ${exerciseId}
    GROUP BY 1 ORDER BY 1`;
  const distances = await cardioDistances(db, userId, exerciseId, range, 'startedAt', finishedOnly);
  if (new Set(distances.map(row => row.cardioType)).size > 1) for (const row of rows) row.distanceMeters = null;
  return { exercise, cardioDistances: distances, days: rows.map(row => ({ ...row, durationSeconds: row.durationSeconds === null ? null : aggregateNumber(row.durationSeconds), maxWeight: row.maxWeight === null ? null : Number(row.maxWeight), volume: Number(row.volume), setCount: Number(row.setCount) })) };
}

/** 单动作最近N次训练的逐组记录；只读该动作的条目，按开始时间/ID倒序分页，超限报错不截断。 */
export async function exerciseHistory(db: ReadDb, userId: number, args: { exerciseId: number; timeZone: string; limit: number;
  cursor?: { startedAt: string; id: number }; finishedOnly: boolean; includeSetMetadata: boolean }) {
  const exercise = await db.exercise.findFirst({ where: { id: args.exerciseId, ...visibleExerciseWhere(userId) }, select: exerciseSelect });
  if (!exercise) throw new HttpError('动作不存在', 404);
  const cursor = args.cursor;
  const rows = await db.workout.findMany({ where: { userId, ...(args.finishedOnly ? { finishedAt: { not: null } } : {}),
    exercises: { some: { exerciseId: args.exerciseId, sets: { some: {} } } },
    ...startedAtCursorWhere(cursor) },
  orderBy: [{ startedAt: 'desc' }, { id: 'desc' }], take: args.limit + 1, select: { id: true, startedAt: true, finishedAt: true } });
  const items = rows.slice(0, args.limit);
  const entries = items.length ? await db.workoutExercise.findMany({ where: { workoutId: { in: items.map(w => w.id) }, exerciseId: args.exerciseId, workout: { userId } },
    orderBy: [{ workoutId: 'asc' }, { order: 'asc' }, { id: 'asc' }], take: MAX_DETAIL_ENTRIES + 1, select: { id: true, workoutId: true } }) : [];
  if (entries.length > MAX_DETAIL_ENTRIES) throw new HttpError(`本页超过 ${MAX_DETAIL_ENTRIES} 个动作条目，请减小limit；不会截断记录`, 400);
  const sets = entries.length ? await db.workoutSet.findMany({ where: { workoutExerciseId: { in: entries.map(e => e.id) } },
    select: { id: true, workoutExerciseId: true, setNumber: true, weight: true, reps: true, completedAt: true, ...recordSelect },
    orderBy: [{ workoutExerciseId: 'asc' }, { setNumber: 'asc' }, { id: 'asc' }], take: MAX_MCP_SETS + 1 }) : [];
  if (sets.length > MAX_MCP_SETS) throw new HttpError(`本页超过 ${MAX_MCP_SETS} 组，请减小limit；不会截断记录`, 400);
  const byEntry = new Map<number, typeof sets>();
  for (const set of sets) byEntry.set(set.workoutExerciseId, [...byEntry.get(set.workoutExerciseId) ?? [], set]);
  return { exercise, timeZone: args.timeZone,
    sessions: items.map(w => ({ workoutId: w.id, date: localTrainingDate(w.startedAt, args.timeZone), startedAt: w.startedAt.toISOString(), finishedAt: w.finishedAt?.toISOString() ?? null,
      sets: entries.filter(e => e.workoutId === w.id).flatMap(e => (byEntry.get(e.id) ?? []).map(s => ({ setNumber: s.setNumber, ...recordDto(s),
        ...(args.includeSetMetadata ? { entryId: e.id, id: s.id, completedAt: s.completedAt.toISOString() } : {}) }))) })),
    nextCursor: rows.length > args.limit ? { startedAt: items.at(-1)!.startedAt.toISOString(), id: items.at(-1)!.id } : null };
}
