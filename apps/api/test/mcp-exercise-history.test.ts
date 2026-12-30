import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../src/db';
import { authHeader, createUser, getApp, resetDb, type TestUser, mcpToolCall } from './helpers';

let app: FastifyInstance, a: TestUser, token: string, squat: number, bench: number, foreign: number;
let first: number, twice: number;
const zone = 'Asia/Shanghai';

beforeAll(async () => {
  app = await getApp(); await resetDb(); a = await createUser(app, 'mcp-history-a');
  const b = await createUser(app, 'mcp-history-b');
  squat = (await prisma.exercise.findFirstOrThrow({ where: { name: '深蹲', isSystem: true } })).id;
  bench = (await prisma.exercise.findFirstOrThrow({ where: { name: '卧推', isSystem: true } })).id;
  foreign = (await prisma.exercise.create({ data: { name: '他人私有动作', category: '背', userId: b.id } })).id;
  const set = (setNumber: number, weight: number, reps: number, at: string) => ({ setNumber, weight, reps, loadType: 'external' as const, trainingPurpose: 'resistance' as const, completedAt: new Date(at) });
  first = (await prisma.workout.create({ data: { userId: a.id, startedAt: new Date('2026-10-01T01:00:00Z'), finishedAt: new Date('2026-10-01T02:00:00Z'), exercises: { create: [
    { exerciseId: squat, order: 1, sets: { create: [set(1, 60, 8, '2026-10-01T01:05:00Z'), set(2, 65, 6, '2026-10-01T01:10:00Z')] } },
    { exerciseId: bench, order: 2, sets: { create: [set(1, 40, 10, '2026-10-01T01:20:00Z')] } },
  ] } } })).id;
  // 同一次训练两次添加深蹲：按条目顺序列出，保留各条目原组号。UTC 15:50 属于上海 10-03。
  twice = (await prisma.workout.create({ data: { userId: a.id, startedAt: new Date('2026-10-03T15:50:00Z'), exercises: { create: [
    { exerciseId: squat, order: 1, sets: { create: [set(1, 70, 5, '2026-10-03T15:55:00Z')] } },
    { exerciseId: bench, order: 2, sets: { create: [set(1, 45, 8, '2026-10-03T16:00:00Z')] } },
    { exerciseId: squat, order: 3, sets: { create: [set(1, 50, 12, '2026-10-03T16:10:00Z')] } },
  ] } } })).id;
  await prisma.workout.create({ data: { userId: a.id, startedAt: new Date('2026-10-04T01:00:00Z'), exercises: { create: [
    { exerciseId: bench, order: 1, sets: { create: [set(1, 50, 5, '2026-10-04T01:05:00Z')] } }] } } });
  await prisma.workout.create({ data: { userId: a.id, startedAt: new Date('2026-10-05T01:00:00Z'), exercises: { create: [{ exerciseId: squat, order: 1 }] } } });
  await prisma.workout.create({ data: { userId: b.id, startedAt: new Date('2026-10-06T01:00:00Z'), exercises: { create: [
    { exerciseId: squat, order: 1, sets: { create: [set(1, 999, 99, '2026-10-06T01:05:00Z')] } }] } } });
  token = (await app.inject({ method: 'POST', url: '/api/mcp-token', headers: authHeader(a) })).json().token;
});
afterAll(async () => { await resetDb(); });
async function call(name: string, args: object) {
  const result = await mcpToolCall(app, token, `jianlian_${name}`, args);
  return result.result ?? result;
}
async function data(name: string, args: object) {
  const result = await call(name, args);
  expect(result.isError, JSON.stringify(result)).not.toBe(true);
  expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
  return result.structuredContent;
}

