import { Prisma } from '../generated/prisma';
import type { TrainingRange } from './calendar-time';
import { strengthRecordSql, weightRecordSql } from './record-semantics';
import { activitySummary } from './activity-summary';
import { visibleExerciseWhere } from './exercises/visibility';
import { dateColumnSql, finishedOnlySql, localTimeSql } from './sql-fragments';

type ReadDb = Prisma.TransactionClient;
export interface SummaryCounts { trainingDays: number; workoutCount: number; setCount: number; volume: number }
export interface TrainingSummary {
  totals: SummaryCounts & { unfinishedWorkoutCount: number; finishedWorkoutCount: number; finishedDurationSeconds: number };
  periods: Array<SummaryCounts & { periodStart: string }>;
  categories: Array<{ category: string; setCount: number; volume: number }>;
}

/** 共用有界聚合；App 按组完成日，MCP 保持开始日。跨日同一次训练在总数和时长中只计一次。 */
export async function trainingSummary(db: ReadDb, userId: number, range: TrainingRange, finishedOnly: boolean,
  groupBy: 'day' | 'week', dateBy: 'startedAt' | 'completedAt' = 'startedAt') {
  const time = dateColumnSql(dateBy);
  const day = Prisma.sql`(${localTimeSql(time, range.timeZone)})::date`;
  const period = groupBy === 'week' ? Prisma.sql`date_trunc('week', day)::date` : Prisma.sql`day`;
  const [row] = await db.$queryRaw<TrainingSummary[]>`
    WITH selected AS MATERIALIZED (
      SELECT w.id, w."startedAt", w."finishedAt", ${day} AS day, e.category, CASE WHEN ${weightRecordSql} THEN s.weight ELSE NULL END AS weight,
        CASE WHEN ${weightRecordSql} THEN s.reps ELSE NULL END AS reps, (${strengthRecordSql}) AS strength
      FROM "Workout" w JOIN "WorkoutExercise" we ON we."workoutId" = w.id
      JOIN "WorkoutSet" s ON s."workoutExerciseId" = we.id JOIN "Exercise" e ON e.id = we."exerciseId"
      WHERE w."userId" = ${userId} AND ${time} >= ${range.from} AND ${time} < ${range.to}
        ${finishedOnlySql(finishedOnly)}
    ), per_day AS (
      SELECT id, day, COUNT(*) FILTER(WHERE strength) AS sets, COALESCE(SUM(weight * reps),0) AS volume FROM selected GROUP BY id, day
    ), workouts AS (
      SELECT DISTINCT id, "startedAt", "finishedAt" FROM selected
    ), periods AS (
      SELECT ${period} AS period, COUNT(DISTINCT day) AS days, COUNT(DISTINCT id) AS workouts,
        SUM(sets) AS sets, SUM(volume) AS volume FROM per_day GROUP BY 1
    ), categories AS (
      SELECT category, COUNT(*) FILTER(WHERE strength) AS sets, COALESCE(SUM(weight * reps),0) AS volume FROM selected GROUP BY category
    )
    SELECT jsonb_build_object(
      'trainingDays', (SELECT COUNT(DISTINCT day) FROM per_day),
      'workoutCount', (SELECT COUNT(*) FROM workouts),
      'setCount', (SELECT COUNT(*) FROM selected WHERE strength),
      'volume', (SELECT COALESCE(SUM(weight * reps), 0) FROM selected),
      'unfinishedWorkoutCount', (SELECT COUNT(*) FROM workouts WHERE "finishedAt" IS NULL),
      'finishedWorkoutCount', (SELECT COUNT(*) FROM workouts WHERE "finishedAt" IS NOT NULL),
      'finishedDurationSeconds', (SELECT COALESCE(SUM(GREATEST(0, EXTRACT(EPOCH FROM ("finishedAt" - "startedAt")))), 0)
        FROM workouts WHERE "finishedAt" IS NOT NULL)) AS totals,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('periodStart', to_char(period, 'YYYY-MM-DD'),
        'trainingDays', days, 'workoutCount', workouts, 'setCount', sets, 'volume', volume) ORDER BY period) FROM periods), '[]'::jsonb) AS periods,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('category', category, 'setCount', sets, 'volume', volume)
        ORDER BY category) FROM categories), '[]'::jsonb) AS categories`;
  return { ...row!, activity: await activitySummary(db, userId, range, dateBy, finishedOnly) };
}

/** REST/MCP共用动作纪录分页，仅由调用方添加各自来源说明。调用方持有读取快照。 */
export async function exerciseRecordPage(db: ReadDb, userId: number, afterId: number, limit: number,
  filter: { exerciseIds?: number[]; category?: string } = {}) {
  const rows = await db.exercise.findMany({ where: { ...visibleExerciseWhere(userId),
    id: { gt: afterId, ...(filter.exerciseIds ? { in: filter.exerciseIds } : {}) },
    ...(filter.category ? { category: filter.category } : {}),
    workoutExercises: { some: { workout: { userId }, sets: { some: { recordType: 'reps', trainingPurpose: 'resistance', loadType: { in: ['external', 'added'] }, weight: { not: null } } } } } },
    select: { id: true, name: true, category: true }, orderBy: { id: 'asc' }, take: limit + 1 });
  const items = rows.slice(0, limit), records = await exerciseRecords(db, userId, items.map(e => e.id));
  return { records: items.filter(e => records.has(e.id)).map(exercise => ({ exercise, maxRecordedWeight: records.get(exercise.id)! })),
    nextCursor: rows.length > limit ? items.at(-1)!.id : null };
}

/** 最大重量和次数来自同组；先选至多 50 个本人动作后批量查，不按动作循环查询。 */
export async function exerciseRecords(db: ReadDb, userId: number, exerciseIds: number[]) {
  if (!exerciseIds.length) return new Map<number, { loadType: 'external' | 'added'; weightConvention: import('@jiansheng/shared').WeightConvention | null; weight: number; reps: number; workoutId: number; setId: number; startedAt: string }>();
  const rows = await db.$queryRaw<Array<{ exerciseId: number; weight: Prisma.Decimal; loadType: 'external' | 'added'; weightConvention: import('@jiansheng/shared').WeightConvention | null; reps: number; workoutId: number; setId: number; startedAt: Date }>>`
    SELECT DISTINCT ON (we."exerciseId") we."exerciseId", s."loadType", s."weightConvention", s.weight, s.reps, w.id AS "workoutId", s.id AS "setId", w."startedAt"
    FROM "Workout" w JOIN "WorkoutExercise" we ON we."workoutId" = w.id
    JOIN "WorkoutSet" s ON s."workoutExerciseId" = we.id
    WHERE w."userId" = ${userId} AND (${weightRecordSql}) AND we."exerciseId" IN (${Prisma.join(exerciseIds)})
    ORDER BY we."exerciseId", s.weight DESC, s.reps DESC, w."startedAt" DESC, w.id DESC, s.id DESC`;
  return new Map(rows.map(row => [row.exerciseId, { loadType: row.loadType, weightConvention: row.weightConvention, weight: Number(row.weight), reps: row.reps, workoutId: row.workoutId,
    setId: row.setId, startedAt: row.startedAt.toISOString() }]));
}
