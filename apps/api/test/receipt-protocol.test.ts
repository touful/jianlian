import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../src/db';
import { authHeader, createUser, getApp, opKey, resetDb, type TestUser, mcpToolCall } from './helpers';

// 三个写入口（App mutate、MCP排期、MCP组间歇）共用 withReceipt：冲突、期限与重放语义保持一致。
let app: FastifyInstance, a: TestUser, token: string, entryId: number;
const DAY = 86_400_000;

beforeAll(async () => {
  app = await getApp(); await resetDb(); a = await createUser(app, 'receipt-protocol');
  token = (await app.inject({ method: 'POST', url: '/api/mcp-token', headers: authHeader(a) })).json().token;
  const workoutId = (await app.inject({ method: 'POST', url: '/api/workouts', headers: { ...authHeader(a), 'x-operation-id': opKey() }, payload: {} })).json().workout.id;
  const exerciseId = (await prisma.exercise.findFirstOrThrow({ where: { isSystem: true, recordMode: 'reps' } })).id;
  entryId = (await app.inject({ method: 'POST', url: '/api/workout-exercises', headers: { ...authHeader(a), 'x-operation-id': opKey() },
    payload: { workoutId, exerciseId } })).json().workoutExercise.id;
});
afterAll(async () => { await resetDb(); });

const addSet = (key: string, createdAt: number | undefined, reps = 5) => app.inject({ method: 'POST', url: '/api/workout-sets',
  headers: { ...authHeader(a), 'x-operation-id': key, ...(createdAt === undefined ? {} : { 'x-operation-created-at': String(createdAt) }) },
  payload: { workoutExerciseId: entryId, weight: 50, reps } });
async function tool(name: string, args: object) {
  return (await mcpToolCall(app, token, `jianlian_${name}`, args)).result;
}

describe('回执协议', () => {
  it('App：同ID同内容重放原回执，内容变化409，超期/超前新写409，旧契约无时间头仍可写', async () => {
    const key = opKey();
    const first = await addSet(key, Date.now());
    expect(first.statusCode, first.body).toBe(201);
    const replay = await addSet(key, Date.now());
    expect(replay.json()).toEqual(first.json());
    expect(await prisma.workoutSet.count({ where: { workoutExerciseId: entryId } })).toBe(1);
    const changed = await addSet(key, Date.now(), 6);
    expect(changed.statusCode).toBe(409);
    expect(changed.json().message).toBe('重试内容发生变化，请先确认原操作结果');
    for (const at of [Date.now() - 7 * DAY, Date.now() + 11 * 60_000]) {
      const stale = await addSet(opKey(), at);
      expect(stale.statusCode).toBe(409);
      expect(stale.json().message).toBe('待确认记录已超出安全重试期限，请先核对原训练');
    }
    expect((await addSet(opKey(), undefined)).statusCode).toBe(201);
    expect(await prisma.workoutSet.count({ where: { workoutExerciseId: entryId } })).toBe(2);
  });

  it('MCP组间歇与排期：重放一致，改参数复用ID报冲突，超期报各自说明', async () => {
    const args = { operationId: opKey(), createdAt: new Date().toISOString(), defaultRestSeconds: 120 };
    const first = await tool('update_rest_settings', args);
    expect(first.isError, JSON.stringify(first)).not.toBe(true);
    expect((await tool('update_rest_settings', args)).structuredContent).toEqual(first.structuredContent);
    const conflict = await tool('update_rest_settings', { ...args, defaultRestSeconds: 150 });
    expect(conflict.isError).toBe(true);
    expect(conflict.content[0].text).toBe('操作标识已用于其他内容，请勿改变重试参数');
    const stale = await tool('update_rest_settings', { ...args, operationId: opKey(), createdAt: new Date(Date.now() - 7 * DAY).toISOString() });
    expect(stale.content[0].text).toBe('设置请求已过期或时间无效，请重新读取设置后创建新操作');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: a.id } })).defaultRestSeconds).toBe(120);

    const date = new Date(Date.now() + 3 * DAY).toISOString().slice(0, 10);
    const schedule = { operationId: opKey(), createdAt: new Date().toISOString(), input: { action: 'setDay', date, dayTypeId: null } };
    const cleared = await tool('set_schedule', schedule);
    expect(cleared.isError, JSON.stringify(cleared)).not.toBe(true);
    expect((await tool('set_schedule', schedule)).structuredContent).toEqual(cleared.structuredContent);
    const moved = await tool('set_schedule', { ...schedule, input: { ...schedule.input, date: new Date(Date.now() + 4 * DAY).toISOString().slice(0, 10) } });
    expect(moved.content[0].text).toBe('操作标识已用于其他内容，请勿改变重试参数');
    const old = await tool('set_schedule', { ...schedule, operationId: opKey(), createdAt: new Date(Date.now() - 7 * DAY).toISOString() });
    expect(old.content[0].text).toBe('排期请求已过期或时间无效，请重新读取安排后创建新操作');
  });
});
