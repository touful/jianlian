import { weightRecordSql } from '../record-semantics';
import { aggregateNumber } from '../aggregate-number';
import { Prisma } from '../../generated/prisma';
type PrismaClient = Prisma.TransactionClient;

/**
 * 批量计算各历史训练之前三次的最大重量均值；不传输历史逐组数据，不按动作发请求。
 *
 * 先按“训练×动作”聚合（重复条目合并），空组保留为目标但不计入历史样本。
 * 时间窗口统计不早于目标的有效训练数（包含全部同时间 peers），再按稳定序号
 * 等值连接其后的三条有效样本。每个目标至多展开三行，避免目标×全历史的范围连接。
 * 聚合及窗口排序随相关历史增长，不为每个目标重新扫描全部历史。
 */
export async function previousMaxAverages(db: PrismaClient, userId: number, workoutIds: number[]) {
  if (!workoutIds.length) return new Map<string, number | null>();
  const rows = await db.$queryRaw<Array<{ workoutId: number; exerciseId: number; average: Prisma.Decimal | null }>>(Prisma.sql`
    WITH targets AS (
      SELECT DISTINCT w.id, w."startedAt", e."exerciseId"
      FROM "Workout" w JOIN "WorkoutExercise" e ON e."workoutId" = w.id
      WHERE w."userId" = ${userId} AND w.id IN (${Prisma.join(workoutIds)})
    ), per_workout AS (
      SELECT w.id, w."startedAt", e."exerciseId", MAX(s.weight) FILTER(WHERE ${weightRecordSql}) AS maximum
      FROM "Workout" w
      JOIN "WorkoutExercise" e ON e."workoutId" = w.id
      LEFT JOIN "WorkoutSet" s ON s."workoutExerciseId" = e.id
      WHERE w."userId" = ${userId}
        AND e."exerciseId" IN (SELECT "exerciseId" FROM targets)
        AND w."startedAt" <= (SELECT MAX("startedAt") FROM targets)
      GROUP BY w.id, w."startedAt", e."exerciseId"
    ),
    boundaries AS (
      SELECT id, "exerciseId", COUNT(maximum) OVER (
        PARTITION BY "exerciseId" ORDER BY "startedAt" DESC
        RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
      ) AS boundary
      FROM per_workout
    ), samples AS (
      SELECT "exerciseId", maximum,
        ROW_NUMBER() OVER (PARTITION BY "exerciseId" ORDER BY "startedAt" DESC, id DESC) AS rn
      FROM per_workout WHERE maximum IS NOT NULL
    )
    SELECT t.id AS "workoutId", t."exerciseId", AVG(s.maximum) AS average
    FROM targets t
    JOIN boundaries b ON b.id = t.id AND b."exerciseId" = t."exerciseId"
    CROSS JOIN generate_series(1, 3) AS offsets(n)
    LEFT JOIN samples s ON s."exerciseId" = t."exerciseId" AND s.rn = b.boundary + offsets.n
    GROUP BY t.id, t."exerciseId"
  `);
  // 保留数据库精度；仅在界面输出时保留一位小数，避免二次舍入。
  return new Map(rows.map(row => [`${row.workoutId}:${row.exerciseId}`, row.average === null ? null : Number(row.average)]));
}

export interface CurrentExerciseSummary {
  setCount: number;
  maxWeight: number | null;
  durationSeconds: number;
  cardioCount: number;
}

/** 批量聚合目标月份训练中的动作组数和最高重量，不返回逐组数据。 */
export async function currentExerciseSummaries(
  db: PrismaClient,
  userId: number,
  workoutIds: number[],
) {
  if (!workoutIds.length) return new Map<number, CurrentExerciseSummary>();
  const rows = await db.$queryRaw<Array<{ entryId: number; setCount: number; maxWeight: Prisma.Decimal | null; durationSeconds: bigint; cardioCount: number }>>`
    SELECT e.id AS "entryId", COUNT(*) FILTER(WHERE s."recordType"<>'cardio')::int AS "setCount",
      MAX(s.weight) FILTER(WHERE ${weightRecordSql}) AS "maxWeight", COALESCE(SUM(s."durationSeconds"),0) AS "durationSeconds",
      COUNT(*) FILTER(WHERE s."recordType"='cardio')::int AS "cardioCount"
    FROM "WorkoutSet" s JOIN "WorkoutExercise" e ON e.id=s."workoutExerciseId" JOIN "Workout" w ON w.id=e."workoutId"
    WHERE w."userId"=${userId} AND w.id IN (${Prisma.join(workoutIds)}) GROUP BY e.id`;
  return new Map(rows.map(row => [row.entryId, { setCount: row.setCount, maxWeight: row.maxWeight === null ? null : Number(row.maxWeight), durationSeconds: aggregateNumber(row.durationSeconds), cardioCount: row.cardioCount }]));
}
