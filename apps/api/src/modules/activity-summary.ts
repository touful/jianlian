import { Prisma } from '../generated/prisma';
import type { ActivitySummary } from '@jiansheng/shared';
import type { TrainingRange } from './calendar-time';
import { aggregateNumber } from './aggregate-number';
import { dateColumnSql, finishedOnlySql } from './sql-fragments';

/** 与总训练按同一范围选择；距离始终按运动类型分组，不合计不同项目。 */
export async function activitySummary(db: Prisma.TransactionClient, userId: number, range: TrainingRange,
  dateBy: 'startedAt' | 'completedAt', finishedOnly = false): Promise<ActivitySummary> {
  const time = dateColumnSql(dateBy);
  type Row = Omit<ActivitySummary, 'staticSeconds' | 'mobilitySeconds' | 'balanceSeconds' | 'cardioSeconds'> & {
    staticSeconds: bigint; mobilitySeconds: bigint; balanceSeconds: bigint; cardioSeconds: bigint;
  };
  const [row] = await db.$queryRaw<Row[]>`
    WITH selected AS (
      SELECT s.* FROM "WorkoutSet" s JOIN "WorkoutExercise" e ON e.id=s."workoutExerciseId"
      JOIN "Workout" w ON w.id=e."workoutId" WHERE w."userId"=${userId} AND ${time}>=${range.from} AND ${time}<${range.to}
      ${finishedOnlySql(finishedOnly)}
    ) SELECT COUNT(*) FILTER(WHERE "recordType"='reps' AND "trainingPurpose"='resistance')::int AS "repsSets",
      COUNT(*) FILTER(WHERE "recordType"='timed' AND "trainingPurpose"='resistance')::int AS "timedSets",
      COUNT(*) FILTER(WHERE "setRole"='work' AND "trainingPurpose"='resistance' AND "recordType"<>'cardio')::int AS "workSets", COUNT(*) FILTER(WHERE "setRole"='warmup' AND "trainingPurpose"='resistance' AND "recordType"<>'cardio')::int AS "warmupSets",
      COUNT(*) FILTER(WHERE "recordType"<>'cardio' AND "trainingPurpose"='resistance' AND "setRole" IS NULL)::int AS "unmarkedSets",
      COALESCE(SUM("durationSeconds") FILTER(WHERE "recordType"='timed' AND "trainingPurpose"='resistance'),0) AS "staticSeconds",
      COALESCE(SUM("durationSeconds") FILTER(WHERE "trainingPurpose"='mobility'),0) AS "mobilitySeconds",
      COALESCE(SUM("durationSeconds") FILTER(WHERE "trainingPurpose"='balance'),0) AS "balanceSeconds",
      COUNT(*) FILTER(WHERE "trainingPurpose" IS NULL OR "trainingPurpose"='unknown')::int AS "unknownPurposeCount",
      COUNT(*) FILTER(WHERE "recordType"='cardio')::int AS "cardioCount",
      COALESCE(SUM("durationSeconds") FILTER(WHERE "recordType"='cardio'),0) AS "cardioSeconds",
      COALESCE((SELECT jsonb_agg(x ORDER BY type) FROM (SELECT "cardioType" AS type, COUNT(*)::int AS count,
        SUM("durationSeconds") AS "durationSeconds", SUM("distanceMeters") AS "distanceMeters"
        FROM selected WHERE "recordType"='cardio' GROUP BY "cardioType") x),'[]'::jsonb) AS cardio FROM selected`;
  return { ...row!, staticSeconds: aggregateNumber(row!.staticSeconds), mobilitySeconds: aggregateNumber(row!.mobilitySeconds),
    balanceSeconds: aggregateNumber(row!.balanceSeconds), cardioSeconds: aggregateNumber(row!.cardioSeconds),
    cardio: row!.cardio.map(item => ({ ...item, durationSeconds: aggregateNumber(item.durationSeconds) })) };

}
