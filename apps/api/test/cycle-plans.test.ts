import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { planningToday } from '@jiansheng/shared';
import { scheduleOutput } from '../src/modules/mcp/schemas';
import { prisma } from '../src/db';
import { PrismaClient } from '../src/generated/prisma';
import { lockUser } from '../src/modules/mutate';
import { saveCyclePlan } from '../src/modules/training-days/cycles';
import { authHeader, createUser, getApp, login, opKey, resetDb, type TestUser, mcpToolCall } from './helpers';

const app = await getApp();
let a: TestUser, b: TestUser, push: number, rest: number, foreign: number, token: string;
const clock = new Date('2026-10-13T16:00:00Z'); // UTC+8已到14日
const headers = () => ({ ...authHeader(a), 'x-operation-id': opKey(), 'x-operation-created-at': String(Date.now()) });
const input = () => ({ name: '循环', startDate: '2026-10-13', endDate: '2026-10-20', dayTypeIds: [push, rest, rest] });
const create = () => app.inject({ method: 'POST', url: '/api/training-days/cycles', headers: headers(), payload: input() });
const days = () => prisma.trainingDaySchedule.findMany({ where: { userId: a.id }, orderBy: { date: 'asc' } });
const rpc = (args: object) => mcpToolCall(app, token, 'jianlian_set_schedule', args);
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(clock);
  await resetDb(); a = await createUser(app, 'cycle-a'); b = await createUser(app, 'cycle-b');
  const type = (userId: number, name: string) => prisma.trainingDayType.create({ data: { userId, name, kind: name === '休息' ? 'rest' : 'training', color: '#123456', plan: '说明', notes: '' } });
  push = (await type(a.id, '推')).id; rest = (await type(a.id, '休息')).id; foreign = (await type(b.id, '私人')).id;
  token = (await app.inject({ method: 'POST', url: '/api/mcp-token', headers: authHeader(a) })).json().token;
  for (const date of ['2026-10-13', '2026-10-14']) await prisma.trainingDaySchedule.create({ data: { userId: a.id, dayTypeId: push, date: new Date(date), typeName: '旧', kind: 'training', color: '#123456', plan: '旧说明', notes: '' } });
});
afterEach(() => vi.useRealTimers());

