import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/db';
import { lockUser } from '../src/modules/mutate';
import { authHeader, createUser, getApp, opKey, resetDb, type TestUser, mcpToolCall } from './helpers';

const app = await getApp();
let a: TestUser, b: TestUser, token: string, exerciseId: number, ownId: number, foreignId: number, deletedId: number;
const call = (args: object, name = 'jianlian_update_rest_settings') => mcpToolCall(app, token, name, args);
const input = (patch: object = {}) => ({ operationId: opKey(), createdAt: new Date().toISOString(), ...patch });
const settings = () => prisma.exerciseSetting.findMany({ orderBy: { id: 'asc' } });
function expectReplay(actual: any, first: any) {
  expect(actual.isError).not.toBe(true);
  expect(actual.structuredContent).toEqual(first.structuredContent);
  // PostgreSQL JSONB可重排属性，不能将文本键序不同误判成快照变化。
  expect(JSON.parse(actual.content[0].text)).toEqual(first.structuredContent);
}
beforeEach(async () => {
  await resetDb(); a = await createUser(app, 'rest-mcp-a'); b = await createUser(app, 'rest-mcp-b');
  exerciseId = (await prisma.exercise.findFirstOrThrow({ where: { isSystem: true } })).id;
  ownId = (await prisma.exercise.create({ data: { name: '本人的休息动作', category: '腿', userId: a.id } })).id;
  foreignId = (await prisma.exercise.create({ data: { name: '他人的休息动作', category: '腿', userId: b.id } })).id;
  deletedId = (await prisma.exercise.create({ data: { name: '已删除动作', category: '腿', userId: a.id, deletedAt: new Date() } })).id;
  token = (await app.inject({ method: 'POST', url: '/api/mcp-token', headers: authHeader(a) })).json().token;
});
afterAll(async () => { vi.restoreAllMocks(); await resetDb(); });

