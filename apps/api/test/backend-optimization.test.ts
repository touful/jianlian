import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma, PrismaClient } from '../src/generated/prisma';
import { prisma } from '../src/db';
import { getApp, resetDb, createUser, authHeader, opKey, type TestUser, mcpResponseBody } from './helpers';
import { syncTraining } from '../src/modules/workouts/sync';
import { addWorkoutSets } from '../src/modules/workouts/service';
import { MAX_DETAIL_ENTRIES, MAX_DETAIL_SETS } from '../src/modules/training-details';
import { runMcpTool } from '../src/modules/mcp/tools';
import { HttpError } from '../src/plugins/error-handler';
import type { TrainingSyncOperation } from '@jiansheng/shared';

let user: TestUser, exerciseId: number;
beforeEach(async () => {
  await resetDb(); user = await createUser(await getApp(), 'backend-opt');
  exerciseId = (await prisma.exercise.findFirstOrThrow({ where: { name: '深蹲', isSystem: true } })).id;
});
afterAll(resetDb);
const headers = () => ({ ...authHeader(user), 'x-operation-id': opKey() });
async function workout(startedAt = new Date(Date.now() - 3600000)) {
  return prisma.workout.create({ data: { userId: user.id, startedAt,
    exercises: { create: { exerciseId, order: 1 } } }, include: { exercises: true } });
}
async function sync(operations: TrainingSyncOperation[], key = opKey()) {
  return (await getApp()).inject({ method: 'POST', url: '/api/workouts/sync',
    headers: { ...authHeader(user), 'x-operation-id': key, 'x-operation-created-at': String(Date.now()) }, payload: { operations } });
}

