import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { getApp, resetDb, createUser, authHeader, type TestUser } from './helpers';
import { prisma } from '../src/db';
let app: FastifyInstance;
let user: TestUser, other: TestUser, exerciseId: number, workoutId: number, entryId: number;
const post = (url: string, payload: object, key: string = randomUUID(), actor = user) => app.inject({
  method: 'POST', url, payload, headers: { ...authHeader(actor), 'x-operation-id': key },
});
beforeAll(async () => {
  app = await getApp(); await resetDb();
  user = await createUser(app, 'shortcuts-user'); other = await createUser(app, 'shortcuts-other');
  exerciseId = (await app.inject({ method: 'GET', url: '/api/exercises', headers: authHeader(user) })).json().exercises[0].id;
  workoutId = (await post('/api/workouts', {})).json().workout.id;
  entryId = (await post('/api/workout-exercises', { workoutId, exerciseId })).json().workoutExercise.id;
});
afterAll(async () => { await resetDb(); });

describe('训练快捷操作与弱网重试', () => {
  it('恢复回执按账号隔离，过期无回执不新增，已保存回执优先返回', async () => {
    const key = randomUUID(), payload = { workoutExerciseId: entryId, weight: 80, reps: 8 };
    const saved = (await post('/api/workout-sets', payload, key)).json().set;
    const mine = await app.inject({ method: 'GET', url: `/api/workout-sets/receipts?ids=${key}`, headers: authHeader(user) });
    expect(mine.json().receipts).toEqual([{ key, setId: saved.id, entryId }]);
    const theirs = await app.inject({ method: 'GET', url: `/api/workout-sets/receipts?ids=${key}`, headers: authHeader(other) });
    expect(theirs.json().receipts).toEqual([]);
    const old = String(Date.now() - 8 * 86400000);
    const replay = await app.inject({ method: 'POST', url: '/api/workout-sets', payload, headers: { ...authHeader(user), 'x-operation-id': key, 'x-operation-created-at': old } });
    expect(replay.json().set.id).toBe(saved.id);
    await prisma.workoutSet.delete({ where: { id: saved.id } });
    const rejected = await app.inject({ method: 'POST', url: '/api/workout-sets', payload, headers: { ...authHeader(user), 'x-operation-id': randomUUID(), 'x-operation-created-at': old } });
    expect(rejected.statusCode).toBe(409);
    expect(await prisma.workoutSet.count({ where: { workoutExerciseId: entryId } })).toBe(0);
  });
  it('并发重试创建训练只创建一次，同标识不同内容拒绝', async () => {
    const key = randomUUID();
    const results = await Promise.all([post('/api/workouts', {}, key), post('/api/workouts', {}, key)]);
    expect(results.map(r => r.statusCode)).toEqual([201, 201]);
    expect(results[0].json().workout.id).toBe(results[1].json().workout.id);
    expect((await post('/api/workout-exercises', { workoutId, exerciseId }, key)).statusCode).toBe(409);
  });
  it('新增组响应丢失后重试及并发重试不重复计数', async () => {
    const key = randomUUID(), payload = { workoutExerciseId: entryId, weight: 60, reps: 10 };
    const responses = await Promise.all(Array.from({ length: 4 }, () => post('/api/workout-sets', payload, key)));
    expect(new Set(responses.map(r => r.json().set.id)).size).toBe(1);
    expect(await prisma.workoutSet.count({ where: { workoutExerciseId: entryId } })).toBe(1);
    expect((await post('/api/workout-sets', { ...payload, reps: 9 }, key)).statusCode).toBe(409);
  });
  it('不同操作标识允许相同重量次数的下一组', async () => {
    await post('/api/workout-sets', { workoutExerciseId: entryId, weight: 60, reps: 10 });
    expect(await prisma.workoutSet.count({ where: { workoutExerciseId: entryId } })).toBe(2);
  });
  it('新增动作同标识不重复，不允许跨账号写入', async () => {
    const key = randomUUID(), payload = { workoutId, exerciseId };
    const a = await post('/api/workout-exercises', payload, key);
    const b = await post('/api/workout-exercises', payload, key);
    expect(a.json().workoutExercise.id).toBe(b.json().workoutExercise.id);
    expect((await post('/api/workout-exercises', payload, key, other)).statusCode).toBe(404);
  });
  it('上次表现仅返回当前训练之前本人最近有组记录的训练', async () => {
    await prisma.workout.update({ where: { id: workoutId }, data: { startedAt: new Date('2025-01-01') } });
    const current = (await post('/api/workouts', {})).json().workout.id;
    const entry = (await post('/api/workout-exercises', { workoutId: current, exerciseId })).json().workoutExercise.id;
    const result = await app.inject({ method: 'GET', url: `/api/workout-exercises/previous-batch?ids=${entry}`, headers: authHeader(user) });
    expect(result.json().previousById[String(entry)].sets).toEqual([expect.objectContaining({ weight: 60, reps: 10, recordType: 'reps' }), expect.objectContaining({ weight: 60, reps: 10, recordType: 'reps' })]);
    // 他人条目在批量结果中置 null（单条时代的 404 语义已随端点移除）
    const otherView = await app.inject({ method: 'GET', url: `/api/workout-exercises/previous-batch?ids=${entry}`, headers: authHeader(other) });
    expect(otherView.json().previousById[String(entry)]).toBeNull();
    expect((await app.inject({ method: 'GET', url: `/api/workout-exercises/previous-batch?ids=${entryId}`, headers: authHeader(user) })).json().previousById[String(entryId)]).toBeNull();
  });
  it('上次表现批量端点一次返回全部条目，无效 ids 拒绝', async () => {
    const current = (await post('/api/workouts', {})).json().workout.id;
    const a = (await post('/api/workout-exercises', { workoutId: current, exerciseId })).json().workoutExercise.id;
    const b = (await post('/api/workout-exercises', { workoutId: current, exerciseId })).json().workoutExercise.id;
    const query = vi.spyOn(prisma, '$queryRaw');
    const batch = await app.inject({ method: 'GET', url: `/api/workout-exercises/previous-batch?ids=${a},${b}`, headers: authHeader(user) });
    expect(query).toHaveBeenCalledTimes(1);
    query.mockRestore();
    expect(batch.statusCode).toBe(200);
    const byId = batch.json().previousById;
    expect(Object.keys(byId).sort()).toEqual([String(a), String(b)].sort());
    // a、b 同动作同参照训练，结果一致且非空
    expect(byId[String(a)]).toEqual(byId[String(b)]);
    expect(byId[String(a)]).not.toBeNull();
    // 旧单条端点已移除（全量迁移，不再兼容已发布 APK）
    expect((await app.inject({ method: 'GET', url: `/api/workout-exercises/${a}/previous`, headers: authHeader(user) })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/workout-exercises/previous-batch?ids=', headers: authHeader(user) })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/workout-exercises/previous-batch?ids=abc', headers: authHeader(user) })).statusCode).toBe(400);
  });
  it('已退役模板接口不存在，普通训练与历史数据仍可读取', async () => {
    for (const method of ['GET', 'POST', 'DELETE'] as const) {
      const url = method === 'DELETE' ? '/api/workouts/templates/1' : '/api/workouts/templates';
      // GET 由通用 /:id 路由按非法数字 ID 拒绝，其余方法没有匹配路由。
      expect((await app.inject({ method, url, headers: authHeader(user), ...(method === 'POST' ? { payload: {} } : {}) })).statusCode).toBe(method === 'GET' ? 400 : 404);
    }
    expect((await post('/api/workouts/templates/1/start', {})).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/api/workouts/${workoutId}`, headers: authHeader(user) })).statusCode).toBe(200);
    expect((await post('/api/workouts', {}, 'invalid')).statusCode).toBe(400);
  });
});
