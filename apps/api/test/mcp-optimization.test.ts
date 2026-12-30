import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Temporal } from '@js-temporal/polyfill';
import type { FastifyInstance } from 'fastify';
import type { Prisma } from '../src/generated/prisma';
import { prisma } from '../src/db';
import { authHeader, createUser, getApp, resetDb, type TestUser, mcpToolCall } from './helpers';
import { getWorkout } from '../src/modules/workouts/service';
import { trainingRange } from '../src/modules/calendar-time';

let app: FastifyInstance, a: TestUser, token: string, squat: number, bodyweight: number;
let overnight: number, unfinished: number, nextDay: number, empty: number, older: number;
const dayArgs = { fromDate: '2026-10-03', toDate: '2026-10-04', timeZone: 'Asia/Shanghai' };

beforeAll(async () => {
  vi.spyOn(Temporal.Now, 'plainDateISO').mockReturnValue(Temporal.PlainDate.from('2026-10-04'));
  app = await getApp(); await resetDb(); a = await createUser(app, 'mcp-opt-a');
  const b = await createUser(app, 'mcp-opt-b');
  squat = (await prisma.exercise.findFirstOrThrow({ where: { name: '深蹲', isSystem: true } })).id;
  bodyweight = (await prisma.exercise.create({ data: { name: '自重测试', category: '背', userId: a.id } })).id;
  await prisma.exerciseSetting.createMany({ data: [
    { userId: a.id, exerciseId: squat, restSeconds: 120 }, { userId: b.id, exerciseId: squat, restSeconds: 30 },
  ] });
  async function workout(userId: number, exerciseId: number, start: string, finish: string | null,
    sets: Array<{ weight: number; reps: number; setNumber: number; completedAt: string }>) {
    return prisma.workout.create({ data: { userId, startedAt: new Date(start), finishedAt: finish ? new Date(finish) : null,
      exercises: { create: { exerciseId, order: 1, sets: { create: sets.map(s => ({ ...s, loadType: exerciseId === bodyweight ? 'bodyweight' : 'external', trainingPurpose: 'resistance', completedAt: new Date(s.completedAt) })) } } } } });
  }
  overnight = (await workout(a.id, squat, '2026-10-03T15:50:00Z', '2026-10-03T16:10:00Z', [
    { weight: 100, reps: 3, setNumber: 1, completedAt: '2026-10-03T15:55:00Z' },
    { weight: 80, reps: 10, setNumber: 3, completedAt: '2026-10-03T16:05:00Z' },
  ])).id;
  unfinished = (await workout(a.id, bodyweight, '2026-10-03T15:50:00Z', null, [
    { weight: 0, reps: 12, setNumber: 1, completedAt: '2026-10-03T16:02:00Z' },
  ])).id;
  nextDay = (await workout(a.id, squat, '2026-10-04T00:10:00Z', '2026-10-04T00:20:00Z', [
    { weight: 110, reps: 3, setNumber: 1, completedAt: '2026-10-04T00:12:00Z' },
  ])).id;
  empty = (await prisma.workout.create({ data: { userId: a.id, startedAt: new Date('2026-10-03T03:00:00Z') } })).id;
  older = (await workout(a.id, squat, '2026-10-01T01:00:00Z', null, [
    { weight: 50, reps: 20, setNumber: 1, completedAt: '2026-10-01T01:05:00Z' },
  ])).id;
  await workout(b.id, squat, '2026-10-03T01:00:00Z', null, [
    { weight: 999, reps: 99, setNumber: 1, completedAt: '2026-10-03T01:05:00Z' },
  ]);
  token = (await app.inject({ method: 'POST', url: '/api/mcp-token', headers: authHeader(a) })).json().token;
});
afterAll(async () => { vi.restoreAllMocks(); await resetDb(); });
async function call(name: string, args: object) {
  const result = await mcpToolCall(app, token, `jianlian_${name}`, args);
  return result.result ?? result;
}
async function data(name: string, args: object) {
  const result = await call(name, args);
  expect(result.isError, JSON.stringify(result)).not.toBe(true);
  expect(result.error).toBeUndefined();
  expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
  return result.structuredContent;
}