describe('后端边界与批量写入：真实隔离数据库', () => {
  it('单字符动作可创建和改名，首尾空白仍被拒绝', async () => {
    const app = await getApp();
    const created = await app.inject({ method: 'POST', url: '/api/exercises', headers: headers(), payload: { name: '蹲', category: '腿' } });
    expect(created.statusCode).toBe(201);
    const id = created.json().exercise.id;
    expect((await app.inject({ method: 'PUT', url: `/api/exercises/${id}`, headers: headers(), payload: { name: '跑' } })).json().exercise.name).toBe('跑');
    for (const name of [' 跑', '跑 ', ' ']) expect((await app.inject({ method: 'POST', url: '/api/exercises', headers: headers(), payload: { name, category: '腿' } })).statusCode).toBe(400);
  });
  it('停用类型可以同名，重新启用时仍校验重名', async () => {
    const app = await getApp();
    const active = await prisma.trainingDayType.create({ data: { userId: user.id, name: '练腿', kind: 'training', color: '#123456', plan: '', notes: '' } });
    const inactive = await prisma.trainingDayType.create({ data: { userId: user.id, name: '旧类型', kind: 'training', color: '#123456', plan: '', notes: '', isActive: false } });
    const url = `/api/training-days/types/${inactive.id}`;
    expect((await app.inject({ method: 'PATCH', url, headers: headers(), payload: { name: active.name, isActive: false } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PATCH', url, headers: headers(), payload: { isActive: true } })).statusCode).toBe(409);
  });
  it('重复和并发结束保留第一次结束时间；补记后重复结束不修改时长', async () => {
    const w = await workout(); const first = new Date(Date.now() - 120000).toISOString();
    expect((await sync([{ kind: 'finish', workoutId: w.id, finishedAt: first }])).statusCode).toBe(200);
    const supplement: TrainingSyncOperation = { kind: 'set', localId: -1, entryId: w.exercises[0]!.id, weight: 40, reps: 8, completedAt: new Date().toISOString(), supplement: true };
    expect((await sync([supplement])).statusCode).toBe(200);
    const responses = await Promise.all([first, new Date().toISOString()].map(finishedAt => sync([{ kind: 'finish', workoutId: w.id, finishedAt }])));
    expect(responses.map(r => r.statusCode)).toEqual([200, 200]);
    expect((await prisma.workout.findUniqueOrThrow({ where: { id: w.id } })).finishedAt!.toISOString()).toBe(first);
  });
  it('不带时间的直接结束拒绝未来开始和未来最后一组，不留下回执', async () => {
    const app = await getApp();
    for (const futureStart of [true, false]) {
      const future = new Date(Date.now() + 300000), w = await workout(futureStart ? future : undefined);
      if (!futureStart) await prisma.workoutSet.create({ data: { workoutExerciseId: w.exercises[0]!.id, setNumber: 1, weight: 40, reps: 8, completedAt: future } });
      const h = headers();
      expect((await app.inject({ method: 'PUT', url: `/api/workouts/${w.id}/finish`, headers: h })).statusCode).toBe(409);
      expect((await prisma.workout.findUniqueOrThrow({ where: { id: w.id } })).finishedAt).toBeNull();
      expect(await prisma.workoutMutation.count({ where: { userId: user.id, key: h['x-operation-id'] } })).toBe(0);
    }
  });
  it('逆序、相等范围和不完整游标返回400', async () => {
    const app = await getApp();
    for (const query of ['from=2026-10-10T00:00:00Z&to=2026-10-09T00:00:00Z', 'from=2026-10-09T00:00:00Z&to=2026-10-09T00:00:00Z', 'cursorId=1', 'cursorStartedAt=2026-10-09T00:00:00Z']) {
      expect((await app.inject({ url: `/api/workouts?${query}`, headers: authHeader(user) })).statusCode).toBe(400);
    }
  });
  it('超过200次训练稳定分页，同开始时间无漏项、重复或他人记录', async () => {
    const app = await getApp(), startedAt = new Date();
    const foreign = await createUser(app, 'backend-other');
    await prisma.workout.createMany({ data: Array.from({ length: 201 }, () => ({ userId: user.id, startedAt })) });
    await prisma.workout.create({ data: { userId: foreign.id, startedAt } });
    const first = (await app.inject({ url: '/api/workouts?limit=200', headers: authHeader(user) })).json();
    expect(first.workouts).toHaveLength(200); expect(first.nextCursor).not.toBeNull();
    const cursor = new URLSearchParams({ limit: '200', cursorStartedAt: first.nextCursor.startedAt, cursorId: String(first.nextCursor.id) });
    const second = (await app.inject({ url: `/api/workouts?${cursor}`, headers: authHeader(user) })).json();
    const ids = [...first.workouts, ...second.workouts].map(w => w.id);
    expect(ids).toEqual((await prisma.workout.findMany({ where: { userId: user.id }, orderBy: { id: 'desc' }, select: { id: true } })).map(w => w.id));
    expect(second.nextCursor).toBeNull();
  });
  it('50组的SQL条数不随组数线性增长，映射和重放仍正确', async () => {
    const w = await workout(), entryId = w.exercises[0]!.id, key = opKey();
    const operations: TrainingSyncOperation[] = Array.from({ length: 50 }, (_, i) => ({ kind: 'set', localId: -i-1, entryId, weight: i+1, reps: i+1, completedAt: new Date().toISOString(), supplement: false }));
    // 扩展只作用于此事务，记录实际发出的Prisma/SQL调用，不替换数据库返回值。
    const calls: string[] = [];
    const db = prisma.$extends({ query: { $allOperations({ model, operation, args, query }) { calls.push(`${model ?? 'raw'}.${operation}`); return query(args); } } });
    const result = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${user.id} FOR UPDATE`;
      return syncTraining(tx as Prisma.TransactionClient, user.id, operations);
    });
    expect(calls.filter(c => c === 'WorkoutSet.createManyAndReturn')).toHaveLength(1);
    expect(calls.filter(c => c === 'WorkoutSet.groupBy')).toHaveLength(1);
    expect(calls).toEqual(['raw.$queryRaw','raw.$queryRaw','WorkoutSet.groupBy','WorkoutSet.createManyAndReturn',
      'Workout.findMany','WorkoutExercise.findMany','WorkoutSet.findMany']);
    const sql: string[] = [];
    const traced = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] });
    traced.$on('query', event => { sql.push(event.query); });
    try {
      await traced.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id=${user.id} FOR UPDATE`;
        await syncTraining(tx, user.id, operations);
      });
    } finally { await traced.$disconnect(); }
    expect(sql.filter(query => /^INSERT /i.test(query))).toHaveLength(1);
    expect(sql.length).toBeLessThanOrEqual(12);
    for (const [index, row] of result.workouts[0]!.exercises[0]!.sets.entries()) {
      expect(row).toMatchObject({ id: result.ids[String(-index-1)], weight: index+1, reps: index+1, setNumber: index+1 });
    }
    const saved = await sync(operations, key); const replay = await sync(operations, key);
    expect(saved.statusCode).toBe(200); expect(replay.json()).toEqual(saved.json());
    expect(await prisma.workoutSet.count({ where: { workoutExerciseId: entryId } })).toBe(150);
  });
  it('批量写后出现普通组或无效引用，整批组和结束状态一起回滚', async () => {
    const w = await workout(), entryId = w.exercises[0]!.id, now = new Date().toISOString();
    const set = (localId: number, supplement = false): TrainingSyncOperation => ({ kind: 'set', localId, entryId, weight: 40, reps: 8, completedAt: now, supplement });
    const key = opKey();
    expect((await sync([set(-1), { kind: 'finish', workoutId: w.id, finishedAt: now }, set(-2)], key)).statusCode).toBe(409);
    expect(await prisma.workoutSet.count()).toBe(0);
    expect((await prisma.workout.findUniqueOrThrow({ where: { id: w.id } })).finishedAt).toBeNull();
    expect(await prisma.workoutMutation.count({ where: { userId: user.id, key } })).toBe(0);
    expect((await sync([set(-1), { ...set(-2), entryId: 2147483647 } as TrainingSyncOperation])).statusCode).toBe(404);
    expect(await prisma.workoutSet.count()).toBe(0);
    expect((await sync([set(-1), { kind: 'finish', workoutId: w.id, finishedAt: now }, set(-2, true)])).statusCode).toBe(200);
  });
  it('REST和MCP有界读取空动作后拒绝超限页，不读取组', async () => {
    const w = await workout(); await prisma.workoutExercise.createMany({ data: Array.from({ length: MAX_DETAIL_ENTRIES }, (_, i) => ({ workoutId: w.id, exerciseId, order: i+2 })) });
    const app = await getApp();
    expect((await app.inject({ url: `/api/workouts/${w.id}`, headers: authHeader(user) })).statusCode).toBe(400);
    const token = (await app.inject({ method: 'POST', url: '/api/mcp-token', headers: authHeader(user) })).json().token;
    const original = prisma.$transaction.bind(prisma), reads: number[] = []; let setReads = 0;
    const spy = vi.spyOn(prisma, '$transaction').mockImplementation((async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>, options: object) => original(async tx => callback(new Proxy(tx, {
      get(target, key, receiver) {
        if (key !== 'workoutExercise' && key !== 'workoutSet') return Reflect.get(target, key, receiver);
        const delegate = key === 'workoutExercise' ? target.workoutExercise : target.workoutSet;
        return new Proxy(delegate, { get(model, method, modelReceiver) {
          if (method !== 'findMany') return Reflect.get(model, method, modelReceiver);
          return async (args: never) => {
            if (key === 'workoutExercise') reads.push((args as { take: number }).take); else setReads++;
            return (model.findMany as (args: never) => Promise<unknown>)(args);
          };
        } });
      },
    })), options)) as typeof prisma.$transaction);
    try {
      const res = await app.inject({ method: 'POST', url: '/mcp', headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' },
        payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'jianlian_get_workout', arguments: { workoutId: w.id } } } });
      expect(mcpResponseBody(res).result).toMatchObject({ isError: true });
      expect(mcpResponseBody(res).result.content[0].text).toContain('动作条目');
      expect(reads).toEqual([MAX_DETAIL_ENTRIES+1]); expect(setReads).toBe(0);
    } finally { spy.mockRestore(); }
  });
  it('REST超过组上限明确报错，不返回截断明细', async () => {
    const w = await workout();
    await prisma.workoutSet.createMany({ data: Array.from({ length: MAX_DETAIL_SETS+1 }, (_, i) => ({ workoutExerciseId: w.exercises[0]!.id, weight: 1, reps: 1, setNumber: i+1 })) });
    const res = await (await getApp()).inject({ url: `/api/workouts/${w.id}`, headers: authHeader(user) });
    expect(res.statusCode).toBe(400); expect(res.json().message).toContain(String(MAX_DETAIL_SETS));
  });
  it.each(['history','mcp-records'] as const)('%s候选读取后并发删组，响应仍来自同一快照', async mode => {
    const app = await getApp(), startedAt = new Date('2026-10-09T02:00:00Z'), w = await workout(startedAt);
    await prisma.workoutSet.create({ data: { loadType: 'external', trainingPurpose: 'resistance', workoutExerciseId: w.exercises[0]!.id, setNumber: 1, weight: 40, reps: 8, completedAt: startedAt } });
    const token = mode === 'mcp-records' ? (await app.inject({ method: 'POST', url: '/api/mcp-token', headers: authHeader(user) })).json().token : '';
    const original = prisma.$transaction.bind(prisma); let removed = false;
    const spy = vi.spyOn(prisma, '$transaction').mockImplementation((async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>, options: object) =>
      original(async tx => callback(new Proxy(tx, { get(target, key, receiver) {
        if (key !== (mode === 'history' ? 'workout' : 'exercise')) return Reflect.get(target, key, receiver);
        const delegate = mode === 'history' ? target.workout : target.exercise;
        return new Proxy(delegate, { get(model, method, modelReceiver) {
          if (method !== 'findMany') return Reflect.get(model, method, modelReceiver);
          return async (args: never) => {
            const rows = await (model.findMany as (args: never) => Promise<unknown>)(args);
            await prisma.workoutSet.deleteMany({ where: { workoutExerciseId: w.exercises[0]!.id } });
            removed = true; return rows;
          };
        } });
      } })), options)) as typeof prisma.$transaction);
    try {
      if (mode === 'history') {
        const res = await app.inject({ url: '/api/workouts/history?from=2026-10-01T00:00:00Z&to=2026-11-01T00:00:00Z', headers: authHeader(user) });
        expect(res.statusCode).toBe(200); expect(res.json().workouts[0]).toMatchObject({ setCount: 1, exerciseSummaries: [{ maxWeight: 40, setCount: 1 }] });
      } else {
        const res = await app.inject({ method: 'POST', url: '/mcp', headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' },
          payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'jianlian_get_exercise_records', arguments: { exerciseIds: [exerciseId] } } } });
        expect(mcpResponseBody(res).result.structuredContent.records[0]).toMatchObject({ maxRecordedWeight: { weight: 40, reps: 8 } });
      }
      expect(removed).toBe(true); expect(await prisma.workoutSet.count()).toBe(0);
    } finally { spy.mockRestore(); }
  });
});

