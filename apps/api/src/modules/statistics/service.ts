import { Prisma, type PrismaClient } from '../../generated/prisma';
import type { ExerciseStatDTO, StatPoint, TrainingOverviewDTO, ExerciseRecordsDTO, RecordValues } from '@jiansheng/shared';
import { toExerciseDTO } from '../../serializers';
import { STAT_RANGES, RECORD_STATISTICS_VERSION } from '@jiansheng/shared';
import { HttpError } from '../../plugins/error-handler';
import { visibleExerciseSql, visibleExerciseWhere } from '../exercises/visibility';
import { latestWorkoutWithExerciseSql, performanceSetsSql } from '../record-values';
import { DAY_MS, isIanaTimeZone, recentTrainingRange } from '../calendar-time';
import { trainingSummary, exerciseRecordPage } from '../training-analytics';
import { weightRecordSql, strengthRecordSql } from '../record-semantics';
import { cardioDistances } from '../record-progress';
import { readSnapshot } from '../read-snapshot';
import { aggregateNumber } from '../aggregate-number';
import { isoTimestampSql, localTimeSql } from '../sql-fragments';

export async function getTrainingOverview(db: PrismaClient, userId: number, days: number, timeZone: string): Promise<TrainingOverviewDTO> {
  if (!isIanaTimeZone(timeZone)) throw new StatError('请提供有效 IANA 时区', 400);
  const range = recentTrainingRange(days, timeZone);
  const result = await readSnapshot(db, tx => trainingSummary(tx, userId, range, false, 'day', 'completedAt'));
  const { trainingDays, workoutCount, setCount, volume } = result.totals;
  return { statisticsVersion: RECORD_STATISTICS_VERSION, fromDate: range.fromDate, toDate: range.toDate, timeZone, totals: { trainingDays, workoutCount, setCount, volume },
    days: result.periods.map(({ periodStart, workoutCount, setCount, volume }) => ({ date: periodStart, workoutCount, setCount, volume })),
    categories: result.categories, activity: result.activity };
}

export async function getExerciseRecords(db: PrismaClient, userId: number, afterId: number, limit: number): Promise<ExerciseRecordsDTO> {
  return readSnapshot(db, tx => exerciseRecordPage(tx, userId, afterId, limit));
}

export class StatError extends HttpError {}

interface StatRow {
  date: string;
  max_weight: Prisma.Decimal | null;
  max_reps: number | null;
  duration: bigint | null; distance: number | null; work_sets: bigint;
  volume: Prisma.Decimal;
  weight_workouts: { id: number; startedAt: string }[] | null;
  reps_workouts: { id: number; startedAt: string }[] | null;
  timed_workouts: { id: number; startedAt: string }[] | null;
  strength_workouts: { id: number; startedAt: string }[] | null;
  distance_workouts: { id: number; startedAt: string }[] | null;
}

/**
 * 单动作统计：按用户本地日期聚合最高重量 / 最佳单组次数 / 总容量。
 * 计算全部在数据库完成，避免把原始记录拉到应用层。
 */