describe('MCP 精简、时间归属与批量分析', () => {
  it('动作休息取本人覆盖，默认值单独返回，不暴露目录时间或数组下标', async () => {
    const output = await data('list_exercises', { query: '深蹲', limit: 50 });
    expect(output.exercises.find((e: any) => e.id === squat)).toMatchObject({ id: squat, name: '深蹲', category: '腿', recordMode: 'reps', cardioType: null, restSeconds: 120, loadType: 'external', trainingPurpose: 'resistance' });
    expect(output.defaultRestSeconds).toBe(90);
    const custom = await data('list_exercises', { query: '自重测试' });
    expect(custom.exercises[0].restSeconds).toBeNull();
    const all = await data('list_exercises', { limit: 50 });
    expect(all.exercises.every((e: any) => e.restSeconds === null || e.restSeconds === 120)).toBe(true);
  });
  it('时间倒序游标正确处理同时间训练与后补的旧训练，默认过滤空记录', async () => {
    const first = await data('list_workouts', { ...dayArgs, limit: 1 });
    expect(first.workouts.map((w: any) => w.id)).toEqual([unfinished]);
    const second = await data('list_workouts', { ...dayArgs, limit: 1, cursor: first.nextCursor });
    expect(second.workouts.map((w: any) => w.id)).toEqual([overnight]); expect(second.nextCursor).toBeNull();
    expect(second.workouts[0]).toMatchObject({ setCount: 2, volume: 1100 });
    const all = await data('list_workouts', { timeZone: 'Asia/Shanghai' });
    expect(all.workouts.map((w: any) => w.id)).toEqual([nextDay, unfinished, overnight, older]);
    const includingEmpty = await data('list_workouts', { ...dayArgs, hasSetsOnly: false });
    expect(includingEmpty.workouts.at(-1).id).toBe(empty);
    expect((await data('list_workouts', { ...dayArgs, finishedOnly: true })).workouts.map((w: any) => w.id)).toEqual([overnight]);
  });
  it('按日、单次复用精简明细，保留真实组号，按需取时间和ID，普通App响应未变', async () => {
    const output = await data('get_workout', { workoutId: overnight });
    expect(output.workout.exercises[0].sets).toEqual([expect.objectContaining({ setNumber: 1, weight: 100, reps: 3, recordType: 'reps', setRole: null }), expect.objectContaining({ setNumber: 3, weight: 80, reps: 10, recordType: 'reps', rir: null })]);
    expect(output.workout.exercises[0]).not.toHaveProperty('restSeconds');
    const full = await data('get_workout', { workoutId: overnight, includeSetMetadata: true });
    expect(full.workout.exercises[0].sets[1]).toMatchObject({ completedAt: '2026-10-03T16:05:00.000Z' });
    expect(full.workout.exercises[0].sets[0].id).toBeTypeOf('number');
    const day = await data('get_day_training', { date: '2026-10-03', timeZone: 'Asia/Shanghai', limit: 10 });
    expect(day.workouts.map((w: any) => w.id)).toEqual([overnight, unfinished, empty]);
    expect(day.workouts[0]).toEqual(output.workout);
    const original = await getWorkout(prisma, a.id, overnight);
    expect(original.exercises[0]!.exercise).toHaveProperty('createdAt');
    const oldBytes = Buffer.byteLength(JSON.stringify(original)), newBytes = Buffer.byteLength(JSON.stringify(output.workout));
    // 新增实际记录类型/质量字段两端都保留，精简仍移除目录与组元数据，不再依赖旧字段比例。
    expect(newBytes).toBeLessThan(oldBytes);
    expect(output.workout.exercises[0].sets[0]).not.toHaveProperty('completedAt');
    expect(output.workout.exercises[0].sets[0]).not.toHaveProperty('id');
  });
  it('趋势归属开始日，独立极值、同日引用只出现一次，完整本地日历范围', async () => {
    const output = await data('get_exercise_progress', { exerciseId: squat, timeZone: 'Asia/Shanghai', range: '7d' });
    expect(output).toMatchObject({ fromDate: '2026-09-28', toDate: '2026-10-05', dateBasis: 'workoutStartedAt' });
    expect(output.days.find((d: any) => d.date === '2026-10-03')).toMatchObject({ date: '2026-10-03', maxWeight: 100, maxReps: 10, volume: 1100, setCount: 2, workoutIds: [overnight] });
    expect(output.days.find((d: any) => d.date === '2026-10-04').volume).toBe(330);
    expect(output).not.toHaveProperty('metric');
    const finished = await data('get_exercise_progress', { exerciseId: squat, timeZone: 'Asia/Shanghai', range: '7d', finishedOnly: true });
    expect(finished.days.map((d: any) => d.date)).toEqual(['2026-10-03', '2026-10-04']);
  });
  it('汇总按实际有组的训练计数，自重计组但容量0，未结束不贡献时长，不混入他人', async () => {
    const output = await data('get_training_summary', { ...dayArgs, groupBy: 'day' });
    expect(output.totals).toEqual({ trainingDays: 1, workoutCount: 2, setCount: 3, volume: 1100, unfinishedWorkoutCount: 1, finishedWorkoutCount: 1, finishedDurationSeconds: 1200 });
    expect(output.periods).toEqual([{ periodStart: '2026-10-03', trainingDays: 1, workoutCount: 2, setCount: 3, volume: 1100 }]);
    expect(output.categories).toEqual(expect.arrayContaining([{ category: '腿', setCount: 2, volume: 1100 }, { category: '背', setCount: 1, volume: 0 }]));
    const weekly = await data('get_training_summary', { ...dayArgs, toDate: '2026-10-05', groupBy: 'week' });
    expect(weekly.periods).toEqual([{ periodStart: '2026-09-28', trainingDays: 2, workoutCount: 3, setCount: 4, volume: 1430 }]);
    expect((await data('get_training_summary', { ...dayArgs, finishedOnly: true })).totals.workoutCount).toBe(1);
  });
  it('批量纪录重量和次数来自同一组，分页和部位筛选，不受他人重量污染', async () => {
    const output = await data('get_exercise_records', { exerciseIds: [squat, bodyweight], limit: 1 });
    expect(output.records[0].exercise.id).toBe(squat);
    expect(output.records[0].maxRecordedWeight).toMatchObject({ weight: 110, reps: 3, workoutId: nextDay });
    expect(output.nextCursor).toBeNull();
    expect((await data('get_exercise_records', { exerciseIds: [bodyweight] })).records).toEqual([]);
    expect((await data('get_exercise_records', { category: '腿' })).records.map((r: any) => r.exercise.id)).toEqual([squat]);
  });
  it('无记录区间和无记录动作返回可解释的空集合，不虚构零纪录', async () => {
    const output = await data('get_training_summary', { ...dayArgs, fromDate: '2026-09-01', toDate: '2026-09-02' });
    expect(output.totals).toEqual({ trainingDays: 0, workoutCount: 0, setCount: 0, volume: 0, unfinishedWorkoutCount: 0, finishedWorkoutCount: 0, finishedDurationSeconds: 0 });
    expect(output.periods).toEqual([]); expect(output.categories).toEqual([]);
    const untrained = (await prisma.exercise.findFirstOrThrow({ where: { name: '卧推', isSystem: true } })).id;
    expect((await data('get_exercise_records', { exerciseIds: [untrained] })).records).toEqual([]);
  });
  it('新参数拒绝非法日期、孤立日期、超范围、旧参数、未知部位和伪造身份', async () => {
    for (const [name, args] of [
      ['list_workouts', { timeZone: 'Asia/Shanghai', fromDate: '2026-10-03' }],
      ['list_workouts', { ...dayArgs, from: '2026-10-03T00:00:00Z' }],
      ['get_training_summary', { ...dayArgs, fromDate: '2025-01-01' }],
      ['get_training_summary', { ...dayArgs, fromDate: '2026-02-30' }],
      ['get_exercise_records', { exerciseIds: Array(51).fill(squat) }],
      ['list_exercises', { category: '不存在' }],
      ['get_training_summary', { ...dayArgs, userId: a.id }],
    ] as const) {
      const result = await call(name, args); expect(result.error ?? result.isError, JSON.stringify(result)).toBeTruthy();
    }
  });
  it('夏令时范围按日历限制；一年限制不按毫秒判定', () => {
    const range = trainingRange('2026-11-01', '2026-11-02', 'America/New_York', 1);
    expect(range.to.getTime() - range.from.getTime()).toBe(25 * 3600000);
  });
  it('超2000组报错而非截断，数据库只读取限量行', async () => {
    const w = await prisma.workout.create({ data: { userId: a.id, startedAt: new Date('2026-10-04T03:00:00Z'),
      exercises: { create: { exerciseId: squat, order: 1 } } }, include: { exercises: true } });
    try {
      await prisma.workoutSet.createMany({ data: Array.from({ length: 2001 }, (_, i) => ({ workoutExerciseId: w.exercises[0]!.id,
        weight: 1, reps: 1, setNumber: i + 1, completedAt: new Date('2026-10-04T03:05:00Z') })) });
      const result = await call('get_workout', { workoutId: w.id });
      expect(result.isError).toBe(true); expect(result.content[0].text).toContain('2000');
    } finally { await prisma.workout.delete({ where: { id: w.id } }); }
  });
  it('页内两次读取之间并发删组，筛选和容量仍来自同一快照', async () => {
    const w = await prisma.workout.create({ data: { userId: a.id, startedAt: new Date('2026-09-20T03:00:00Z'),
      exercises: { create: { exerciseId: squat, order: 1, sets: { create: { loadType: 'external', trainingPurpose: 'resistance', setNumber: 1, weight: 50, reps: 8 } } } } }, include: { exercises: true } });
    const original = prisma.$transaction.bind(prisma);
    let removed = false, simulateOldRead = true;
    // 真正数据库事务：暂停候选查询后，从另一连接提交删除，再继续同页聚合。
    const spy = vi.spyOn(prisma, '$transaction').mockImplementation((async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>, options: object) => {
      return original(async tx => callback(new Proxy(tx, { get(target, key, receiver) {
        if (key !== 'workout') return Reflect.get(target, key, receiver);
        return new Proxy(target.workout, { get(delegate, field, delegateReceiver) {
          if (field !== 'findMany') return Reflect.get(delegate, field, delegateReceiver);
          return async (args: Prisma.WorkoutFindManyArgs) => {
            const rows = await delegate.findMany(args);
            await prisma.workoutSet.deleteMany({ where: { workoutExerciseId: w.exercises[0]!.id } });
            removed = true; return rows;
          };
        } });
      } })), { ...options, ...(simulateOldRead ? { isolationLevel: 'ReadCommitted' as const } : {}) });
    }) as typeof prisma.$transaction);
    try {
      const args = { ...dayArgs, fromDate: '2026-09-20', toDate: '2026-09-21' };
      const control = await data('list_workouts', args);
      expect(control.workouts[0]).toMatchObject({ id: w.id, setCount: 0, volume: 0 });
      // 复现普通多次读取的矛盾后恢复这一个测试组，再执行实际隔离级别。
      await prisma.workoutSet.create({ data: { workoutExerciseId: w.exercises[0]!.id, loadType: 'external', trainingPurpose: 'resistance', setNumber: 1, weight: 50, reps: 8 } });
      simulateOldRead = false; removed = false;
      const output = await data('list_workouts', args);
      expect(removed).toBe(true);
      expect(await prisma.workoutSet.count({ where: { workoutExerciseId: w.exercises[0]!.id } })).toBe(0);
      expect(output.workouts).toHaveLength(1); expect(output.workouts[0]).toMatchObject({ id: w.id, setCount: 1, volume: 400 });
    } finally { spy.mockRestore(); await prisma.workout.delete({ where: { id: w.id } }); }
  });
});