describe('UTC+8循环计划与统一最新写入', () => {
  it('最大366天和长说明一次批量写，不扫描训练表；一年计划含首尾', async () => {
    await prisma.trainingDayType.update({ where: { id: push }, data: { plan: '字'.repeat(4000), notes: '记'.repeat(2000) } });
    const trace = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] });
    const queries: string[] = []; trace.$on('query', event => { queries.push(event.query); });
    try {
      const result = await trace.$transaction(async tx => { await lockUser(tx, a.id); return saveCyclePlan(tx, a.id,
        { name: '全年', startDate: '2026-10-15', endDate: '2027-10-15', dayTypeIds: [push] }); });
      expect(result.assignedDays).toBe(366);
      expect(queries.filter(q => /^INSERT INTO "TrainingDaySchedule"/.test(q))).toHaveLength(1);
      expect(queries.some(q => /"WorkoutSet"|"WorkoutExercise"/.test(q))).toBe(false);
      expect((await days()).at(-1)).toMatchObject({ date: new Date('2027-10-15'), plan: '字'.repeat(4000) });
    } finally { await trace.$disconnect(); }
  });
  it('UTC+8午夜正确，含首尾并按原开始日锚定，不动今天/过去，不写训练', async () => {
    expect(planningToday(new Date('2026-10-13T15:59:59Z'))).toBe('2026-10-13');
    expect(planningToday(clock)).toBe('2026-10-14');
    const before = await days();
    const r = await create(); expect(r.statusCode).toBe(200); expect(r.json()).toMatchObject({ today: '2026-10-14', editableFrom: '2026-10-15', assignedDays: 6 });
    const after = await days(); expect(after.slice(0, 2)).toEqual(before);
    expect(after.slice(2).map(d => d.dayTypeId)).toEqual([rest, push, rest, rest, push, rest]);
    expect(await prisma.workout.count()).toBe(0);
  });
  it('日程读取按实际归属附带循环名称，单日覆盖断开且归档后历史来源保留', async () => {
    const id = (await create()).json().plan.id;
    const other = (await app.inject({ method: 'POST', url: '/api/training-days/cycles', headers: headers(),
      payload: { ...input(), name: '恢复循环', startDate: '2026-10-17', endDate: '2026-10-19' } })).json().plan.id;
    await app.inject({ method: 'PUT', url: '/api/training-days/schedules/2026-10-18', headers: headers(), payload: { dayTypeId: push } });
    async function read(user = a) {
      const response = await app.inject({ url: '/api/training-days/schedules?from=2026-10-13&to=2026-10-21', headers: authHeader(user) });
      expect(response.statusCode).toBe(200); return response.json().schedules;
    }
    const rows = await read();
    expect(rows.map((row: any) => [row.date, row.cyclePlan])).toEqual([
      ['2026-10-13', null], ['2026-10-14', null], ['2026-10-15', { id, name: '循环' }], ['2026-10-16', { id, name: '循环' }],
      ['2026-10-17', { id: other, name: '恢复循环' }], ['2026-10-18', null],
      ['2026-10-19', { id: other, name: '恢复循环' }], ['2026-10-20', { id, name: '循环' }],
    ]);
    expect(await read(b)).toEqual([]);
    vi.setSystemTime(new Date('2026-10-15T16:00:00Z')); // 16日成为今天，15/16保留归档来源。
    const renewed = await login(app, a.username); expect(renewed.status).toBe(200); a.accessToken = renewed.body.accessToken;
    expect((await app.inject({ method: 'DELETE', url: `/api/training-days/cycles/${id}`, headers: headers() })).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/training-days/cycles', headers: authHeader(a) })).json().plans.map((p: any) => p.id)).toEqual([other]);
    const archived = await read();
    expect(archived.filter((row: any) => row.date === '2026-10-15' || row.date === '2026-10-16'))
      .toEqual(rows.filter((row: any) => row.date === '2026-10-15' || row.date === '2026-10-16'));
    expect(archived.some((row: any) => row.date === '2026-10-20')).toBe(false);
    // 即使异常数据把归属指向其他账号，也不返回对方计划名称。
    const privatePlan = await prisma.trainingCyclePlan.create({ data: { userId: b.id, name: '他人私人计划',
      startDate: new Date('2026-10-13'), endDate: new Date('2026-10-20'), dayTypeIds: [foreign] } });
    await prisma.trainingDaySchedule.update({ where: { id: rows[0].id }, data: { cyclePlanId: privatePlan.id } });
    expect((await read())[0].cyclePlan).toBeNull();
  });
  it('MCP四种成功结构不改字段，计数包含覆盖/同值写入且旧回执不代表现态', async () => {
    vi.setSystemTime(new Date('2026-10-15T00:00:00Z'));
    async function success(input: object, operationId = opKey()) {
      const args = { operationId, createdAt: new Date().toISOString(), input }, response = await rpc(args);
      expect(response.error ?? response.result?.isError, JSON.stringify(response)).toBeFalsy();
      const output = response.result.structuredContent;
      expect(JSON.parse(response.result.content[0].text)).toEqual(output); scheduleOutput.parse(output);
      return { args, output };
    }
    const plan = { name: '原相位', startDate: '2026-10-12', endDate: '2026-10-20', dayTypeIds: [push, rest, push, push, rest] };
    const frozen = await days(), first = await success({ action: 'saveCycle', plan });
    expect(Object.keys(first.output).sort()).toEqual(['assignedDays','clearedDays','editableFrom','plan','serverTime','timeZone','today']);
    expect(first.output).toMatchObject({ today: '2026-10-15', editableFrom: '2026-10-16', assignedDays: 5, clearedDays: 0, plan });
    const id = first.output.plan.id;
    expect((await days()).slice(0, 2)).toEqual(frozen);
    expect((await days()).slice(2).map(d => d.dayTypeId)).toEqual([rest, push, rest, push, push]);
    const same = await success({ action: 'saveCycle', planId: id, plan });
    expect(same.output).toMatchObject({ assignedDays: 5, clearedDays: 0 }); // 同值覆盖也计5，不是新增/变化5天。
    const set = await success({ action: 'setDay', date: '2026-10-20', dayTypeId: rest });
    expect(Object.keys(set.output)).toEqual(['schedule']);
    expect(set.output.schedule).toMatchObject({ date: '2026-10-20', dayTypeId: rest, typeName: '休息', kind: 'rest', color: '#123456', plan: '说明', notes: '' });
    expect(Object.keys(set.output.schedule).sort()).toEqual(['color','createdAt','date','dayTypeId','id','kind','notes','plan','typeName','updatedAt']);
    const clear = await success({ action: 'setDay', date: '2026-10-16', dayTypeId: null });
    expect(clear.output).toEqual({ date: '2026-10-16', cleared: true });
    expect((await success({ action: 'setDay', date: '2026-10-16', dayTypeId: null })).output).toEqual(clear.output);
    const shortened = await success({ action: 'saveCycle', planId: id, plan: { ...plan, endDate: '2026-10-17' } });
    expect(shortened.output).toMatchObject({ assignedDays: 2, clearedDays: 2 }); // 18、19删除，20已被单日覆盖而保留。
    const deleted = await success({ action: 'deleteCycle', planId: id });
    expect(Object.keys(deleted.output).sort()).toEqual(['clearedDays','editableFrom','serverTime','timeZone','today']);
    expect(deleted.output).toMatchObject({ today: '2026-10-15', editableFrom: '2026-10-16', clearedDays: 2 });
    expect((await success({ action: 'deleteCycle', planId: id })).output.clearedDays).toBe(0);
    const final = await days(); expect(final.slice(0, 2)).toEqual(frozen); expect(final.at(-1)?.dayTypeId).toBe(rest);
    for (const receipt of [first, same, set, clear, shortened, deleted]) {
      const replay = (await rpc(receipt.args)).result;
      expect(replay.isError).not.toBe(true); expect(replay.structuredContent).toEqual(receipt.output);
      scheduleOutput.parse(replay.structuredContent); expect(await days()).toEqual(final);
    }
    expect(await prisma.workout.count()).toBe(0);
    expect(scheduleOutput.safeParse({}).success).toBe(false);
    expect(scheduleOutput.safeParse({ ...first.output, assignedDays: -1 }).success).toBe(false);
    expect(scheduleOutput.safeParse({ ...clear.output, schedule: set.output.schedule }).success).toBe(false);
  });
  it('App→MCP→App循环再保存均覆盖；旧MCP/App回执重放不覆盖新值', async () => {
    const originalHeaders = headers();
    const r = await app.inject({ method: 'POST', url: '/api/training-days/cycles', headers: originalHeaders, payload: input() });
    const id = r.json().plan.id;
    const args = { operationId: opKey(), createdAt: clock.toISOString(), input: { action: 'setDay', date: '2026-10-15', dayTypeId: push } };
    expect((await rpc(args)).result.isError).not.toBe(true);
    expect((await days())[2]).toMatchObject({ dayTypeId: push, cyclePlanId: null });
    expect((await app.inject({ method: 'PUT', url: `/api/training-days/cycles/${id}`, headers: headers(), payload: input() })).statusCode).toBe(200);
    expect((await days())[2]).toMatchObject({ dayTypeId: rest, cyclePlanId: id });
    await rpc(args); expect((await days())[2]!.dayTypeId).toBe(rest);
    await rpc({ ...args, operationId: opKey() });
    await app.inject({ method: 'POST', url: '/api/training-days/cycles', headers: originalHeaders, payload: input() });
    expect((await days())[2]!.dayTypeId).toBe(push);
    expect(await prisma.trainingCyclePlan.count()).toBe(1);
  });
  it('缩短与删除只清理仍属于本计划的未来，后写的单日保留', async () => {
    const id = (await create()).json().plan.id;
    await rpc({ operationId: opKey(), createdAt: clock.toISOString(), input: { action: 'setDay', date: '2026-10-20', dayTypeId: push } });
    const r = await app.inject({ method: 'PUT', url: `/api/training-days/cycles/${id}`, headers: headers(), payload: { ...input(), endDate: '2026-10-16' } });
    expect(r.json().clearedDays).toBe(3);
    const old = (await days()).slice(0,2);
    expect((await app.inject({ method: 'DELETE', url: `/api/training-days/cycles/${id}`, headers: headers() })).statusCode).toBe(200);
    expect((await days()).slice(0,2)).toEqual(old);
    expect((await days()).map(d => d.date.toISOString().slice(0,10))).toEqual(['2026-10-13','2026-10-14','2026-10-20']);
    expect((await app.inject({ url: '/api/training-days/cycles', headers: authHeader(a) })).json().plans).toEqual([]);
  });
  it('拒绝今天/过去单日设置和清空；未来文本更新不污染冻结快照', async () => {
    const before = await days(); await create();
    for (const date of ['2026-10-13','2026-10-14']) for (const method of ['PUT','DELETE'] as const) {
      expect((await app.inject({ method, url: `/api/training-days/schedules/${date}`, headers: headers(), ...(method === 'PUT' ? { payload: { dayTypeId: rest } } : {}) })).statusCode).toBe(400);
    }
    await app.inject({ method: 'PATCH', url: `/api/training-days/types/${push}`, headers: headers(), payload: { plan: '新说明' } });
    expect((await days()).slice(0,2)).toEqual(before);
    expect((await days()).filter(d => d.dayTypeId === push && d.date > new Date('2026-10-14')).every(d => d.plan === '新说明')).toBe(true);
  });
  it('跨账号类型/计划、停用类型、非法范围均拒绝且无部分落库', async () => {
    const id = (await create()).json().plan.id;
    for (const patch of [{ dayTypeIds: [foreign] }, { dayTypeIds: [] }, { startDate: '2026-02-30' }, { endDate: '2026-10-14' }, { endDate: '2027-10-14' }]) {
      const before = await days(); expect((await app.inject({ method: 'PUT', url: `/api/training-days/cycles/${id}`, headers: headers(), payload: { ...input(), ...patch } })).statusCode).toBeGreaterThanOrEqual(400); expect(await days()).toEqual(before);
    }
    expect((await app.inject({ method: 'DELETE', url: `/api/training-days/cycles/${id}`, headers: { ...headers(), ...authHeader(b) } })).statusCode).toBe(404);
    await prisma.trainingDayType.update({ where: { id: rest }, data: { isActive: false } });
    expect((await create()).statusCode).toBe(404);
  });
  it('请求过期、回执参数变化、撤销Token均拒绝', async () => {
    const args = { operationId: opKey(), createdAt: clock.toISOString(), input: { action: 'saveCycle', plan: input() } };
    expect((await rpc(args)).result.isError).not.toBe(true);
    expect((await rpc({ ...args, input: { ...args.input, plan: { ...input(), name: '另一内容' } } })).result.isError).toBe(true);
    expect((await rpc({ ...args, operationId: opKey(), createdAt: '2026-10-01T00:00:00Z' })).result.isError).toBe(true);
    await prisma.mcpToken.update({ where: { userId: a.id }, data: { revokedAt: new Date() } });
    const response = await app.inject({ method: 'POST', url: '/mcp', headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' }, payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' } }); expect(response.statusCode).toBe(401);
  });
  it('等待锁时跨UTC+8午夜，按锁后日期拒绝刚变成今天的单日安排', async () => {
    let acquired!: () => void, release!: () => void;
    const ready = new Promise<void>(r => { acquired = r; }), proceed = new Promise<void>(r => { release = r; });
    const blocker = prisma.$transaction(async tx => { await lockUser(tx, a.id); acquired(); await proceed; });
    await ready;
    const args = { operationId: opKey(), createdAt: clock.toISOString(), input: { action: 'setDay', date: '2026-10-15', dayTypeId: push } };
    const original = prisma.mcpToken.findUnique.bind(prisma.mcpToken);
    let authorized!: () => void;
    const authReady = new Promise<void>(r => { authorized = r; });
    const spy = vi.spyOn(prisma.mcpToken, 'findUnique').mockImplementationOnce(queryArgs => {
      const query = original(queryArgs); void query.then(() => authorized()); return query;
    });
    try {
      const call = rpc(args); await authReady;
      vi.setSystemTime(new Date('2026-10-14T16:00:00Z')); release(); await blocker;
      expect((await call).result.isError).toBe(true);
    } finally { release(); spy.mockRestore(); }
    expect(await prisma.trainingDaySchedule.count({ where: { userId: a.id } })).toBe(2);
  });
  it('App鉴权通过后等待用户锁，撤销会话阻止迟到排期', async () => {
    let acquired!: () => void, authorized!: () => void, release!: () => void;
    const ready = new Promise<void>(r => { acquired = r; }), authReady = new Promise<void>(r => { authorized = r; }), proceed = new Promise<void>(r => { release = r; });
    const blocker = prisma.$transaction(async tx => {
      await lockUser(tx, a.id); acquired(); await proceed;
      await tx.session.updateMany({ where: { userId: a.id }, data: { revokedAt: new Date() } });
    });
    await ready;
    const original = prisma.session.findFirst.bind(prisma.session);
    const spy = vi.spyOn(prisma.session, 'findFirst').mockImplementationOnce(args => {
      const query = original(args); void query.then(() => authorized()); return query;
    });
    try {
      const request = create(); await authReady; release(); await blocker;
      expect((await request).statusCode).toBe(401);
      expect(await prisma.trainingCyclePlan.count()).toBe(0);
    } finally { release(); spy.mockRestore(); }
  });
  it('没有可用回执的过期App请求拒绝，而不是重新覆盖新安排', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/training-days/cycles',
      headers: { ...headers(), 'x-operation-created-at': String(clock.getTime() - 7 * 86400000) }, payload: input() });
    expect(r.statusCode).toBe(409); expect(await prisma.trainingCyclePlan.count()).toBe(0);
  });
  it('事务失败整批回滚；并发排期不会混合两个循环', async () => {
    const before = await days();
    await expect(prisma.$transaction(async tx => { await lockUser(tx, a.id); await saveCyclePlan(tx, a.id, input()); throw Error('rollback'); })).rejects.toThrow('rollback');
    expect(await days()).toEqual(before); expect(await prisma.trainingCyclePlan.count()).toBe(0);
    const rs = await Promise.all([create(), app.inject({ method: 'POST', url: '/api/training-days/cycles', headers: headers(), payload: { ...input(), dayTypeIds: [push] } })]);
    expect(rs.every(r => r.statusCode === 200)).toBe(true);
    const future = (await days()).slice(2); expect(new Set(future.map(d => d.cyclePlanId)).size).toBe(1);
  });
});

describe('循环计划与日类型ID边界', () => {
  it('超出PG Int32的路径ID直接400，不进入数据库', async () => {
    const big = 2147483648;
    for (const [method, url, payload] of [['PUT', `/api/training-days/cycles/${big}`, input()], ['DELETE', `/api/training-days/cycles/${big}`, undefined],
      ['PATCH', `/api/training-days/types/${big}`, { name: '超界' }]] as const) {
      const r = await app.inject({ method, url, headers: headers(), ...(payload === undefined ? {} : { payload }) });
      expect(r.statusCode, `${method} ${url} ${r.body}`).toBe(400);
    }
  });
});
