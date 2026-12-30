import { Prisma } from '../generated/prisma';

/** 统计日期口径的时间列：按组完成时间或训练开始时间（别名s/w由调用方查询固定）。 */
export function dateColumnSql(dateBy: 'startedAt' | 'completedAt'): Prisma.Sql {
  return dateBy === 'completedAt' ? Prisma.sql`s."completedAt"` : Prisma.sql`w."startedAt"`;
}
/** 仅已结束训练（训练表别名w）。 */
export function finishedOnlySql(finishedOnly: boolean): Prisma.Sql {
  return finishedOnly ? Prisma.sql`AND w."finishedAt" IS NOT NULL` : Prisma.empty;
}
/** Prisma DateTime为UTC naive timestamp：先标记UTC，再按IANA时区取本地时间。 */
export function localTimeSql(column: Prisma.Sql, timeZone: string): Prisma.Sql {
  return Prisma.sql`${column} AT TIME ZONE 'UTC' AT TIME ZONE ${timeZone}`;
}
/** 与JS toISOString一致的毫秒UTC字符串。 */
export function isoTimestampSql(column: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`to_char(${column}, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
}
/** 开始时间/ID倒序的键集分页条件：严格早于游标的训练。 */
export function startedAtCursorWhere(cursor?: { startedAt: Date | string; id: number }) {
  if (!cursor) return {};
  const startedAt = new Date(cursor.startedAt);
  return { OR: [{ startedAt: { lt: startedAt } }, { startedAt, id: { lt: cursor.id } }] };
}
