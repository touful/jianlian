import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { authHeader, createUser, getApp, opKey, resetDb, type TestUser } from './helpers';
import { prisma } from '../src/db';
import { operationFingerprint } from '../src/modules/mutate';

let app: FastifyInstance, user: TestUser, other: TestUser, entryId: number;
beforeAll(async () => {
  app = await getApp(); await resetDb();
  user = await createUser(app, 'set-compat'); other = await createUser(app, 'set-compat-other');
  const exercise = await prisma.exercise.findFirstOrThrow({ where: { isSystem: true } });
  const workout = await prisma.workout.create({ data: {
    userId: user.id, startedAt: new Date(Date.now() - 3600000), finishedAt: new Date(),
    exercises: { create: { exerciseId: exercise.id, order: 1 } },
  }, include: { exercises: true } });
  entryId = workout.exercises[0]!.id;
});
afterAll(resetDb);

const body = () => ({ workoutExerciseId: entryId, weight: 40, reps: 8 });
function submit(payload: object, key = opKey(), issued?: string, actor = user) {
  return app.inject({ method: 'POST', url: '/api/workout-sets', payload, headers: {
    ...authHeader(actor), 'x-operation-id': key, ...(issued === undefined ? {} : { 'x-operation-created-at': issued }),
  } });
}

describe('旧单组补记契约与新版明确补记', () => {
  it('旧 0.2.5 body 缺 supplement：无时间头和持久 pending 时间头均可补记且重试不重复', async () => {
    for (const issued of [undefined, String(Date.now())]) {
      const key = opKey(), payload = body();
      const before = await prisma.workoutSet.count();
      const saved = await submit(payload, key, issued);
      expect(saved.statusCode).toBe(201);
      const retry = await submit(payload, key, issued);
      expect(retry.statusCode).toBe(201);
      expect(retry.json()).toEqual(saved.json());
      expect(await prisma.workoutSet.count()).toBe(before + 1);
    }
  });
  it('显式 false 即使没有 completedAt 也拒绝，true 可补记；二者都不绕过所有权', async () => {
    const before = await prisma.workoutSet.count();
    const rejectedKey = opKey();
    expect((await submit({ ...body(), supplement: false }, rejectedKey)).statusCode).toBe(409);
    expect(await prisma.workoutMutation.count({ where: { userId: user.id, key: rejectedKey } })).toBe(0);
    for (const supplement of [false, true]) {
      expect((await submit({ ...body(), supplement }, opKey(), undefined, other)).statusCode).toBe(404);
    }
    expect(await prisma.workoutSet.count()).toBe(before);
    const key = opKey();
    const saved = await submit({ ...body(), supplement: true }, key);
    expect(saved.statusCode).toBe(201);
    expect((await submit({ ...body(), supplement: true }, key)).json()).toEqual(saved.json());
    expect((await submit({ ...body(), supplement: false }, key)).statusCode).toBe(409);
    expect(await prisma.workoutSet.count()).toBe(before + 1);
  });
  it('升级前回执仍匹配原 body，过期先返回原结果；后来删除的组不会被重建', async () => {
    const key = opKey(), payload = body();
    const row = await prisma.workoutSet.create({ data: { workoutExerciseId: entryId, weight: 40, reps: 8, setNumber: 99 } });
    const result = { id: row.id, workoutExerciseId: entryId, weight: 40, reps: 8, setNumber: 99, completedAt: row.completedAt.toISOString() };
    // 模拟旧 API 已落库但响应丢失，独立构造回执而非以新 API 自证兼容。
    await prisma.workoutMutation.create({ data: { userId: user.id, key,
      fingerprint: operationFingerprint('POST', '/api/workout-sets', payload), result,
      createdAt: new Date(Date.now() - 8 * 86400000),
    } });
    await prisma.workoutSet.delete({ where: { id: row.id } });
    const replay = await submit(payload, key, String(Date.now() - 8 * 86400000));
    expect(replay.statusCode).toBe(201); expect(replay.json().set).toEqual(result);
    expect(await prisma.workoutSet.findUnique({ where: { id: row.id } })).toBeNull();
    expect((await submit({ ...payload, supplement: true }, key)).statusCode).toBe(409);
  });
  it('有时间头的旧 pending 超期/未来/非法时间无回执均不新增', async () => {
    const before = await prisma.workoutSet.count();
    for (const issued of [String(Date.now() - 8 * 86400000), String(Date.now() + 3600000), 'invalid']) {
      const key = opKey();
      expect((await submit(body(), key, issued)).statusCode).toBe(409);
      expect(await prisma.workoutMutation.count({ where: { userId: user.id, key } })).toBe(0);
    }
    expect(await prisma.workoutSet.count()).toBe(before);
  });
});
