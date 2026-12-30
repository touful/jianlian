import { Prisma } from '../generated/prisma';
import type { CardioType } from '@jiansheng/shared';
import type { TrainingRange } from './calendar-time';
import { dateColumnSql, finishedOnlySql, localTimeSql } from './sql-fragments';
/** 单动作也可历史上使用过不同项目；距离按实际快照类型分开返回。 */
export function cardioDistances(db: Prisma.TransactionClient, userId: number, exerciseId: number, range: Pick<TrainingRange, 'from' | 'to' | 'timeZone'>,
  dateBy: 'startedAt' | 'completedAt', finishedOnly = false) {
  const time = dateColumnSql(dateBy);
  return db.$queryRaw<Array<{ date: string; cardioType: CardioType; value: number; workoutIds: number[] }>>`
    SELECT to_char(${localTimeSql(time, range.timeZone)}, 'YYYY-MM-DD') AS date,
      s."cardioType", SUM(s."distanceMeters") AS value, array_agg(DISTINCT w.id ORDER BY w.id) AS "workoutIds"
    FROM "WorkoutSet" s JOIN "WorkoutExercise" e ON e.id=s."workoutExerciseId" JOIN "Workout" w ON w.id=e."workoutId"
    WHERE w."userId"=${userId} AND e."exerciseId"=${exerciseId} AND s."recordType"='cardio'
      AND s."distanceMeters" IS NOT NULL AND ${time}>=${range.from} AND ${time}<${range.to}
      ${finishedOnlySql(finishedOnly)}
    GROUP BY 1, s."cardioType" ORDER BY 1, s."cardioType"`;
}