export async function getExerciseStats(
  db: PrismaClient,
  userId: number,
  exerciseId: number,
  rangeKey: string,
  timeZone: string,
): Promise<ExerciseStatDTO> {
  if (!isIanaTimeZone(timeZone)) throw new StatError('请提供有效 IANA 时区，例如 Asia/Shanghai', 400);
  return readSnapshot(db, async tx => {
    const exercise = await tx.exercise.findFirst({
      where: { id: exerciseId, ...visibleExerciseWhere(userId) },
    });
    if (!exercise) throw new StatError('动作不存在', 404);

    const rangeDef = STAT_RANGES.find((r) => r.key === rangeKey);
    if (!rangeDef) throw new StatError('时间范围参数错误', 400);

    // 共用本地日历窗口；App 继续按组完成日归属，MCP 按训练开始日归属。
    const range = rangeDef.days ? recentTrainingRange(rangeDef.days, timeZone) : null;
    const from = range?.from ?? new Date(0);
    // Prisma DateTime 为 UTC naive timestamp，先标记 UTC，再应用该日期的真实时区规则。
    const localTime = localTimeSql(Prisma.sql`s."completedAt"`, timeZone);
    const startedIso = isoTimestampSql(Prisma.sql`w."startedAt"`);
    const rows = await tx.$queryRaw<StatRow[]>`
      SELECT
        to_char(${localTime}, 'YYYY-MM-DD') AS date,
        MAX(s."weight") FILTER(WHERE ${weightRecordSql}) AS max_weight,
        MAX(s."reps") FILTER(WHERE s."recordType"='reps') AS max_reps,
        COALESCE(SUM(s."weight" * s."reps") FILTER(WHERE ${weightRecordSql}),0) AS volume,
        SUM(s."durationSeconds") AS duration, CASE WHEN COUNT(DISTINCT s."cardioType")=1 THEN SUM(s."distanceMeters") ELSE NULL END AS distance,
        COUNT(*) FILTER(WHERE s."setRole"='work' AND ${strengthRecordSql}) AS work_sets,
        jsonb_agg(DISTINCT jsonb_build_object('id', w.id, 'startedAt', ${startedIso})) FILTER(WHERE ${weightRecordSql}) AS weight_workouts,
        jsonb_agg(DISTINCT jsonb_build_object('id', w.id, 'startedAt', ${startedIso})) FILTER(WHERE s."recordType"='reps') AS reps_workouts,
        jsonb_agg(DISTINCT jsonb_build_object('id', w.id, 'startedAt', ${startedIso})) FILTER(WHERE s."durationSeconds" IS NOT NULL) AS timed_workouts,
        jsonb_agg(DISTINCT jsonb_build_object('id', w.id, 'startedAt', ${startedIso})) FILTER(WHERE ${strengthRecordSql}) AS strength_workouts,
        jsonb_agg(DISTINCT jsonb_build_object('id', w.id, 'startedAt', ${startedIso})) FILTER(WHERE s."recordType"='cardio' AND s."distanceMeters" IS NOT NULL) AS distance_workouts
      FROM "WorkoutSet" s
      JOIN "WorkoutExercise" we ON we.id = s."workoutExerciseId"
      JOIN "Workout" w ON w.id = we."workoutId"
      WHERE w."userId" = ${userId}
        AND we."exerciseId" = ${exerciseId}
        AND s."completedAt" >= ${from}
        ${range ? Prisma.sql`AND s."completedAt" < ${range.to}` : Prisma.empty}
      GROUP BY 1
      ORDER BY 1
    `;

    const maxWeight: StatPoint[] = [];
    const maxReps: StatPoint[] = [];
    const volume: StatPoint[] = [];
    const durationSeconds: StatPoint[] = [], distanceMeters: StatPoint[] = [], workSets: StatPoint[] = [];
    for (const row of rows) {
      for (const sources of [row.weight_workouts, row.reps_workouts, row.timed_workouts, row.strength_workouts, row.distance_workouts]) sources?.sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id - b.id);
      if (row.max_weight !== null) maxWeight.push({ date: row.date, value: Number(row.max_weight), workouts: row.weight_workouts ?? [] });
      if (row.max_reps !== null) maxReps.push({ date: row.date, value: Number(row.max_reps), workouts: row.reps_workouts ?? [] });
      if (row.duration !== null) durationSeconds.push({ date: row.date, value: aggregateNumber(row.duration), workouts: row.timed_workouts ?? [] });
      if (row.distance !== null) distanceMeters.push({ date: row.date, value: Number(row.distance), workouts: row.distance_workouts ?? [] });
      if (row.strength_workouts) workSets.push({ date: row.date, value: Number(row.work_sets), workouts: row.strength_workouts });
      if (row.max_weight !== null) volume.push({ date: row.date, value: Number(row.volume), workouts: row.weight_workouts ?? [] });
    }

    const distances = await cardioDistances(tx, userId, exerciseId, range ?? { from: new Date(0), to: new Date(Date.now() + DAY_MS), timeZone }, 'completedAt');
    if (new Set(distances.map(row => row.cardioType)).size > 1) distanceMeters.length = 0;
    return {
      exercise: toExerciseDTO(exercise), cardioDistances: distances,
      metric: { maxWeight, maxReps, volume, durationSeconds, distanceMeters, workSets },
    };
  });
}

/** 同场多条目、多组各算一次。保留最近完成顺序，客户端按使用场景排序。 */
export async function getTrainedExercises(db: PrismaClient, userId: number) {
  const rows = await db.$queryRaw<Array<{ exerciseId: number; workoutCount: bigint; lastCompletedAt: Date; workoutId: number | null; startedAt: string | null; sets: RecordValues[] | null }>>`
      WITH trained AS (
        SELECT we."exerciseId", COUNT(DISTINCT w.id) AS "workoutCount", MAX(s."completedAt") AS "lastCompletedAt"
        FROM "WorkoutSet" s JOIN "WorkoutExercise" we ON we.id = s."workoutExerciseId"
        JOIN "Workout" w ON w.id = we."workoutId"
        JOIN "Exercise" e ON e.id = we."exerciseId"
        WHERE w."userId" = ${userId} AND ${visibleExerciseSql(userId)}
        GROUP BY we."exerciseId"
      )
      SELECT t."exerciseId", t."workoutCount", t."lastCompletedAt", p.id AS "workoutId",
        ${isoTimestampSql(Prisma.sql`p."startedAt"`)} AS "startedAt", performance_sets.sets
      FROM trained t
      LEFT JOIN LATERAL (${latestWorkoutWithExerciseSql(userId, 't."exerciseId"')}) p ON true
      LEFT JOIN LATERAL (${performanceSetsSql('p.id', 't."exerciseId"')}) performance_sets ON true
      ORDER BY t."lastCompletedAt" DESC, t."exerciseId" ASC
    `;
  return { exercises: rows.map(row => ({
    exerciseId: row.exerciseId, workoutCount: aggregateNumber(row.workoutCount), lastCompletedAt: row.lastCompletedAt.toISOString(),
    latest: row.workoutId && row.startedAt && row.sets ? { workoutId: row.workoutId, startedAt: row.startedAt, sets: row.sets } : null,
  })) };
}
