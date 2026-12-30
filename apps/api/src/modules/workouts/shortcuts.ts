import type { RecordValues } from '@jiansheng/shared';
import { latestWorkoutWithExerciseSql, performanceSetsSql } from '../record-values';
import { Prisma, type PrismaClient } from '../../generated/prisma';
import { isoTimestampSql } from '../sql-fragments';

// 统一写路径（用户行锁 + 事务 + 幂等回执）已抽至 modules/mutate.ts，由各模块路由共用。

export async function previousPerformances(db: PrismaClient, userId: number, entryIds: number[]) {
  type Performance = { startedAt: string; sets: RecordValues[] };
  const result: Record<string, Performance | null> = Object.fromEntries(entryIds.map(id => [String(id), null]));
  if (!entryIds.length) return result;
  // 一次数据库往返；相同动作和参照时间只查一次。不存在或非本人的条目保持 null。
  const rows = await db.$queryRaw<Array<{ entryId: number; startedAt: string | null; sets: Performance['sets'] | null }>>(Prisma.sql`
    WITH targets AS (
      SELECT e.id, e."exerciseId", w."startedAt"
      FROM "WorkoutExercise" e JOIN "Workout" w ON w.id = e."workoutId"
      WHERE w."userId" = ${userId} AND e.id IN (${Prisma.join(entryIds)})
    ), reference_targets AS (
      SELECT DISTINCT "exerciseId", "startedAt" FROM targets
    ), performances AS (
      SELECT r."exerciseId", r."startedAt" AS boundary, p."startedAt", performance_sets.sets
      FROM reference_targets r
      LEFT JOIN LATERAL (${latestWorkoutWithExerciseSql(userId, 'r."exerciseId"', 'r."startedAt"')}) p ON true
      LEFT JOIN LATERAL (${performanceSetsSql('p.id', 'r."exerciseId"')}) performance_sets ON true
    )
    SELECT t.id AS "entryId", ${isoTimestampSql(Prisma.sql`p."startedAt"`)} AS "startedAt", p.sets
    FROM targets t LEFT JOIN performances p ON p."exerciseId" = t."exerciseId" AND p.boundary = t."startedAt"
  `);
  for (const row of rows) if (row.startedAt && row.sets) result[String(row.entryId)] = { startedAt: row.startedAt, sets: row.sets };
  return result;
}
