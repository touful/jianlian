import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { getApp, resetDb, createUser, authHeader, opKey, type TestUser } from './helpers';
import { prisma } from '../src/db';

let app: FastifyInstance;
let user: TestUser;

beforeAll(async () => {
  app = await getApp(); await resetDb();
  user = await createUser(app, 'consistency-user');
});
afterAll(async () => { await resetDb(); });

async function createWorkout(): Promise<number> {
  return (await app.inject({ method: 'POST', url: '/api/workouts', payload: {}, headers: { ...authHeader(user), 'x-operation-id': opKey() } })).json().workout.id;
}

async function firstSystemExercise(): Promise<number> {
  return (await app.inject({ method: 'GET', url: '/api/exercises', headers: authHeader(user) })).json().exercises[0].id;
}

describe('写路径一致性（统一用户行锁协议）', () => {
  it('业务写请求缺操作标识或格式非法返回 400（不再兼容无标识客户端）', async () => {
    const cases = [
      authHeader(user),
      { ...authHeader(user), 'x-operation-id': 'not-a-uuid' },
    ];
    for (const headers of cases) {
      const res = await app.inject({ method: 'POST', url: '/api/workouts', payload: {}, headers });
      expect(res.statusCode).toBe(400);
      expect(res.json().message).toContain('操作标识');
    }
  });

  it('删除中间动作后再添加，新序号不与既有序号重复', async () => {
    const workoutId = await createWorkout();
    const exerciseId = await firstSystemExercise();
    const ids: number[] = [];
    for (let i = 0; i < 3; i++) {
      const res = await app.inject({ method: 'POST', url: '/api/workout-exercises', payload: { workoutId, exerciseId }, headers: { ...authHeader(user), 'x-operation-id': opKey() } });
      ids.push(res.json().workoutExercise.id);
    }
    // 删除中间动作（1,2,3 → 1,3）后新增：旧算法 count+1 会得到 2，与既有 2 …实际得到 3 与既有 3 重复
    await app.inject({ method: 'DELETE', url: `/api/workout-exercises/${ids[1]}`, headers: { ...authHeader(user), 'x-operation-id': opKey() } });
    const added = (await app.inject({ method: 'POST', url: '/api/workout-exercises', payload: { workoutId, exerciseId }, headers: { ...authHeader(user), 'x-operation-id': opKey() } })).json().workoutExercise;
    const orders = (await prisma.workoutExercise.findMany({ where: { workoutId }, orderBy: { order: 'asc' } })).map((e) => e.order);
    expect(added.order).toBe(4);
    expect(orders).toEqual([1, 3, 4]);
  });

  it('删除无历史动作与把该动作加入训练并发时不互相穿透', async () => {
    const suffix = Date.now();
    const created = (await app.inject({
      method: 'POST', url: '/api/exercises',
      payload: { name: `并发动作-${suffix}`, category: '胸' }, headers: { ...authHeader(user), 'x-operation-id': opKey() },
    })).json().exercise;
    const workoutId = await createWorkout();

    const [delRes, addRes] = await Promise.all([
      app.inject({ method: 'DELETE', url: `/api/exercises/${created.id}`, headers: { ...authHeader(user), 'x-operation-id': opKey() } }),
      app.inject({ method: 'POST', url: '/api/workout-exercises', payload: { workoutId, exerciseId: created.id }, headers: { ...authHeader(user), 'x-operation-id': opKey() } }),
    ]);

    const exerciseRow = await prisma.exercise.findUnique({ where: { id: created.id } });
    const entryRows = await prisma.workoutExercise.findMany({ where: { exerciseId: created.id } });

    if (addRes.statusCode === 404) {
      // 先删后加：动作被物理删除，新增被 404 拒绝，无残留引用
      expect(delRes.statusCode).toBe(200);
      expect(exerciseRow).toBeNull();
      expect(entryRows).toHaveLength(0);
    } else {
      // 先加后删：新增成功，删除发现历史转为软删，历史训练保留
      expect(addRes.statusCode).toBe(201);
      expect(delRes.statusCode).toBe(200);
      expect(exerciseRow?.deletedAt).not.toBeNull();
      expect(entryRows).toHaveLength(1);
    }
    // 核心不变式：不允许"动作被物理删除但训练动作仍引用它"（级联删除吞掉新记录的交错）
    if (exerciseRow == null) expect(entryRows).toHaveLength(0);
  });
});
