import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { TrainingSyncOperation } from '@jiansheng/shared';
import { prisma } from '../src/db';
import { authHeader, createUser, getApp, opKey, resetDb, type TestUser } from './helpers';
let app: FastifyInstance, a: TestUser, b: TestUser, exerciseId: number;
const stamp = new Date(Date.now() - 3600000).toISOString();
beforeAll(async () => {
  app = await getApp(); await resetDb(); a = await createUser(app, 'sync-user-a'); b = await createUser(app, 'sync-user-b');
  exerciseId = (await app.inject({ url: '/api/exercises', headers: authHeader(a) })).json().exercises[0].id;
});
afterAll(async () => { await resetDb(); });
const payload = (): TrainingSyncOperation[] => [
  { kind: 'workout', localId: -11, startedAt: stamp },
  { kind: 'exercise', localId: -12, workoutId: -11, exerciseId },
  { kind: 'set', localId: -13, entryId: -12, weight: 80, reps: 10, completedAt: stamp, supplement: false },
  { kind: 'set', localId: -14, entryId: -12, weight: 80, reps: 9, completedAt: stamp, supplement: false },
  { kind: 'finish', workoutId: -11, finishedAt: stamp },
];
function submit(user: TestUser, operations: TrainingSyncOperation[], key = opKey(), createdAt = Date.now()) {
  return app.inject({ method: 'POST', url: '/api/workouts/sync', headers: { ...authHeader(user), 'x-operation-id': key, 'x-operation-created-at': String(createdAt) }, payload: { operations } });
}
function resolve(user: TestUser, originalKey: string, operations: TrainingSyncOperation[], key = opKey()) {
  return app.inject({ method: 'POST', url: `/api/workouts/sync/${originalKey}/resolve`, headers: { ...authHeader(user), 'x-operation-id': key }, payload: { operations } });
}
describe('训练批次同步：真实隔离数据库', () => {
  it('关闭标记清理后，迟到请求仍受原始时间约束，不能省略时间头重放', async () => {
    const initial = (await submit(a, payload().slice(0, 1))).json().workouts[0];
    const operations: TrainingSyncOperation[] = [{ kind: 'exercise', localId: -21, workoutId: initial.id, exerciseId }];
    const key = opKey(); await resolve(a, key, operations);
    await prisma.workoutMutation.deleteMany({ where: { userId: a.id, key } }); // 只模拟隔离测试库内该标记的正常过期清理。
    expect((await submit(a, operations, key, Date.now() - 7 * 86400000)).statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: '/api/workouts/sync', headers: { ...authHeader(a), 'x-operation-id': key }, payload: { operations } })).statusCode).toBe(400);
    expect(await prisma.workoutExercise.count({ where: { workoutId: initial.id } })).toBe(0);
  });
  it('核对关闭未保存批次后，迟到的原 POST 无法落库，重试关闭幂等', async () => {
    const key = opKey(), resolutionKey = opKey(), operations = payload(), count = await prisma.workout.count();
    const closed = await resolve(a, key, operations, resolutionKey);
    expect(closed.statusCode).toBe(200); expect(closed.json()).toEqual({ status: 'closed' });
    expect((await resolve(a, key, operations, resolutionKey)).json()).toEqual({ status: 'closed' });
    expect((await submit(a, operations, key)).statusCode).toBe(409);
    expect(await prisma.workout.count()).toBe(count);
    expect((await resolve(a, key, operations.map(op => op.kind === 'set' ? { ...op, reps: 1 } : op))).statusCode).toBe(409);
  });
  it('已有成功回执只返回原保存结果，其他账号不能取得回执', async () => {
    const key = opKey(), operations = payload();
    const saved = await submit(a, operations, key), count = await prisma.workout.count();
    const found = await resolve(a, key, operations);
    expect(found.json()).toEqual({ status: 'saved', result: saved.json() });
    expect(await prisma.workout.count()).toBe(count);
    expect((await resolve(b, key, operations)).json()).toEqual({ status: 'closed' });
    expect((await resolve(a, key, operations)).json()).toEqual({ status: 'saved', result: saved.json() });
  });
  it('原提交与核对关闭并发串行裁决，不存在关闭后又新增的窗口', async () => {
    const key = opKey(), operations = payload(), count = await prisma.workout.count();
    const [saved, checked] = await Promise.all([submit(a, operations, key), resolve(a, key, operations)]);
    if (checked.json().status === 'saved') {
      expect(saved.statusCode).toBe(200); expect(checked.json().result).toEqual(saved.json());
      expect(await prisma.workout.count()).toBe(count + 1);
    } else {
      expect(saved.statusCode).toBe(409); expect(await prisma.workout.count()).toBe(count);
      expect((await submit(a, operations, key)).statusCode).toBe(409);
    }
  });
  it('原子同步并保存实际训练时间，并发重放原批次不重复落库', async () => {
    const before = await prisma.workout.count({ where: { userId: a.id } });
    const key = opKey(), operations = payload(); const [first, retry] = await Promise.all([submit(a, operations, key), submit(a, operations, key)]);
    expect(first.statusCode).toBe(200); expect(retry.statusCode).toBe(200); expect(retry.json()).toEqual(first.json());
    const result = first.json(); expect(result.workouts[0].startedAt).toBe(stamp); expect(result.workouts[0].finishedAt).toBe(stamp);
    expect(result.workouts[0].exercises[0].sets.map((s: any) => [s.weight, s.reps, s.completedAt])).toEqual([[80,10,stamp],[80,9,stamp]]);
    expect(await prisma.workout.count({ where: { userId: a.id } })).toBe(before + 1);
    const receipt = await app.inject({ url: '/api/workouts/sync/' + key, headers: authHeader(a) }); expect(receipt.json().result).toEqual(result);
    const other = await app.inject({ url: '/api/workouts/sync/' + key, headers: authHeader(b) }); expect(other.json().result).toBeNull();
    expect((await submit(a, operations.map(op => op.kind === 'set' ? { ...op, reps: 8 } : op), key)).statusCode).toBe(409);
  });
  it('尾部无效动作使整批回滚，不残留训练或回执', async () => {
    const key = opKey(); const before = await prisma.workout.count();
    const res = await submit(a, [...payload().slice(0, -1), { kind: 'exercise', localId: -20, workoutId: -11, exerciseId: 2147483647 }], key);
    expect(res.statusCode).toBe(404); expect(await prisma.workout.count()).toBe(before);
    expect(await prisma.workoutMutation.count({ where: { userId: a.id, key } })).toBe(0);
  });
  it('外来训练/动作与错误类型负引用都拒绝，已执行步骤回滚', async () => {
    const owned = (await submit(a, payload())).json(); const w = owned.workouts[0], e = w.exercises[0];
    expect((await submit(b, [{ kind: 'exercise', localId: -50, workoutId: w.id, exerciseId }])).statusCode).toBe(404);
    expect((await submit(b, [{ kind: 'set', localId: -50, entryId: e.id, weight: 5, reps: 10, completedAt: stamp, supplement: false }])).statusCode).toBe(404);
    const before = await prisma.workout.count();
    expect((await submit(a, [payload()[0]!, { kind: 'set', localId: -20, entryId: -11, weight: 5, reps: 10, completedAt: stamp, supplement: false }])).statusCode).toBe(400);
    expect(await prisma.workout.count()).toBe(before);
  });
  it('超期/未来时间、不完整引用、重复标识和过大批次拒绝', async () => {
    expect((await submit(a, payload(), opKey(), Date.now() - 7 * 86400000)).statusCode).toBe(409);
    expect((await submit(a, [{ kind: 'workout', localId: -11, startedAt: new Date(Date.now() + 3600000).toISOString() }])).statusCode).toBe(409);
    expect((await submit(a, [{ kind: 'finish', workoutId: -777, finishedAt: stamp }])).statusCode).toBe(400);
    expect((await submit(a, [payload()[0]!, payload()[0]!])).statusCode).toBe(400);
    expect((await submit(a, Array.from({ length: 51 }, (_, i) => ({ kind: 'workout', localId: -100 - i, startedAt: stamp })))).statusCode).toBe(400);
  });
  it('训练/组/结束时间逆序拒绝整批，既有训练也执行同一校验', async () => {
    const earlier = new Date(Date.parse(stamp) - 60000).toISOString();
    expect((await submit(a, payload().map(op => op.kind === 'set' ? { ...op, completedAt: earlier } : op))).statusCode).toBe(409);
    expect((await submit(a, payload().map(op => op.kind === 'finish' ? { ...op, finishedAt: earlier } : op))).statusCode).toBe(409);
    const base = (await submit(a, payload().slice(0, 2))).json(), w = base.workouts[0], e = w.exercises[0];
    expect((await submit(a, [{ kind: 'set', localId: -33, entryId: e.id, weight: 5, reps: 10, completedAt: earlier, supplement: false }])).statusCode).toBe(409);
    expect((await submit(a, [{ kind: 'finish', workoutId: w.id, finishedAt: earlier }])).statusCode).toBe(409);
    const later = new Date(Date.parse(stamp) + 60000).toISOString();
    const reversed = payload().map(op => op.kind === 'set' ? { ...op, completedAt: later } : op);
    expect((await submit(a, reversed)).statusCode).toBe(409);
  });
  it('已结束训练只接受明确补记，禁止普通录入和新增动作', async () => {
    const base = (await submit(a, payload())).json(), w = base.workouts[0], e = w.exercises[0];
    expect((await submit(a, [{ kind: 'exercise', localId: -33, workoutId: w.id, exerciseId }])).statusCode).toBe(409);
    const op = { kind: 'set' as const, localId: -34, entryId: e.id, weight: 5, reps: 10, completedAt: stamp, supplement: false };
    const { supplement: _supplement, ...missingSupplement } = op;
    const before = await prisma.workoutSet.count({ where: { workoutExerciseId: e.id } });
    const missing = await app.inject({ method: 'POST', url: '/api/workouts/sync', headers: {
      ...authHeader(a), 'x-operation-id': opKey(), 'x-operation-created-at': String(Date.now()),
    }, payload: { operations: [missingSupplement] } });
    expect(missing.statusCode).toBe(400);
    expect((await submit(a, [op])).statusCode).toBe(409);
    expect(await prisma.workoutSet.count({ where: { workoutExerciseId: e.id } })).toBe(before);
    expect((await submit(a, [{ ...op, supplement: true }])).statusCode).toBe(200);
  });
});
