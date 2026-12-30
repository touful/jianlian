import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Temporal } from '@js-temporal/polyfill';
import type { FastifyInstance } from 'fastify';
import { PrismaClient } from '../src/generated/prisma';
import { prisma } from '../src/db';
import { trainingPlan } from '../src/modules/mcp/plans';
import { assignTrainingDay, updateTrainingDayType } from '../src/modules/training-days/service';
import { planOutput, dayOutput, listOutput } from '../src/modules/mcp/schemas';
import { authHeader, createUser, getApp, resetDb, type TestUser, mcpToolCall } from './helpers';

let app: FastifyInstance, a: TestUser, token: string, chest: number, rest: number, inactive: number;
const range = { fromDate: '2026-10-04', toDate: '2026-10-11', timeZone: 'Asia/Shanghai' };
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-03T00:00:00Z'));
  vi.spyOn(Temporal.Now, 'plainDateISO').mockReturnValue(Temporal.PlainDate.from('2026-10-04'));
  app = await getApp(); await resetDb(); a = await createUser(app, 'mcp-plan-a');
  const b = await createUser(app, 'mcp-plan-b');
  async function type(userId: number, name: string, kind: 'training' | 'rest', plan: string, notes = '') {
    return prisma.trainingDayType.create({ data: { userId, name, kind, plan, notes, color: '#123456' } });
  }
  chest = (await type(a.id, '练胸日', 'training', '卧推 3×8\n夹胸 3×12', '控制离心')).id;
  rest = (await type(a.id, '休息日', 'rest', '', '正常恢复')).id;
  inactive = (await type(a.id, '旧腿日', 'training', '深蹲 3×8')).id;
  await assignTrainingDay(prisma, a.id, '2026-10-04', chest);
  await assignTrainingDay(prisma, a.id, '2026-10-05', chest);
  await assignTrainingDay(prisma, a.id, '2026-10-06', rest);
  await assignTrainingDay(prisma, a.id, '2026-10-07', inactive);
  await prisma.trainingDayType.update({ where: { id: inactive }, data: { isActive: false } });
  await prisma.$transaction(tx => updateTrainingDayType(tx, a.id, chest, { name: '练胸新版', plan: '卧推 4×8\n上斜卧推 3×10', notes: '新版备注' }));
  await prisma.trainingDaySchedule.create({ data: { userId: a.id, date: new Date('2026-10-09T00:00:00Z'),
    dayTypeId: null, typeName: '保留的旧安排', kind: 'training', color: '#123456', plan: '', notes: '' } });
  const foreign = await type(b.id, 'B私有日类型', 'training', 'B私有计划');
  await assignTrainingDay(prisma, b.id, '2026-10-04', foreign.id);
  const exerciseId = (await prisma.exercise.findFirstOrThrow({ where: { isSystem: true } })).id;
  for (const startedAt of ['2026-10-03T16:30:00Z', '2026-10-04T00:30:00Z', '2026-10-05T23:00:00Z']) {
    await prisma.workout.create({ data: { userId: a.id, startedAt: new Date(startedAt), exercises: { create: {
      exerciseId, order: 1, sets: { create: { weight: 20, reps: 8, setNumber: 1, completedAt: new Date(startedAt) } },
    } } } });
  }
  token = (await app.inject({ method: 'POST', url: '/api/mcp-token', headers: authHeader(a) })).json().token;
});
afterAll(async () => { vi.useRealTimers(); vi.restoreAllMocks(); await resetDb(); });
async function call(name: string, args: object) {
  const result = await mcpToolCall(app, token, `jianlian_${name}`, args);
  return result.result ?? result;
}
async function data(name: string, args: object) {
  const result = await call(name, args);
  expect(result.error ?? result.isError, JSON.stringify(result)).toBeFalsy();
  const output = result.structuredContent;
  expect(JSON.parse(result.content[0].text)).toEqual(output);
  ({ get_training_plan: planOutput, get_day_training: dayOutput, list_workouts: listOutput } as const)[name as 'get_training_plan'].parse(output);
  return output;
}

