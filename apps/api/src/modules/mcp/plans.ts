import { Temporal } from '@js-temporal/polyfill';
import type { Prisma, PrismaClient } from '../../generated/prisma';
import { trainingDayDateKey, trainingDayScheduleWhere } from '../training-days/service';
import { readSnapshot } from '../read-snapshot';

type ReadDb = Prisma.TransactionClient;
const unassigned = { status: 'unassigned' as const };

/** 三工具共用读取；只按本人和有限日期查询，不联查训练组，默认不取长计划文本。 */
export async function readDaySchedules(db: ReadDb, userId: number, dates: string[], includePlan = false) {
  if (!dates.length) return new Map<string, DaySchedule>();
  const rows = await db.trainingDaySchedule.findMany({ where: trainingDayScheduleWhere(userId, { dates }),
    select: { date: true, dayTypeId: true, typeName: true, kind: true, plan: includePlan, notes: includePlan }, orderBy: { date: 'asc' } });
  return new Map<string, DaySchedule>(rows.map(row => [trainingDayDateKey(row.date), {
    status: 'scheduled', dayTypeId: row.dayTypeId, name: row.typeName, kind: row.kind as 'training' | 'rest',
    ...(includePlan ? { plan: row.plan, notes: row.notes } : {}),
  }]));
}
export type DaySchedule = typeof unassigned | { status: 'scheduled'; dayTypeId: number | null; name: string;
  kind: 'training' | 'rest'; plan?: string; notes?: string };

export function scheduleForDate(schedules: Map<string, DaySchedule>, date: string): DaySchedule {
  return schedules.get(date) ?? unassigned;
}

interface PlanArgs { timeZone: string; fromDate?: string; toDate?: string; includeInactive: boolean;
  typeLimit: number; afterTypeId?: number; includeSchedule: boolean; includePlanText: boolean }

export async function trainingPlan(db: PrismaClient, userId: number, args: PlanArgs) {
  const today = Temporal.Now.plainDateISO(args.timeZone).toString();
  const fromDate = args.fromDate ?? today;
  const toDate = args.toDate ?? Temporal.PlainDate.from(fromDate).add({ days: 7 }).toString();
  trainingDayScheduleWhere(userId, { from: fromDate, to: toDate, maxDays: args.includePlanText ? 31 : 366 });
  const dates: string[] = [];
  if (args.includeSchedule) {
    for (let day = Temporal.PlainDate.from(fromDate); day.toString() < toDate; day = day.add({ days: 1 })) dates.push(day.toString());
  }
  return readSnapshot(db, async tx => {
    const rows = await tx.trainingDayType.findMany({ where: { userId, ...(args.includeInactive ? {} : { isActive: true }),
      ...(args.afterTypeId ? { id: { gt: args.afterTypeId } } : {}) },
      select: { id: true, name: true, kind: true, isActive: true, plan: args.includePlanText, notes: args.includePlanText, updatedAt: true },
      orderBy: { id: 'asc' }, take: args.typeLimit + 1 });
    const items = rows.slice(0, args.typeLimit);
    // 轻量模式连数据库正文也不读取，不是加载长文本后只在响应里隐藏。
    const schedules = await readDaySchedules(tx, userId, dates, args.includePlanText);
    const plans: Array<{ ref: string; plan: string; notes: string }> = [], references = new Map<string, string>();
    // 精确文本去重，不解析、改写或截断用户计划。ref 只在本响应内有效。
    function planRef(plan: string, notes: string) {
      const key = JSON.stringify([plan, notes]);
      let ref = references.get(key);
      if (!ref) { ref = `p${plans.length + 1}`; references.set(key, ref); plans.push({ ref, plan, notes }); }
      return ref;
    }
    const dayTypes = items.map(type => ({ id: type.id, name: type.name, kind: type.kind, isActive: type.isActive,
      ...(args.includePlanText ? { planRef: planRef(type.plan, type.notes) } : {}), updatedAt: type.updatedAt.toISOString() }));
    const days = dates.map(date => {
      const schedule = scheduleForDate(schedules, date);
      if (schedule.status === 'unassigned') return { date, ...schedule };
      return { date, status: schedule.status, dayTypeId: schedule.dayTypeId, name: schedule.name, kind: schedule.kind,
        ...(args.includePlanText ? { planRef: planRef(schedule.plan!, schedule.notes!) } : {}) };
    });
    return { today, fromDate, toDate, timeZone: args.timeZone, source: 'syncedCloud', dateBasis: 'calendarDate',
      scheduleSemantics: 'currentSavedSnapshot', dayTypes, ...(args.includePlanText ? { plans } : {}), ...(args.includeSchedule ? { days } : {}),
      nextTypeCursor: rows.length > args.typeLimit ? items.at(-1)!.id : null };
  });
}
