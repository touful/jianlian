import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getApp, resetDb, createUser, authHeader, opKey } from './helpers';
import { prisma } from '../src/db';
import { planningToday, shiftPlanningDate } from '@jiansheng/shared';

beforeEach(resetDb);
const draft = { name: '审计回归', kind: 'training', color: '#334455', plan: '', notes: '' };

describe('审计输入与恢复边界', () => {
  it('日类型创建不接受客户端归属或嵌套关系，合法字段仍保存', async () => {
    const app = await getApp(), a = await createUser(app, 'audit-owner-a'), b = await createUser(app, 'audit-owner-b');
    const res = await app.inject({ method: 'POST', url: '/api/training-days/types', headers: { ...authHeader(a), 'x-operation-id': opKey() },
      payload: { ...draft, userId: b.id, schedules: { createMany: { data: [{ userId: b.id, date: '2026-01-01T00:00:00Z', typeName: '非法关系', kind: 'rest', color: '#334455', plan: '', notes: '' }] } } } });
    expect(res.statusCode).toBe(201);
    expect(await prisma.trainingDayType.findUniqueOrThrow({ where: { id: res.json().type.id } })).toMatchObject({ userId: a.id, name: draft.name });
    expect(await prisma.trainingDaySchedule.count()).toBe(0);
  });
  it('日类型更新不执行额外字段、父用户或历史日程关系写入', async () => {
    const app = await getApp(), a = await createUser(app, 'audit-patch');
    const type = await prisma.trainingDayType.create({ data: { userId: a.id, ...draft } });
    const day = await prisma.trainingDaySchedule.create({ data: { userId: a.id, dayTypeId: type.id, date: new Date('2026-01-01Z'), typeName: type.name, kind: type.kind, color: type.color, plan: '', notes: '' } });
    const res = await app.inject({ method: 'PATCH', url: `/api/training-days/types/${type.id}`, headers: { ...authHeader(a), 'x-operation-id': opKey() },
      payload: { notes: '正常说明', userId: a.id + 1, user: { update: { username: 'injected' } }, schedules: { deleteMany: {} } } });
    expect(res.statusCode).toBe(200);
    expect(await prisma.trainingDaySchedule.findUniqueOrThrow({ where: { id: day.id } })).toMatchObject({ notes: '' });
    expect(await prisma.user.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ username: 'audit-patch' });
  });
  it.each([null, true, '40', [40]])('JSON重量类型%s明确拒绝，不转成训练数据', async weight => {
    const app = await getApp(), a = await createUser(app, 'audit-types');
    const w = await prisma.workout.create({ data: { userId: a.id } });
    const e = await prisma.exercise.findFirstOrThrow({ where: { isSystem: true } });
    const entry = await prisma.workoutExercise.create({ data: { workoutId: w.id, exerciseId: e.id, order: 1 } });
    for (const [url, payload] of [
      ['/api/workout-sets', { workoutExerciseId: entry.id, weight, reps: 8 }],
      ['/api/workouts/sync', { operations: [{ kind: 'set', localId: -3, entryId: entry.id, weight, reps: 8, completedAt: new Date().toISOString(), supplement: false }] }],
    ] as const) {
      const res = await app.inject({ method: 'POST', url, headers: { ...authHeader(a), 'x-operation-id': opKey(), 'x-operation-created-at': String(Date.now()) }, payload });
      expect(res.statusCode).toBe(400);
    }
    expect(await prisma.workoutSet.count()).toBe(0);
    expect((await app.inject({ url: '/api/workouts?limit=1', headers: authHeader(a) })).statusCode).toBe(200);
  });
  it('缺省组完成时间也检查训练开始边界', async () => {
    const app = await getApp(), a = await createUser(app, 'audit-time');
    const w = await prisma.workout.create({ data: { userId: a.id, startedAt: new Date(Date.now() + 300000) } });
    const e = await prisma.exercise.findFirstOrThrow({ where: { isSystem: true } });
    const entry = await prisma.workoutExercise.create({ data: { workoutId: w.id, exerciseId: e.id, order: 1 } });
    const res = await app.inject({ method: 'POST', url: '/api/workout-sets', headers: { ...authHeader(a), 'x-operation-id': opKey() }, payload: { workoutExerciseId: entry.id, weight: 40, reps: 8 } });
    expect(res.statusCode).toBe(409); expect(await prisma.workoutSet.count()).toBe(0);
  });
  it('非法时区/JS不能解析的日期返回400，正常查询不受影响', async () => {
    const app = await getApp(), a = await createUser(app, 'audit-dates');
    for (const url of ['/api/statistics/overview?days=30&timeZone=2026-10-18T00%3A00%3A00Z%5BAsia%2FShanghai%5D', '/api/statistics/overview?days=30&timeZone=%2B08%3A00', '/api/statistics/overview?days=30&timeZone=CST', '/api/workouts/history?from=2026-10-18T23%3A59%3A60Z&to=2026-10-19T00%3A00%3A00Z', '/api/workouts?cursorStartedAt=2026-10-18T23%3A59%3A60Z&cursorId=1']) {
      expect((await app.inject({ url, headers: authHeader(a) })).statusCode).toBe(400);
    }
    const today = planningToday();
    expect((await app.inject({ url: `/api/training-days/schedules?from=${today}&to=${shiftPlanningDate(today, 1)}`, headers: authHeader(a) })).statusCode).toBe(200);
  });
  it('同毫秒和时钟回拨时日类型版本严格前进，无变化不递增', async () => {
    const app = await getApp(), a = await createUser(app, 'audit-version');
    const type = await prisma.trainingDayType.create({ data: { userId: a.id, ...draft } });
    const at = vi.spyOn(Date, 'now').mockReturnValue(type.updatedAt.getTime() - 1000);
    try {
      const patch = (notes: string, expectedUpdatedAt: string) => app.inject({ method: 'PATCH', url: `/api/training-days/types/${type.id}`, headers: { ...authHeader(a), 'x-operation-id': opKey() }, payload: { notes, expectedUpdatedAt } });
      const first = (await patch('新说明', type.updatedAt.toISOString())).json().type;
      expect(Date.parse(first.updatedAt)).toBe(type.updatedAt.getTime() + 1);
      expect((await patch('另一端旧修改', type.updatedAt.toISOString())).statusCode).toBe(409);
      expect((await patch('新说明', first.updatedAt)).json().type.updatedAt).toBe(first.updatedAt);
    } finally { at.mockRestore(); }
  });
  it('整批详情超限在事务内回滚组和结束，不写部分回执', async () => {
    const app = await getApp(), a = await createUser(app, 'audit-budget');
    const exercise = await prisma.exercise.findFirstOrThrow({ where: { isSystem: true } });
    const workouts = await Promise.all([1, 2].map(() => prisma.workout.create({ data: { userId: a.id, startedAt: new Date(Date.now() - 10000), exercises: { create: { exerciseId: exercise.id, order: 1 } } }, include: { exercises: true } })));
    for (const w of workouts) await prisma.workoutSet.createMany({ data: Array.from({ length: 5000 }, (_, i) => ({ workoutExerciseId: w.exercises[0]!.id, weight: 40, reps: 8, setNumber: i + 1 })) });
    const key = opKey(), completedAt = new Date().toISOString();
    const res = await app.inject({ method: 'POST', url: '/api/workouts/sync', headers: { ...authHeader(a), 'x-operation-id': key, 'x-operation-created-at': String(Date.now()) }, payload: { operations: [
      { kind: 'set', localId: -1, entryId: workouts[0]!.exercises[0]!.id, weight: 50, reps: 8, completedAt, supplement: false },
      { kind: 'finish', workoutId: workouts[1]!.id, finishedAt: completedAt },
    ] } });
    expect(res.statusCode).toBe(400); expect(await prisma.workoutSet.count()).toBe(10000);
    expect((await prisma.workout.findUniqueOrThrow({ where: { id: workouts[1]!.id } })).finishedAt).toBeNull();
    expect(await prisma.workoutMutation.count({ where: { key } })).toBe(0);
  });
  it('同步提交拒绝无意义查询串，不创建无法resolve的回执', async () => {
    const app = await getApp(), a = await createUser(app, 'audit-url');
    for (const url of ['/api/workouts/sync?trace=1', '/api/workouts/%73ync']) {
      const res = await app.inject({ method: 'POST', url, headers: { ...authHeader(a), 'x-operation-id': opKey(), 'x-operation-created-at': String(Date.now()) },
        payload: { operations: [{ kind: 'workout', localId: -1, startedAt: new Date().toISOString() }] } });
      expect(res.statusCode).toBe(400);
    }
    expect(await prisma.workoutMutation.count()).toBe(0); expect(await prisma.workout.count()).toBe(0);
  });
});