describe('MCP 计划和日类型上下文', () => {
  it('默认今天起7天，说明统一新版、日期名称保持，文本和备注精确去重', async () => {
    const output = await data('get_training_plan', { timeZone: 'Asia/Shanghai' });
    expect(output).toMatchObject({ today: '2026-10-04', fromDate: '2026-10-04', toDate: '2026-10-11', dateBasis: 'calendarDate', scheduleSemantics: 'currentSavedSnapshot' });
    expect(output.days).toHaveLength(7);
    const current = output.dayTypes.find((t: any) => t.id === chest);
    expect(current.name).toBe('练胸新版');
    expect(output.plans.find((p: any) => p.ref === current.planRef)).toMatchObject({ plan: '卧推 4×8\n上斜卧推 3×10', notes: '新版备注' });
    expect(output.days[0]).toMatchObject({ date: '2026-10-04', name: '练胸日', kind: 'training' });
    expect(output.days[0].planRef).toBe(output.days[1].planRef);
    expect(output.plans.find((p: any) => p.ref === output.days[0].planRef)).toMatchObject({ plan: '卧推 4×8\n上斜卧推 3×10', notes: '新版备注' });
    expect(output.days[0].planRef).toBe(current.planRef);
    expect(current.updatedAt).toMatch(/Z$/);
    expect(output).not.toHaveProperty('weightUnit'); expect(JSON.stringify(output)).not.toContain('B私有');
  });
  it('未安排、休息、空计划、停用和丢失类型链接均准确区分', async () => {
    const output = await data('get_training_plan', range);
    expect(output.dayTypes.map((t: any) => t.id)).toEqual([chest, rest]);
    expect(output.days[2]).toMatchObject({ kind: 'rest', status: 'scheduled' });
    expect(output.days[3]).toMatchObject({ dayTypeId: inactive, name: '旧腿日', status: 'scheduled' });
    expect(output.days[4]).toEqual({ date: '2026-10-08', status: 'unassigned' });
    expect(output.days[5]).toMatchObject({ date: '2026-10-09', dayTypeId: null, kind: 'training', status: 'scheduled' });
    expect(output.plans.find((p: any) => p.ref === output.days[5].planRef)).toMatchObject({ plan: '', notes: '' });
    const all = await data('get_training_plan', { ...range, includeInactive: true });
    expect(all.dayTypes.find((t: any) => t.id === inactive).isActive).toBe(false);
  });
  it('日类型目录分页不丢失日期快照，续页关闭日程避免重复', async () => {
    const first = await data('get_training_plan', { ...range, typeLimit: 1 });
    expect(first.dayTypes.map((t: any) => t.id)).toEqual([chest]); expect(first.nextTypeCursor).toBe(chest);
    expect(first.days[2].dayTypeId).toBe(rest);
    expect(first.plans.some((p: any) => p.ref === first.days[2].planRef)).toBe(true);
    const second = await data('get_training_plan', { ...range, typeLimit: 1, afterTypeId: first.nextTypeCursor, includeSchedule: false });
    expect(second.dayTypes.map((t: any) => t.id)).toEqual([rest]); expect(second.nextTypeCursor).toBeNull();
    expect(second).not.toHaveProperty('days'); expect(second.plans).toHaveLength(1);
  });
  it('轻量模式保留安排身份及目录版本，省略全部正文、字典和引用', async () => {
    const output = await data('get_training_plan', { ...range, includePlanText: false });
    const full = await data('get_training_plan', range);
    expect(output.dayTypes).toEqual(full.dayTypes.map(({ planRef: _ref, ...type }: Record<string, unknown>) => type));
    expect(output.days).toEqual(full.days.map(({ planRef: _ref, ...day }: Record<string, unknown>) => day));
    expect(output).not.toHaveProperty('plans');
    expect(JSON.stringify(output)).not.toMatch(/planRef|卧推|备注|B私有/);
    expect(output.days[2]).toMatchObject({ status: 'scheduled', kind: 'rest', dayTypeId: rest });
    expect(output.days[3]).toMatchObject({ status: 'scheduled', dayTypeId: inactive });
    expect(output.days[4]).toEqual({ date: '2026-10-08', status: 'unassigned' });
    expect(output.days[5]).toMatchObject({ status: 'scheduled', dayTypeId: null, name: '保留的旧安排' });
    const first = await data('get_training_plan', { ...range, includePlanText: false, typeLimit: 1 });
    expect(first.nextTypeCursor).toBe(chest);
    const second = await data('get_training_plan', { ...range, includePlanText: false, includeSchedule: false,
      typeLimit: 1, afterTypeId: first.nextTypeCursor });
    expect(second.dayTypes.map((t: { id: number }) => t.id)).toEqual([rest]);
    expect(second.nextTypeCursor).toBeNull(); expect(second).not.toHaveProperty('days'); expect(second).not.toHaveProperty('plans');
    const all = await data('get_training_plan', { ...range, includePlanText: false, includeInactive: true });
    expect(all.dayTypes.find((t: { id: number }) => t.id === inactive).isActive).toBe(false);
    const defaults = await data('get_training_plan', { timeZone: range.timeZone, includePlanText: false });
    expect(defaults.days).toHaveLength(7); expect(defaults).toMatchObject({ fromDate: range.fromDate, toDate: range.toDate });
  });
  it('56天轻量一次回读等价于完整模式31+25天，半开日期包含最后一天安排', async () => {
    const last = await prisma.trainingDaySchedule.create({ data: { userId: a.id, date: new Date('2026-11-28'),
      dayTypeId: rest, typeName: '休息日', kind: 'rest', color: '#123456', plan: '', notes: '末日备注' } });
    try {
      const lean = await data('get_training_plan', { ...range, toDate: '2026-11-29', includePlanText: false });
      const first = await data('get_training_plan', { ...range, toDate: '2026-11-04' });
      const second = await data('get_training_plan', { ...range, fromDate: '2026-11-04', toDate: '2026-11-29' });
      expect(first.days).toHaveLength(31); expect(second.days).toHaveLength(25); expect(lean.days).toHaveLength(56);
      expect(lean.days).toEqual([...first.days, ...second.days].map(({ planRef: _ref, ...day }: Record<string, unknown>) => day));
      expect(lean.days.at(-1)).toMatchObject({ date: '2026-11-28', status: 'scheduled', dayTypeId: rest });
      const negativeZone = await data('get_training_plan', { ...range, toDate: '2026-11-29', includePlanText: false, timeZone: 'America/New_York' });
      expect(negativeZone.days).toEqual(lean.days);
    } finally { await prisma.trainingDaySchedule.delete({ where: { id: last.id } }); }
  });
  it('轻量最多366天且在SQL层不选正文/备注、不读训练表，非法范围不发查询', async () => {
    const trace = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] }), queries: string[] = [];
    trace.$on('query', event => { queries.push(event.query); });
    const args = { ...range, toDate: '2027-10-05', includePlanText: false, includeInactive: false, typeLimit: 20, includeSchedule: true };
    try {
      const output = await trainingPlan(trace, a.id, args);
      planOutput.parse(output); expect(output.days).toHaveLength(366);
      expect(output.days?.at(-1)).toEqual({ date: '2027-10-04', status: 'unassigned' });
      const reads = queries.filter(q => /^SELECT/.test(q));
      expect(reads.filter(q => q.includes('"TrainingDaySchedule"'))).toHaveLength(1);
      expect(reads.filter(q => q.includes('"TrainingDayType"'))).toHaveLength(1);
      expect(reads.some(q => /"plan"|"notes"|"WorkoutSet"|"WorkoutExercise"|"Workout"/.test(q))).toBe(false);
      for (const patch of [{ toDate: '2027-10-06' }, { toDate: range.fromDate }, { fromDate: '2026-10-05', toDate: range.fromDate },
        { fromDate: '2026-02-30' }, { includePlanText: true }]) {
        queries.length = 0;
        await expect(trainingPlan(trace, a.id, { ...args, ...patch })).rejects.toThrow();
        expect(queries).toEqual([]);
      }
      queries.length = 0;
      const directory = await trainingPlan(trace, a.id, { ...args, includeSchedule: false });
      expect(directory).not.toHaveProperty('days'); expect(queries.some(q => q.includes('"TrainingDaySchedule"'))).toBe(false);
    } finally { await trace.$disconnect(); }
    const boundary = await data('get_training_plan', { ...args });
    expect(boundary.days).toHaveLength(366);
    for (const patch of [{ toDate: '2027-10-06' }, { includePlanText: true }, { includePlanText: 'false' }, { userId: a.id }]) {
      const result = await call('get_training_plan', { ...args, ...patch }); expect(result.error ?? result.isError).toBeTruthy();
    }
  });
  it('按日默认简短上下文，按需返回最新说明，而无记录日期仍能读取安排', async () => {
    const args = { date: '2026-10-04', timeZone: 'Asia/Shanghai' };
    const brief = await data('get_day_training', args);
    expect(brief.workouts).toHaveLength(2);
    expect(brief.daySchedule).toEqual({ status: 'scheduled', dayTypeId: chest, name: '练胸日', kind: 'training' });
    const full = await data('get_day_training', { ...args, includePlan: true });
    expect(full.daySchedule).toMatchObject({ plan: '卧推 4×8\n上斜卧推 3×10', notes: '新版备注' });
    const noWorkouts = await data('get_day_training', { date: '2026-10-05', timeZone: 'Asia/Shanghai' });
    expect(noWorkouts.workouts).toEqual([]); expect(noWorkouts.daySchedule.status).toBe('scheduled');
    expect((await data('get_day_training', { date: '2026-10-08', timeZone: 'Asia/Shanghai' })).daySchedule).toEqual({ status: 'unassigned' });
  });
  it('列表默认不附日程，开启后按本地开始日去重映射且不返回长文本', async () => {
    const args = { ...range, toDate: '2026-10-07' };
    const brief = await data('list_workouts', args);
    expect(brief).not.toHaveProperty('daySchedules'); expect(brief.workouts[0]).not.toHaveProperty('date');
    const full = await data('list_workouts', { ...args, includeDayTypes: true });
    expect(full.daySchedules).toEqual([
      { date: '2026-10-04', status: 'scheduled', dayTypeId: chest, name: '练胸日', kind: 'training' },
      { date: '2026-10-06', status: 'scheduled', dayTypeId: rest, name: '休息日', kind: 'rest' },
    ]);
    expect(full.workouts.map((w: any) => w.date)).toEqual(['2026-10-06', '2026-10-04', '2026-10-04']);
    expect(full.daySchedules.every((s: any) => !('plan' in s) && !('notes' in s))).toBe(true);
    const page = await data('list_workouts', { ...args, includeDayTypes: true, limit: 1 });
    expect(page.daySchedules).toHaveLength(1); expect(page.daySchedules[0].date).toBe('2026-10-06');
  });
  it('日历DATE在负时区、夏令时仍按日期身份查询，不平移成前一天', async () => {
    const output = await data('get_training_plan', { ...range, timeZone: 'America/New_York' });
    expect(output.days[0]).toMatchObject({ date: '2026-10-04', name: '练胸日' });
    const day = await data('get_day_training', { date: '2026-10-04', timeZone: 'America/New_York', includePlan: true });
    expect(day.workouts).toEqual([]); expect(day.daySchedule).toMatchObject({ name: '练胸日', plan: '卧推 4×8\n上斜卧推 3×10' });
    const dst = await data('get_training_plan', { fromDate: '2026-11-01', toDate: '2026-11-03', timeZone: 'America/New_York' });
    expect(dst.days).toEqual([{ date: '2026-11-01', status: 'unassigned' }, { date: '2026-11-02', status: 'unassigned' }]);
  });
  it('后续重新安排会反映当前保存快照，不伪称训练当时的计划', async () => {
    await assignTrainingDay(prisma, a.id, '2026-10-10', chest);
    expect((await data('get_day_training', { date: '2026-10-10', timeZone: 'Asia/Shanghai', includePlan: true })).daySchedule.name).toBe('练胸新版');
    await assignTrainingDay(prisma, a.id, '2026-10-10', rest);
    const output = await data('get_day_training', { date: '2026-10-10', timeZone: 'Asia/Shanghai', includePlan: true });
    expect(output).toMatchObject({ scheduleSemantics: 'currentSavedSnapshot', daySchedule: { name: '休息日', kind: 'rest', plan: '' } });
  });
  it('范围、类型页大小、身份注入和孤立日期有门禁', async () => {
    for (const args of [{ ...range, toDate: '2026-11-05' }, { ...range, fromDate: '2026-02-30' },
      { timeZone: 'Asia/Shanghai', fromDate: '2026-10-04' }, { ...range, typeLimit: 51 }, { ...range, userId: a.id },
      { ...range, timeZone: 'invalid-zone' }]) {
      const result = await call('get_training_plan', args); expect(result.error ?? result.isError).toBeTruthy();
    }
  });
  it('计划过大明确报错，减小目录页后能完整读取长文本，没有截断', async () => {
    const plan = '练'.repeat(4000), notes = '注'.repeat(2000);
    const ids: number[] = [];
    try {
      for (let i = 0; i < 12; i++) ids.push((await prisma.trainingDayType.create({ data: { userId: a.id,
        name: `大计划${i}`, kind: 'training', color: '#123456', plan: `${i}${plan.slice(1)}`, notes } })).id);
      const result = await call('get_training_plan', { ...range, typeLimit: 50, includeSchedule: false });
      expect(result.isError).toBe(true); expect(result.content[0].text).toContain('结果过大');
      const small = await data('get_training_plan', { ...range, typeLimit: 1, afterTypeId: ids[0]! - 1, includeSchedule: false });
      expect(small.plans[0].plan).toHaveLength(4000); expect(small.plans[0].notes).toHaveLength(2000);
      const lean = await data('get_training_plan', { ...range, toDate: '2027-10-05', typeLimit: 50, includePlanText: false });
      expect(lean.days).toHaveLength(366); expect(lean.dayTypes).toHaveLength(14); expect(lean).not.toHaveProperty('plans');
      expect(JSON.stringify(lean)).not.toMatch(/练练|注注|planRef/);
    } finally { await prisma.trainingDayType.deleteMany({ where: { userId: a.id, id: { in: ids } } }); }
  });
});
