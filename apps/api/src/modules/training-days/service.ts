import type { Prisma, PrismaClient, TrainingDaySchedule, TrainingDayType } from '../../generated/prisma';
import { planningToday, type DayTypeInput, type DayTypePatch, type TrainingDayKind, type TrainingDayScheduleDTO, type TrainingDayTypeDTO } from '@jiansheng/shared';
import { HttpError } from '../../plugins/error-handler';
import { DAY_MS } from '../calendar-time';
import { DATE_PATTERN } from '../../schemas/training-day';

const DATE_REGEX = new RegExp(DATE_PATTERN);

export class TrainingDayError extends HttpError {}

/** 写函数统一接收事务客户端（由 routes 经 mutate 传入）；读函数仍可用根客户端 */
type Tx = Prisma.TransactionClient;

export function trainingDayDate(date: string): Date {
  if (!DATE_REGEX.test(date)) {
    throw new TrainingDayError('日期格式无效', 400);
  }
  const value = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(value.getTime()) || value.toISOString().slice(0, 10) !== date) {
    throw new TrainingDayError('日期无效', 400);
  }
  return value;
}

export function trainingDayDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function typeDto(row: TrainingDayType): TrainingDayTypeDTO {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as TrainingDayKind,
    color: row.color,
    plan: row.plan,
    notes: row.notes,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function scheduleDto(row: TrainingDaySchedule): TrainingDayScheduleDTO {
  return {
    id: row.id,
    date: trainingDayDateKey(row.date),
    dayTypeId: row.dayTypeId,
    typeName: row.typeName,
    kind: row.kind as TrainingDayKind,
    color: row.color,
    plan: row.plan,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listTrainingDayTypes(db: PrismaClient, userId: number): Promise<TrainingDayTypeDTO[]> {
  const rows = await db.trainingDayType.findMany({
    where: { userId },
    orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });
  return rows.map(typeDto);
}

export async function createTrainingDayType(
  db: Tx,
  userId: number,
  input: DayTypeInput,
): Promise<TrainingDayTypeDTO> {
  const name = input.name.trim();
  if (!name) throw new TrainingDayError('日类型名称不能为空', 400);
  const duplicate = await db.trainingDayType.findFirst({ where: { userId, name, isActive: true }, select: { id: true } });
  if (duplicate) throw new TrainingDayError('已存在同名的启用日类型', 409);
  // service自身也守白名单；TS类型不是运行时授权，禁止Prisma关联写入穿透。
  const row = await db.trainingDayType.create({ data: { userId, name, kind: input.kind, color: input.color, plan: input.plan, notes: input.notes } });
  return typeDto(row);
}

export async function updateTrainingDayType(
  db: Tx,
  userId: number,
  id: number,
  input: DayTypePatch,
  expectedUpdatedAt?: string,
): Promise<TrainingDayTypeDTO> {
  return (await updateTrainingDayTypeResult(db, userId, id, input, expectedUpdatedAt)).type;
}

/** MCP 仅传两个文本字段；复用 App 的归属检查、冲突检查和日期说明覆盖。 */
export async function updateTrainingDayTypeText(db: Tx, userId: number, id: number,
  input: Partial<Pick<DayTypeInput, 'plan' | 'notes'>>, expectedUpdatedAt: string) {
  const { type, changed } = await updateTrainingDayTypeResult(db, userId, id, input, expectedUpdatedAt);
  return { dayTypeId: type.id, name: type.name, changed, updatedAt: type.updatedAt };
}

async function updateTrainingDayTypeResult(db: Tx, userId: number, id: number,
  input: DayTypePatch, expectedUpdatedAt?: string) {
  const current = await db.trainingDayType.findFirst({ where: { id, userId } });
  if (!current) throw new TrainingDayError('训练日类型不存在', 404);
  const name = input.name?.trim();
  if (name !== undefined && !name) throw new TrainingDayError('日类型名称不能为空', 400);
  const data = {
    ...(name === undefined ? {} : { name }),
    ...(input.kind === undefined ? {} : { kind: input.kind }),
    ...(input.color === undefined ? {} : { color: input.color }),
    ...(input.plan === undefined ? {} : { plan: input.plan }),
    ...(input.notes === undefined ? {} : { notes: input.notes }),
    ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
  };
  const changed = Object.entries(data).some(([field, value]) => value !== undefined && current[field as keyof typeof current] !== value);
  // 已达到目标值的重试直接成功；旧版本不得覆盖另一端刚提交的不同内容。
  if (changed && expectedUpdatedAt !== undefined && new Date(expectedUpdatedAt).getTime() !== current.updatedAt.getTime()) {
    throw new TrainingDayError('日类型已变化，请重新读取后修改', 409);
  }
  if ((input.isActive ?? current.isActive) && (name !== undefined || input.isActive === true)) {
    const duplicate = await db.trainingDayType.findFirst({
      where: { userId, name: name ?? current.name, isActive: true, id: { not: id } }, select: { id: true },
    });
    if (duplicate) throw new TrainingDayError('已存在同名的启用日类型', 409);
  }
  // 毫秒时间戳继续作为现有契约的版本，但每次真实更新必须严格前进。
  const row = changed ? await db.trainingDayType.update({ where: { id: current.id },
    data: { ...data, updatedAt: new Date(Math.max(Date.now(), current.updatedAt.getTime() + 1)) } }) : current;
  if (input.plan !== undefined || input.notes !== undefined) {
    // 同类型说明只覆盖UTC+8未来日期；今天和过去保持原快照。
    await db.trainingDaySchedule.updateMany({
      where: { userId, dayTypeId: id, date: { gt: trainingDayDate(planningToday()) }, OR: [{ plan: { not: row.plan } }, { notes: { not: row.notes } }] },
      data: { plan: row.plan, notes: row.notes },
    });
  }
  return { type: typeDto(row), changed };
}

export async function listTrainingDaySchedules(
  db: PrismaClient,
  userId: number,
  from: string,
  to: string,
): Promise<TrainingDayScheduleDTO[]> {
  const rows = await db.trainingDaySchedule.findMany({
    where: trainingDayScheduleWhere(userId, { from, to }),
    // 直接读取已保存的来源（含归档），不从活动规则范围推算归属，也不修改写入回执。
    include: { cyclePlan: { select: { id: true, name: true, userId: true } } },
    orderBy: { date: 'asc' },
  });
  return rows.map(row => ({ ...scheduleDto(row), cyclePlan: row.cyclePlan?.userId === userId
    ? { id: row.cyclePlan.id, name: row.cyclePlan.name } : null }));
}

/** 日程存储的是 DATE 身份，不对其应用训练时间戳的时区偏移。 */
export function trainingDayScheduleWhere(userId: number,
  selection: { from: string; to: string; maxDays?: number } | { dates: string[] }): Prisma.TrainingDayScheduleWhereInput {
  if ('dates' in selection) {
    const dates = [...new Set(selection.dates)];
    if (dates.length > 366) throw new TrainingDayError('查询日期过多（最多366天）', 400);
    return { userId, date: { in: dates.map(trainingDayDate) } };
  }
  const from = trainingDayDate(selection.from), to = trainingDayDate(selection.to), maxDays = selection.maxDays ?? 366;
  if (to <= from) throw new TrainingDayError('日期范围无效', 400);
  if (to.getTime() - from.getTime() > maxDays * DAY_MS) throw new TrainingDayError(`日期范围过长（最多${maxDays}天）`, 400);
  return { userId, date: { gte: from, lt: to } };
}

export async function assignTrainingDay(
  db: Tx,
  userId: number,
  date: string,
  dayTypeId: number,
): Promise<TrainingDayScheduleDTO> {
  const day = requireFutureDay(date);
  const type = await db.trainingDayType.findFirst({ where: { id: dayTypeId, userId, isActive: true } });
  if (!type) throw new TrainingDayError('训练日类型不存在或已停用', 404);
  const snapshot = { dayTypeId: type.id, typeName: type.name, kind: type.kind, color: type.color, plan: type.plan, notes: type.notes };
  const row = await db.trainingDaySchedule.upsert({
    where: { userId_date: { userId, date: day } },
    create: { userId, date: day, ...snapshot },
    update: { cyclePlanId: null, ...snapshot },
  });
  return scheduleDto(row);
}

export function requireFutureDay(date: string): Date {
  const day = trainingDayDate(date);
  if (date <= planningToday()) throw new TrainingDayError('今天及过去的安排不能修改，请从UTC+8明天开始', 400);
  return day;
}

export async function clearTrainingDay(db: Tx, userId: number, date: string): Promise<void> {
  const day = requireFutureDay(date);
  await db.trainingDaySchedule.deleteMany({ where: { userId, date: day } });
}
