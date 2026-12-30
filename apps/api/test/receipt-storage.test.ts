import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getApp, resetDb, createUser, authHeader, opKey } from './helpers';
import { prisma } from '../src/db';
import { lockUser } from '../src/modules/mutate';
import { pruneUserReceipts, RECEIPT_USER_DAILY_BYTES } from '../src/modules/receipts';

beforeEach(async () => { await resetDb(); await prisma.receiptBudget.deleteMany(); });
describe('不可变回执存储与预算（隔离真实PG）', () => {
  it('重复finish新ID只增加引用，原ID回放/resolve仍返回原快照，后续补组不改旧结果', async () => {
    const app = await getApp(), user = await createUser(app, 'receipt-owner');
    const exercise = await prisma.exercise.findFirstOrThrow({ where: { isSystem: true } });
    const workout = await prisma.workout.create({ data: { userId: user.id, startedAt: new Date(Date.now() - 10000), finishedAt: new Date(), exercises: { create: { exerciseId: exercise.id, order: 1,
      sets: { createMany: { data: Array.from({ length: 20 }, (_, i) => ({ setNumber: i + 1, weight: 40, reps: 8, loadType: 'external', trainingPurpose: 'resistance' })) } } } } }, include: { exercises: true } });
    const key = opKey(), body = { operations: [{ kind: 'finish', workoutId: workout.id, finishedAt: new Date().toISOString() }] };
    const send = (k: string) => app.inject({ method: 'POST', url: '/api/workouts/sync', headers: { ...authHeader(user), 'x-operation-id': k, 'x-operation-created-at': String(Date.now()) }, payload: body });
    const first = await send(key), second = await send(opKey());
    expect(first.statusCode).toBe(200); expect(second.json()).toEqual(first.json());
    expect(await prisma.receiptSnapshot.count({ where: { userId: user.id } })).toBe(1);
    expect(await prisma.workoutMutation.count({ where: { userId: user.id } })).toBe(2);
    const stored = await prisma.workoutMutation.findUniqueOrThrow({ where: { userId_key: { userId: user.id, key } } });
    expect(stored.snapshotHash).toHaveLength(64); expect(stored.result).toEqual({ snapshotVersion: 1 });
    await prisma.workoutSet.create({ data: { workoutExerciseId: workout.exercises[0]!.id, setNumber: 21, weight: 50, reps: 8 } });
    expect((await send(key)).json()).toEqual(first.json());
    expect((await app.inject({ url: `/api/workouts/sync/${key}`, headers: authHeader(user) })).json().result).toEqual(first.json());
    const resolveKey = opKey();
    const resolve = () => app.inject({ method: 'POST', url: `/api/workouts/sync/${key}/resolve`, headers: { ...authHeader(user), 'x-operation-id': resolveKey }, payload: body });
    expect((await resolve()).json()).toEqual({ status: 'saved', result: first.json() });
    expect((await resolve()).json()).toEqual({ status: 'saved', result: first.json() });
    const other = await createUser(app, 'receipt-other');
    expect((await app.inject({ url: `/api/workouts/sync/${key}`, headers: authHeader(other) })).json().result).toBeNull();
    // 原回执过龄但仍被保留期内resolve引用，不得清掉目标。
    await prisma.workoutMutation.update({ where: { id: stored.id }, data: { createdAt: new Date(Date.now() - 8 * 86400000) } });
    await prisma.$transaction(async tx => { await lockUser(tx, user.id); await pruneUserReceipts(tx, user.id); });
    expect((await resolve()).json()).toEqual({ status: 'saved', result: first.json() });
    await prisma.workoutMutation.updateMany({ where: { userId: user.id }, data: { createdAt: new Date(Date.now() - 8 * 86400000) } });
    await prisma.$transaction(async tx => { await lockUser(tx, user.id); await pruneUserReceipts(tx, user.id); });
    expect(await prisma.workoutMutation.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.receiptSnapshot.count({ where: { userId: user.id } })).toBe(0);
  });
  it('旧完整回执不改写仍可回放；快照引用受同用户外键保护', async () => {
    const app = await getApp(), user = await createUser(app, 'old-full-receipt');
    const key = opKey(), body = { operations: [{ kind: 'workout', localId: -1, startedAt: new Date().toISOString() }] };
    const { operationFingerprint } = await import('../src/modules/mutate');
    const original = { ids: { '-1': 123 }, workouts: [] };
    await prisma.workoutMutation.create({ data: { userId: user.id, key, fingerprint: operationFingerprint('POST', '/api/workouts/sync', body), result: original } });
    const replay = await app.inject({ method: 'POST', url: '/api/workouts/sync', headers: { ...authHeader(user), 'x-operation-id': key, 'x-operation-created-at': String(Date.now()) }, payload: body });
    expect(replay.statusCode).toBe(200); expect(replay.json()).toEqual(original);
    expect((await prisma.workoutMutation.findUniqueOrThrow({ where: { userId_key: { userId: user.id, key } } })).result).toEqual(original);
    const other = await createUser(app, 'snapshot-other');
    const hash = 'a'.repeat(64);
    await prisma.receiptSnapshot.create({ data: { userId: user.id, hash, result: { fixed: true }, byteSize: 14 } });
    await expect(prisma.workoutMutation.create({ data: { userId: other.id, key: opKey(), fingerprint: hash, result: {}, snapshotHash: hash } })).rejects.toThrow();
  });
  it('新增额度耗尽整笔回滚，但原操作重试不受额度影响', async () => {
    const app = await getApp(), user = await createUser(app, 'receipt-budget');
    const key = opKey();
    const send = (k: string) => app.inject({ method: 'POST', url: '/api/workouts', headers: { ...authHeader(user), 'x-operation-id': k }, payload: {} });
    const first = await send(key); expect(first.statusCode).toBe(201);
    await prisma.workoutMutation.updateMany({ where: { userId: user.id }, data: { chargedBytes: RECEIPT_USER_DAILY_BYTES } });
    expect((await send(opKey())).statusCode).toBe(429);
    expect(await prisma.workout.count({ where: { userId: user.id } })).toBe(1);
    expect((await send(key)).json()).toEqual(first.json());
  });
  it('迟到旧窗口不能回拨全局额度；日预算失败会回滚分钟计数', async () => {
    const app = await getApp(), user = await createUser(app, 'monotonic-budget');
    const future = new Date(Math.floor(Date.now() / 60000) * 60000 + 60000);
    await prisma.receiptBudget.create({ data: { scope: 'minute', window: future, count: 599, bytes: 0n } });
    const send = () => app.inject({ method: 'POST', url: '/api/workouts', headers: { ...authHeader(user), 'x-operation-id': opKey() }, payload: {} });
    expect((await send()).statusCode).toBe(201);
    expect(await prisma.receiptBudget.findUniqueOrThrow({ where: { scope: 'minute' } })).toMatchObject({ window: future, count: 600 });
    expect((await send()).statusCode).toBe(429);
    await prisma.receiptBudget.deleteMany();
    await prisma.receiptBudget.create({ data: { scope: 'day', window: new Date(Math.floor(Date.now() / 86400000) * 86400000), count: 50000, bytes: 0n } });
    expect((await send()).statusCode).toBe(429);
    expect(await prisma.receiptBudget.findUnique({ where: { scope: 'minute' } })).toBeNull();
    expect(await prisma.workout.count({ where: { userId: user.id } })).toBe(1);
    vi.restoreAllMocks();
  });
  it('全局持久额度不可由换账号绕过，失败回滚不留下快照/训练', async () => {
    const app = await getApp(), user = await createUser(app, 'global-budget');
    await prisma.receiptBudget.create({ data: { scope: 'minute', window: new Date(Math.floor(Date.now() / 60000) * 60000), count: 600, bytes: 0n } });
    const failed = await app.inject({ method: 'POST', url: '/api/workouts', headers: { ...authHeader(user), 'x-operation-id': opKey() }, payload: {} });
    expect(failed.statusCode).toBe(429); expect(await prisma.workout.count()).toBe(0);
    expect(await prisma.workoutMutation.count()).toBe(0); expect(await prisma.receiptSnapshot.count()).toBe(0);
  });
});