describe('MCP 单动作逐组历史', () => {
  it('只返回该动作的组，新到旧分页，排除空条目、他人和其他动作', async () => {
    const page = await data('get_exercise_history', { exerciseId: squat, timeZone: zone, limit: 1 });
    expect(page.exercise).toMatchObject({ id: squat, name: '深蹲', recordMode: 'reps' });
    expect(page.sessions).toHaveLength(1);
    expect(page.sessions[0]).toMatchObject({ workoutId: twice, date: '2026-10-03', finishedAt: null });
    expect(page.sessions[0].sets.map((s: any) => [s.setNumber, s.weight, s.reps])).toEqual([[1, 70, 5], [1, 50, 12]]);
    expect(page.sessions[0].sets[0].id).toBeUndefined();
    const next = await data('get_exercise_history', { exerciseId: squat, timeZone: zone, limit: 1, cursor: page.nextCursor });
    expect(next.sessions.map((s: any) => s.workoutId)).toEqual([first]);
    expect(next.sessions[0].sets.map((s: any) => [s.setNumber, s.weight, s.reps, s.recordType])).toEqual([[1, 60, 8, 'reps'], [2, 65, 6, 'reps']]);
    expect(next.nextCursor).toBeNull();
    expect(next).toMatchObject({ source: 'syncedCloud', weightUnit: 'kg', timeZone: zone });
  });
  it('finishedOnly 排除未结束训练，元数据按需返回条目与组ID', async () => {
    const finished = await data('get_exercise_history', { exerciseId: squat, timeZone: zone, finishedOnly: true, includeSetMetadata: true });
    expect(finished.sessions.map((s: any) => s.workoutId)).toEqual([first]);
    const row = finished.sessions[0].sets[0];
    expect(row).toMatchObject({ setNumber: 1, completedAt: '2026-10-01T01:05:00.000Z' });
    expect(row.entryId).toBeGreaterThan(0); expect(row.id).toBeGreaterThan(0);
    expect((await data('get_exercise_history', { exerciseId: bench, timeZone: zone, limit: 20 })).sessions).toHaveLength(3);
  });
  it('不可见动作、非法参数报错，没有记录的动作返回空列表', async () => {
    const hidden = await call('get_exercise_history', { exerciseId: foreign, timeZone: zone });
    expect(hidden.isError).toBe(true); expect(hidden.content[0].text).toBe('动作不存在');
    for (const args of [{ exerciseId: squat, timeZone: zone, limit: 21 }, { exerciseId: squat, timeZone: 'Mars/Base' }, { exerciseId: squat }, { exerciseId: squat, timeZone: zone, userId: 1 }]) {
      const result = await call('get_exercise_history', args);
      expect(result.isError === true || result.error !== undefined, JSON.stringify(args)).toBe(true);
    }
    const untrained = (await prisma.exercise.findFirstOrThrow({ where: { name: '硬拉', isSystem: true } })).id;
    expect(await data('get_exercise_history', { exerciseId: untrained, timeZone: zone })).toMatchObject({ sessions: [], nextCursor: null });
  });
});

describe('MCP 动作按ID读取', () => {
  it('ids 直接返回可见动作及休息覆盖，missingIds 只列不可见ID', async () => {
    await prisma.exerciseSetting.create({ data: { userId: a.id, exerciseId: bench, restSeconds: 150 } });
    const output = await data('list_exercises', { ids: [bench, squat, foreign, 2147483000] });
    expect(output.exercises.map((e: any) => e.id)).toEqual([squat, bench].sort((x, y) => x - y));
    expect(output.exercises.find((e: any) => e.id === bench).restSeconds).toBe(150);
    expect(output.missingIds).toEqual([foreign, 2147483000]);
    const filtered = await data('list_exercises', { ids: [bench, squat], query: '卧推' });
    expect(filtered.exercises.map((e: any) => e.id)).toEqual([bench]); expect(filtered.missingIds).toEqual([]);
    const paged = await data('list_exercises', { ids: [bench, squat], limit: 1 });
    const rest = await data('list_exercises', { ids: [bench, squat], limit: 1, afterId: paged.nextCursor });
    expect([...paged.exercises, ...rest.exercises].map((e: any) => e.id).sort()).toEqual([bench, squat].sort());
    expect(rest.nextCursor).toBeNull();
    expect((await data('list_exercises', { limit: 1 })).missingIds).toBeUndefined();
    const invalid = await call('list_exercises', { ids: Array.from({ length: 51 }, (_, i) => i + 1) });
    expect(invalid.isError === true || invalid.error !== undefined).toBe(true);
  });
});