describe('批量组映射与MCP错误日志', () => {
  it('RETURNING倒序时仍按原输入映射不同动作的组', async () => {
    const start = new Date(Date.now()-3600000), now = new Date();
    const inputs = [1,2,1].map((id, i) => ({ workoutExerciseId: id, weight: i+10, reps: i+5, completedAt: now, supplement: false }));
    const fixture = { $queryRaw: async () => [1,2].map(id => ({ id, workoutId: 3, startedAt: start, finishedAt: null })),
      workoutSet: { groupBy: async () => [{ workoutExerciseId: 1, _max: { setNumber: 4 } }],
        createManyAndReturn: async ({ data }: { data: object[] }) => data.map((d, i) => ({ id: i+10, ...d })).reverse() } };
    expect((await addWorkoutSets(fixture as unknown as Prisma.TransactionClient, 1, inputs)).map(row => [row.id,row.workoutExerciseId,row.setNumber])).toEqual([[10,1,5],[11,2,1],[12,1,6]]);
  });
  it('内部错误只记录工具名与错误类别，返回体和日志不暴露凭据或SQL', async () => {
    const error = Object.assign(new Error('SELECT secret_token FROM private'), { code: 'P2010' });
    const logger = { error: vi.fn() };
    const result = await runMcpTool('jianlian_get_workout', async () => { throw error; }, logger);
    expect(result).toMatchObject({ isError: true });
    expect(logger.error).toHaveBeenCalledWith({ tool: 'jianlian_get_workout', errorType: 'Error', code: 'P2010' }, 'MCP查询失败');
    expect(JSON.stringify([result,logger.error.mock.calls])).not.toContain('secret_token');
    await runMcpTool('jianlian_get_workout', async () => { throw new HttpError('不存在', 404); }, logger);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});
