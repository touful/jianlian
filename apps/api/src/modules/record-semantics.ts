import { Prisma } from '../generated/prisma';

/** 统计只依赖当次记录快照，永不连接当前动作配置重解释历史。SQL别名统一为s。 */
export const strengthRecordSql = Prisma.sql`s."recordType"<>'cardio' AND s."trainingPurpose"='resistance'`;
export const weightRecordSql = Prisma.sql`s."recordType"='reps' AND s."trainingPurpose"='resistance' AND s."loadType" IN ('external','added') AND s.weight IS NOT NULL`;
