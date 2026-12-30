import { Prisma, type PrismaClient, type TrainingCyclePlan } from '../../generated/prisma';
import { CYCLE_PLAN_DAY_TYPES_MAX, CYCLE_PLAN_NAME_MAX, planningToday, shiftPlanningDate, type CyclePlanInput, type CyclePlanDTO } from '@jiansheng/shared';
import { trainingDayDate, trainingDayDateKey, TrainingDayError } from './service';
import { DAY_MS } from '../calendar-time';

type Tx = Prisma.TransactionClient;
export function planningContext() {
  const now = new Date(), today = planningToday(now);
  return { serverTime: now.toISOString(), today, editableFrom: shiftPlanningDate(today, 1), timeZone: 'Asia/Shanghai' as const };
}
function dto(row: TrainingCyclePlan): CyclePlanDTO {
  return { id: row.id, name: row.name, startDate: trainingDayDateKey(row.startDate), endDate: trainingDayDateKey(row.endDate),
    dayTypeIds: row.dayTypeIds, updatedAt: row.updatedAt.toISOString() };
}
export async function listCyclePlans(db: PrismaClient | Tx, userId: number) {
  const plans = await db.trainingCyclePlan.findMany({ where: { userId, isArchived: false }, orderBy: { id: 'desc' }, take: 100 });
  return { ...planningContext(), plans: plans.map(dto) };
}

/** 调用者必须已持有用户锁；每次显式保存就是新排期，旧操作重试由公共回执层去重。 */
export async function saveCyclePlan(db: Tx, userId: number, input: CyclePlanInput, id?: number) {
  const context = planningContext();
  const start = trainingDayDate(input.startDate), end = trainingDayDate(input.endDate);
  const name = input.name.trim();
  if (!name || name.length > CYCLE_PLAN_NAME_MAX || end < start || (end.getTime() - start.getTime()) / DAY_MS >= 366) {
    throw new TrainingDayError('计划名称必填，起止日期须有效且包含首尾最多366天', 400);
  }
  if (input.endDate < context.editableFrom) throw new TrainingDayError('计划必须包含UTC+8明天或之后的日期', 400);
  if (!input.dayTypeIds.length || input.dayTypeIds.length > CYCLE_PLAN_DAY_TYPES_MAX || input.dayTypeIds.some(n => !Number.isSafeInteger(n) || n < 1)) {
    throw new TrainingDayError('循环须包含1至31个日类型', 400);
  }
  if (id !== undefined && !await db.trainingCyclePlan.findFirst({ where: { id, userId, isArchived: false }, select: { id: true } })) {
    throw new TrainingDayError('循环计划不存在', 404);
  }
  if (id === undefined && await db.trainingCyclePlan.count({ where: { userId, isArchived: false } }) >= 100) {
    throw new TrainingDayError('最多保存100个循环计划，请先删除不再使用的计划', 400);
  }
  const ids = [...new Set(input.dayTypeIds)];
  const types = await db.trainingDayType.findMany({ where: { id: { in: ids }, userId, isActive: true } });
  if (types.length !== ids.length) throw new TrainingDayError('日类型不存在或已停用', 404);
  const data = { name, startDate: start, endDate: end, dayTypeIds: input.dayTypeIds };
  const row = id === undefined ? await db.trainingCyclePlan.create({ data: { userId, ...data } })
    : await db.trainingCyclePlan.update({ where: { id }, data });
  // 缩短/移动时只移除本计划仍拥有的未来日期，不复活被其他来源覆盖前的旧计划。
  const cleared = await db.trainingDaySchedule.deleteMany({ where: { userId, cyclePlanId: row.id,
    date: { gte: trainingDayDate(context.editableFrom) }, OR: [{ date: { lt: start } }, { date: { gt: end } }] } });
  const byId = new Map(types.map(t => [t.id, t]));
  const values: Prisma.Sql[] = [];
  const first = input.startDate < context.editableFrom ? context.editableFrom : input.startDate;
  for (let day = first; day <= input.endDate; day = shiftPlanningDate(day, 1)) {
    const offset = (trainingDayDate(day).getTime() - start.getTime()) / DAY_MS;
    const type = byId.get(input.dayTypeIds[offset % input.dayTypeIds.length]!)!;
    values.push(Prisma.sql`(${userId},${type.id},${row.id},${trainingDayDate(day)},${type.name},${type.kind},${type.color},${type.plan},${type.notes},statement_timestamp(),statement_timestamp())`);
    if (day === input.endDate) break; // 避免9999-12-31递增为扩展年份。
  }
  // 一条批量upsert，不逐天查库；唯一(userId,date)和同用户锁提供最后提交者获胜。
  await db.$executeRaw(Prisma.sql`INSERT INTO "TrainingDaySchedule"
    ("userId","dayTypeId","cyclePlanId",date,"typeName",kind,color,plan,notes,"createdAt","updatedAt") VALUES ${Prisma.join(values)}
    ON CONFLICT ("userId",date) DO UPDATE SET "dayTypeId"=EXCLUDED."dayTypeId","cyclePlanId"=EXCLUDED."cyclePlanId",
    "typeName"=EXCLUDED."typeName",kind=EXCLUDED.kind,color=EXCLUDED.color,plan=EXCLUDED.plan,notes=EXCLUDED.notes,"updatedAt"=EXCLUDED."updatedAt"`);
  return { ...context, plan: dto(row), assignedDays: values.length, clearedDays: cleared.count };
}

export async function deleteCyclePlan(db: Tx, userId: number, id: number) {
  const context = planningContext();
  const row = await db.trainingCyclePlan.findFirst({ where: { id, userId } });
  if (!row) throw new TrainingDayError('循环计划不存在', 404);
  const cleared = await db.trainingDaySchedule.deleteMany({ where: { userId, cyclePlanId: id, date: { gte: trainingDayDate(context.editableFrom) } } });
  // 留存规则身份，避免ON DELETE SET NULL触碰今天/过去的安排。
  if (!row.isArchived) await db.trainingCyclePlan.update({ where: { id }, data: { isArchived: true } });
  return { ...context, clearedDays: cleared.count };
}
