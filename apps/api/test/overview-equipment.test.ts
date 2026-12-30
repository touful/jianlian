import { beforeEach, afterAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/db';
import { getApp, resetDb, createUser, authHeader, opKey } from './helpers';
import { SYSTEM_EQUIPMENT, EXERCISE_EQUIPMENT } from '@jiansheng/shared';
import { SYSTEM_EXERCISES } from '../prisma/seed-data';
import { trainingSummary } from '../src/modules/training-analytics';
import { trainingRange } from '../src/modules/calendar-time';

beforeEach(async () => { await resetDb(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-08T08:00:00Z')); });
afterAll(() => vi.useRealTimers());

async function fixture() {
  const app = await getApp(), owner = await createUser(app, 'overview-owner'), other = await createUser(app, 'overview-other');
  const a = await prisma.exercise.create({ data: { name: '测试杠铃动作', category: '腿', equipment: '杠铃', userId: owner.id } });
  const b = await prisma.exercise.create({ data: { name: '测试自重动作', category: '背', equipment: '自重', userId: owner.id } });
  const workout = await prisma.workout.create({ data: { userId: owner.id, startedAt: new Date('2026-10-06T15:50:00Z'), finishedAt: new Date('2026-10-06T16:10:00Z'),
    exercises: { create: { exerciseId: a.id, order: 1, sets: { create: [
      { loadType: 'external', trainingPurpose: 'resistance', setNumber: 1, weight: 100, reps: 5, completedAt: new Date('2026-10-06T15:59:00Z') },
      { loadType: 'external', trainingPurpose: 'resistance', setNumber: 2, weight: 110, reps: 3, completedAt: new Date('2026-10-06T16:01:00Z') },
    ] } } } } });
  await prisma.workout.create({ data: { userId: owner.id, startedAt: new Date('2026-10-07T02:00:00Z'), exercises: { create: { exerciseId: b.id, order: 1,
    sets: { create: { loadType: 'bodyweight', trainingPurpose: 'resistance', setNumber: 1, weight: 0, reps: 8, completedAt: new Date('2026-10-07T02:01:00Z') } } } } } });
  await prisma.workout.create({ data: { userId: owner.id } });
  await prisma.workout.create({ data: { userId: other.id, exercises: { create: { exerciseId: a.id, order: 1,
    sets: { create: { loadType: 'external', trainingPurpose: 'resistance', setNumber: 1, weight: 999, reps: 99, completedAt: new Date('2026-10-07T02:01:00Z') } } } } } });
  return { app, owner, other, a, b, workout };
}

describe('器械与整体统计', () => {
  it('系统目录明确覆盖当前全部项，API字段合法且包括静态/有氧补充', async () => {
    expect(Object.keys(SYSTEM_EQUIPMENT)).toHaveLength(SYSTEM_EXERCISES.length);
    for (const ex of SYSTEM_EXERCISES) expect(EXERCISE_EQUIPMENT).toContain(SYSTEM_EQUIPMENT[ex.name]);
    const app = await getApp(), owner = await createUser(app, 'equipment-owner');
    const rows = (await app.inject({ url: '/api/exercises', headers: authHeader(owner) })).json().exercises;
    expect(rows.filter((e: any) => e.isSystem)).toHaveLength(SYSTEM_EXERCISES.length);
    for (const row of rows.filter((e: any) => e.isSystem)) expect(EXERCISE_EQUIPMENT).toContain(row.equipment);
  });
  it('自定义器械可保存修改；非法枚举、系统和他人修改被拒绝', async () => {
    const { app, owner, other } = await fixture();
    const res = await app.inject({ method: 'POST', url: '/api/exercises', headers: { ...authHeader(owner), 'x-operation-id': opKey() }, payload: { name: '我的壶铃动作', category: '腿', equipment: '壶铃' } });
    expect(res.statusCode).toBe(201); const id = res.json().exercise.id;
    const update = (user: typeof owner, target: number, equipment: string) => app.inject({ method: 'PUT', url: `/api/exercises/${target}`, headers: { ...authHeader(user), 'x-operation-id': opKey() }, payload: { equipment } });
    expect((await update(owner, id, '弹力带')).json().exercise.equipment).toBe('弹力带');
    expect((await update(owner, id, '不存在')).statusCode).toBe(400);
    expect((await update(other, id, '杠铃')).statusCode).toBe(404);
    const system = await prisma.exercise.findFirstOrThrow({ where: { isSystem: true } });
    expect((await update(owner, system.id, '杠铃')).statusCode).toBe(404);
  });
  it('概览按组完成日，跨午夜总次数不重复，含未结束实际组、排除空训练与其他用户', async () => {
    const { app, owner } = await fixture();
    const res = await app.inject({ url: '/api/statistics/overview?days=7&timeZone=Asia/Shanghai', headers: authHeader(owner) });
    expect(res.statusCode).toBe(200); const data = res.json();
    expect(data.totals).toEqual({ trainingDays: 2, workoutCount: 2, setCount: 3, volume: 830 });
    expect(data.days).toEqual([{ date: '2026-10-06', workoutCount: 1, setCount: 1, volume: 500 }, { date: '2026-10-07', workoutCount: 2, setCount: 2, volume: 330 }]);
    expect(data.categories).toEqual([{ category: '背', setCount: 1, volume: 0 }, { category: '腿', setCount: 2, volume: 830 }]);
    const mcp = await trainingSummary(prisma, owner.id, trainingRange('2026-10-06','2026-10-09','Asia/Shanghai',3), false, 'day');
    expect(mcp.periods[0]).toMatchObject({ periodStart: '2026-10-06', setCount: 2, volume: 830 });
    expect(mcp.totals.finishedDurationSeconds).toBe(1200);
  });
  it('纪录同组配对、分页和用户隔离，空范围为零且接口校验边界', async () => {
    const { app, owner, other, a, workout } = await fixture();
    const res = await app.inject({ url: '/api/statistics/records?limit=1', headers: authHeader(owner) });
    const data = res.json(); expect(data.records).toHaveLength(1); expect(data.nextCursor).toBeNull();
    expect(data.records[0].maxRecordedWeight).toMatchObject({ weight: 110, reps: 3, workoutId: workout.id });
    // 纯自重不生成最高重量纪录，分页不把它当0kg PR。
    expect(data.records.map((r: { exercise: { id: number } }) => r.exercise.id)).toEqual([a.id]);
    await prisma.workout.deleteMany({ where: { userId: other.id } });
    expect((await app.inject({ url: '/api/statistics/overview?timeZone=Asia/Shanghai', headers: authHeader(other) })).json().totals).toEqual({ trainingDays: 0, workoutCount: 0, setCount: 0, volume: 0 });
    for (const url of ['/api/statistics/overview?days=999&timeZone=Asia/Shanghai','/api/statistics/overview?timeZone=bad','/api/statistics/records?limit=51','/api/statistics/records?afterId=-1']) expect((await app.inject({ url, headers: authHeader(owner) })).statusCode).toBe(400);
    expect((await app.inject({ url: '/api/statistics/overview?timeZone=Asia/Shanghai' })).statusCode).toBe(401);
  });
});