describe('MCP组间歇设置', () => {
  it('原子修改默认值及本人动作覆盖，公开回读一致且不改训练/共享目录/他人', async () => {
    await prisma.exerciseSetting.create({ data: { userId: b.id, exerciseId, restSeconds: 70 } });
    await prisma.workout.create({ data: { userId: a.id, exercises: { create: { exerciseId, order: 1,
      sets: { create: { weight: 40, reps: 8, setNumber: 1 } } } } } });
    const training = await prisma.workout.findMany({ include: { exercises: { include: { sets: true } } } });
    const catalog = await prisma.exercise.findMany({ orderBy: { id: 'asc' } });
    const args = input({ defaultRestSeconds: 120, exercises: [{ exerciseId, restSeconds: 180 }, { exerciseId: ownId, restSeconds: null }] });
    const r = (await call(args)).result;
    expect(r.isError, JSON.stringify(r)).not.toBe(true);
    expect(r.structuredContent).toEqual({ operationId: args.operationId, defaultRestSeconds: 120,
      exercises: [{ exerciseId, restSeconds: 180, effectiveRestSeconds: 180 }, { exerciseId: ownId, restSeconds: null, effectiveRestSeconds: 120 }] });
    expect(JSON.parse(r.content[0].text)).toEqual(r.structuredContent);
    expect(await prisma.user.findUnique({ where: { id: a.id } })).toMatchObject({ defaultRestSeconds: 120 });
    expect(await prisma.user.findUnique({ where: { id: b.id } })).toMatchObject({ defaultRestSeconds: 90 });
    expect(await settings()).toEqual(expect.arrayContaining([expect.objectContaining({ userId: b.id, restSeconds: 70 })]));
    expect(await prisma.exercise.findMany({ orderBy: { id: 'asc' } })).toEqual(catalog);
    expect(await prisma.workout.findMany({ include: { exercises: { include: { sets: true } } } })).toEqual(training);
    const rest = (await call({ query: '本人的休息动作' }, 'jianlian_list_exercises')).result.structuredContent;
    expect(rest).toMatchObject({ defaultRestSeconds: 120, exercises: [{ id: ownId, restSeconds: null }] });
    expect((await app.inject({ url: '/api/auth/me', headers: authHeader(a) })).json().user.defaultRestSeconds).toBe(120);
  });
  it('null仅清指定动作覆盖；省略默认或动作字段不改变其他项，10/600边界可用', async () => {
    for (const seconds of [10, 600]) expect((await call(input({ defaultRestSeconds: seconds }))).result.isError).not.toBe(true);
    await call(input({ exercises: [{ exerciseId, restSeconds: 10 }, { exerciseId: ownId, restSeconds: 600 }] }));
    const r = (await call(input({ exercises: [{ exerciseId, restSeconds: null }] }))).result;
    expect(r.structuredContent).toMatchObject({ defaultRestSeconds: 600, exercises: [{ exerciseId, restSeconds: null, effectiveRestSeconds: 600 }] });
    expect(await settings()).toMatchObject([{ exerciseId: ownId, restSeconds: 600 }]);
  });
  it('原ID返回原快照，不覆盖后来的App设置；异内容冲突，跨工具ID也不复用', async () => {
    const args = input({ defaultRestSeconds: 120, exercises: [{ exerciseId, restSeconds: 180 }] });
    const first = (await call(args)).result;
    expect(first.isError).not.toBe(true);
    expect((await app.inject({ method: 'PATCH', url: '/api/auth/me', headers: authHeader(a), payload: { defaultRestSeconds: 60 } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PUT', url: `/api/exercises/${exerciseId}`, headers: { ...authHeader(a), 'x-operation-id': opKey() }, payload: { restSeconds: 90 } })).statusCode).toBe(200);
    expectReplay((await call(args)).result, first);
    expect(await prisma.user.findUnique({ where: { id: a.id } })).toMatchObject({ defaultRestSeconds: 60 });
    expect(await settings()).toMatchObject([{ exerciseId, restSeconds: 90 }]);
    expect((await call({ ...args, defaultRestSeconds: 180 })).result.isError).toBe(true);
    expect((await call({ operationId: args.operationId, createdAt: args.createdAt,
      input: { action: 'setDay', date: '2099-01-01', dayTypeId: null } }, 'jianlian_set_schedule')).result.isError).toBe(true);
    expect(await prisma.workoutMutation.count({ where: { userId: a.id, key: args.operationId } })).toBe(1);
  });
  it('他人/已删除/不存在动作导致整批回滚，包括默认和此前的合法项', async () => {
    for (const badId of [foreignId, deletedId, 2147483647]) {
      const r = await call(input({ defaultRestSeconds: 120, exercises: [{ exerciseId, restSeconds: 180 }, { exerciseId: badId, restSeconds: 90 }] }));
      expect(r.result.isError, JSON.stringify(r)).toBe(true);
      expect(await prisma.user.findUnique({ where: { id: a.id } })).toMatchObject({ defaultRestSeconds: 90 });
      expect(await settings()).toEqual([]); expect(await prisma.workoutMutation.count({ where: { userId: a.id } })).toBe(0);
    }
  });
  it('严格拒绝越界/浮点/字符串/额外字段/重复ID/空更新及超过50动作，不产生回执', async () => {
    const bad = [{}, { defaultRestSeconds: null }, ...[0, 9, 601, 10.5, '90', true].map(defaultRestSeconds => ({ defaultRestSeconds })),
      { userId: b.id, defaultRestSeconds: 90 }, { exercises: [] },
      ...[0, 9, 601, 10.5, '90', true].map(restSeconds => ({ exercises: [{ exerciseId, restSeconds }] })),
      { exercises: [{ exerciseId: 2147483648, restSeconds: 90 }] }, { exercises: [{ exerciseId: -1, restSeconds: 90 }] },
      { exercises: [{ exerciseId, restSeconds: 90, name: '不应改名' }] },
      { exercises: [{ exerciseId, restSeconds: 90 }, { exerciseId, restSeconds: null }] },
      { exercises: Array.from({ length: 51 }, (_, i) => ({ exerciseId: i + 1, restSeconds: 90 })) }];
    for (const patch of bad) { const r = await call(input(patch)); expect(r.result?.isError ?? Boolean(r.error), JSON.stringify(patch)).toBe(true); }
    expect(await settings()).toEqual([]); expect(await prisma.workoutMutation.count({ where: { userId: a.id } })).toBe(0);
  });
  it('过期新写/未来时间拒绝，已成功操作过六天仍返回原结果', async () => {
    const args = input({ defaultRestSeconds: 120 }); const first = (await call(args)).result; expect(first.isError).not.toBe(true);
    for (const age of [7 * 86400000, -660000]) expect((await call(input({ defaultRestSeconds: 180, createdAt: new Date(Date.now() - age).toISOString() }))).result.isError).toBe(true);
    vi.useFakeTimers({ toFake: ['Date'] });
    try { vi.setSystemTime(new Date(Date.now() + 7 * 86400000)); expectReplay((await call(args)).result, first); }
    finally { vi.useRealTimers(); }
  });
  it('同操作并发只提交一次；50个动作批量合法，不重启或触及训练', async () => {
    await prisma.exercise.createMany({ data: Array.from({ length: 50 }, (_, i) => ({ userId: a.id, name: `休息动作${i}`, category: '腿' })) });
    const ids = await prisma.exercise.findMany({ where: { userId: a.id, name: { startsWith: '休息动作' } }, orderBy: { id: 'asc' }, select: { id: true } });
    const args = input({ defaultRestSeconds: 180, exercises: ids.map(e => ({ exerciseId: e.id, restSeconds: 120 })) });
    const rs = await Promise.all([call(args), call(args)]);
    expect(rs[0].result.isError, JSON.stringify(rs[0])).not.toBe(true); expectReplay(rs[1].result, rs[0].result);
    expect(await prisma.workoutMutation.count({ where: { userId: a.id, key: args.operationId } })).toBe(1);
    expect(await settings()).toHaveLength(50);
  });
  it('外层鉴权通过后撤销Token，等待用户锁的迟到设置仍拒绝', async () => {
    let locked!: () => void, ready!: () => void, release!: () => void;
    const acquired = new Promise<void>(r => { locked = r; }), authorized = new Promise<void>(r => { ready = r; }), proceed = new Promise<void>(r => { release = r; });
    const blocker = prisma.$transaction(async tx => { await lockUser(tx, a.id); locked(); await proceed;
      await tx.mcpToken.update({ where: { userId: a.id }, data: { revokedAt: new Date() } }); });
    await acquired;
    const original = prisma.mcpToken.findUnique.bind(prisma.mcpToken);
    const spy = vi.spyOn(prisma.mcpToken, 'findUnique').mockImplementationOnce(args => { const pending = original(args); void pending.then(() => ready()); return pending; });
    try {
      const pending = call(input({ defaultRestSeconds: 120, exercises: [{ exerciseId, restSeconds: 180 }] }));
      await authorized; release(); await blocker; expect((await pending).result.isError).toBe(true);
      expect(await prisma.user.findUnique({ where: { id: a.id } })).toMatchObject({ defaultRestSeconds: 90 });
      expect(await settings()).toEqual([]); expect(await prisma.workoutMutation.count({ where: { userId: a.id } })).toBe(0);
    } finally { release(); spy.mockRestore(); }
  });
  it('回执配额拒绝时设置全部回滚，原已成功操作仍可确认', async () => {
    const args = input({ defaultRestSeconds: 120 }); const first = (await call(args)).result; expect(first.isError).not.toBe(true);
    await prisma.receiptBudget.updateMany({ where: { scope: 'minute' }, data: { count: 600 } });
    expect((await call(input({ defaultRestSeconds: 180, exercises: [{ exerciseId, restSeconds: 180 }] }))).result.isError).toBe(true);
    expect(await prisma.user.findUnique({ where: { id: a.id } })).toMatchObject({ defaultRestSeconds: 120 });
    expect(await settings()).toEqual([]); expectReplay((await call(args)).result, first);
  });
});
