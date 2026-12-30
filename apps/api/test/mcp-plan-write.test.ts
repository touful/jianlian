import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { PrismaClient } from '../src/generated/prisma';
import { prisma } from '../src/db';
import { lockUser } from '../src/modules/mutate';
import { updateTrainingDayType } from '../src/modules/training-days/service';
import { updateDayTypeText } from '../src/modules/mcp/writes';
import { authHeader, createUser, getApp, opKey, resetDb, type TestUser, mcpToolCall } from './helpers';

let a: TestUser, b: TestUser, token: string, typeId: number, foreignId: number, version: string;
const app = await getApp();
const rpc = (args: object) => mcpToolCall(app, token, 'jianlian_update_day_type_text', args);
const write = (patch: object) => rpc({ dayTypeId: typeId, expectedUpdatedAt: version, ...patch });
const types = () => prisma.trainingDayType.findMany({ orderBy: { id: 'asc' } });
const schedules = () => prisma.trainingDaySchedule.findMany({ orderBy: { id: 'asc' } });
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-14T00:00:00Z'));
  await resetDb(); a = await createUser(app, 'mcp-text-a'); b = await createUser(app, 'mcp-text-b');
  const type = await prisma.trainingDayType.create({ data: { userId: a.id, name: '练背日', kind: 'training', color: '#123456', plan: '计划A', notes: '备注A' } });
  typeId = type.id; version = type.updatedAt.toISOString();
  foreignId = (await prisma.trainingDayType.create({ data: { userId: b.id, name: '练背日', kind: 'training', color: '#abcdef', plan: 'B私人计划', notes: 'B私人备注' } })).id;
  for (const [userId, dayTypeId, date, plan, notes] of [[a.id, typeId, '2026-09-13', '计划A', '备注A'], [a.id, typeId, '2027-01-01', '计划A', '备注A'],
    [b.id, foreignId, '2026-09-13', 'B私人计划', 'B私人备注']] as const) {
    await prisma.trainingDaySchedule.create({ data: { userId, dayTypeId, date: new Date(date), typeName: '练背日', kind: 'training', color: '#123456', plan, notes } });
  }
  const ex = await prisma.exercise.findFirstOrThrow({ where: { isSystem: true } });
  await prisma.workout.create({ data: { userId: a.id, startedAt: new Date('2026-09-13T01:00:00Z'), exercises: { create: {
    exerciseId: ex.id, order: 1, sets: { create: { weight: 40, reps: 8, setNumber: 1 } },
  } } } });
  token = (await app.inject({ method: 'POST', url: '/api/mcp-token', headers: authHeader(a) })).json().token;
});
afterEach(() => vi.useRealTimers());
afterAll(async () => { vi.restoreAllMocks(); await resetDb(); });

describe('MCP日类型文本更新', () => {
  it('计划和备注仅覆盖未来日期，过去训练与其他用户完全保持', async () => {
    const before = await schedules(), training = JSON.stringify(await prisma.workout.findMany({ include: { exercises: { include: { sets: true } } } }));
    const result = await write({ plan: '计划B\n动作详细说明', notes: '简短备注B' });
    expect(result.result.isError).not.toBe(true);
    expect(result.result.structuredContent).toMatchObject({ dayTypeId: typeId, name: '练背日', changed: true });
    expect(Object.keys(result.result.structuredContent).sort()).toEqual(['changed','dayTypeId','name','updatedAt']);
    const after = await schedules();
    for (let i = 0; i < after.length; i++) {
      if (after[i]!.userId === a.id && after[i]!.date > new Date('2026-10-14')) {
        expect(after[i]).toMatchObject({ plan: '计划B\n动作详细说明', notes: '简短备注B' });
        const { plan: _p, notes: _n, updatedAt: _u, ...old } = before[i]!;
        const { plan: _pp, notes: _nn, updatedAt: _uu, ...updated } = after[i]!;
        expect(updated).toEqual(old);
      } else expect(after[i]).toEqual(before[i]);
    }
    expect(JSON.stringify(await prisma.workout.findMany({ include: { exercises: { include: { sets: true } } } }))).toBe(training);
  });
  it.each([{ plan: '只改计划B' }, { notes: '只改备注B' }, { plan: '', notes: '' }])('部分字段和空字符串明确处理 %j', async patch => {
    expect((await write(patch)).result.isError).not.toBe(true);
    const expected = { plan: 'plan' in patch ? patch.plan : '计划A', notes: 'notes' in patch ? patch.notes : '备注A' };
    expect(await prisma.trainingDayType.findUnique({ where: { id: typeId } })).toMatchObject(expected);
    expect((await schedules()).filter(s => s.userId === a.id && s.date > new Date('2026-10-14')).every(s => s.plan === expected.plan && s.notes === expected.notes)).toBe(true);
  });
  it.each(['name','kind','color','isActive','userId','date','dayTypeIds'])('拒绝夹带字段 %s，数据库保持原样', async field => {
    const before = await types(); const res = await write({ plan: '不应保存', [field]: '伪造' });
    expect(res.error ?? res.result?.isError).toBeTruthy(); expect(await types()).toEqual(before);
  });
  it('不存在及其他用户ID均不可修改', async () => {
    const before = await types();
    for (const id of [foreignId,2147483647]) expect((await write({ dayTypeId: id, plan: '非法' })).result.isError).toBe(true);
    expect(await types()).toEqual(before);
  });
  it('缺少文本、版本、非法时间、null与超长文本均拒绝', async () => {
    const before = await types();
    for (const patch of [{}, { plan: 'B', expectedUpdatedAt: undefined }, { plan: 'B', expectedUpdatedAt: 'bad' },
      { plan: null }, { notes: null }, { plan: '字'.repeat(4001) }, { notes: '字'.repeat(2001) }]) {
      const r = await write(patch); expect(r.error ?? r.result?.isError).toBeTruthy();
    }
    expect(await types()).toEqual(before);
  });
  it('响应丢失后用原参数重试不再改时间，A/B/A迟到重试不能覆盖新内容', async () => {
    const first = (await write({ plan: '计划B' })).result.structuredContent;
    const snapshot = await schedules();
    const retry = (await write({ plan: '计划B' })).result.structuredContent;
    expect(retry).toMatchObject({ changed: false, updatedAt: first.updatedAt }); expect(await schedules()).toEqual(snapshot);
    await prisma.$transaction(tx => updateTrainingDayType(tx, a.id, typeId, { plan: '计划C' }, first.updatedAt));
    const stale = await write({ plan: '计划B' }); expect(stale.result.isError).toBe(true);
    expect(stale.result.content[0].text).toContain('重新读取');
    expect(await prisma.trainingDayType.findUnique({ where: { id: typeId } })).toMatchObject({ plan: '计划C' });
  });
  it('并发旧版本只成功一次，类型与日期不会出现两种说明', async () => {
    const rs = await Promise.all([write({ plan: '并发B' }),write({ plan: '并发C' })]);
    expect(rs.filter(r => !r.result.isError)).toHaveLength(1);
    const type = await prisma.trainingDayType.findUniqueOrThrow({ where: { id: typeId } });
    expect((await schedules()).filter(s => s.userId === a.id && s.date > new Date('2026-10-14')).every(s => s.plan === type.plan)).toBe(true);
  });
  it('App写入复用覆盖逻辑，并拒绝旧手机表单覆盖MCP新说明', async () => {
    await write({ plan: 'AI新版B' });
    const headers = { ...authHeader(a), 'x-operation-id': opKey() };
    const stale = await app.inject({ method: 'PATCH', url: `/api/training-days/types/${typeId}`, headers,
      payload: { plan: '旧表单A', expectedUpdatedAt: version } });
    expect(stale.statusCode).toBe(409);
    const current = await prisma.trainingDayType.findUniqueOrThrow({ where: { id: typeId } });
    expect((await app.inject({ method: 'PATCH', url: `/api/training-days/types/${typeId}`, headers: { ...headers, 'x-operation-id': opKey() },
      payload: { notes: '手机新备注', expectedUpdatedAt: current.updatedAt.toISOString() } })).statusCode).toBe(200);
    expect((await schedules()).filter(s => s.userId === a.id && s.date > new Date('2026-10-14')).every(s => s.plan === 'AI新版B' && s.notes === '手机新备注')).toBe(true);
  });
  it('完整更新后事务异常，类型与全部日期一同回滚', async () => {
    const before = await types(), days = await schedules();
    await expect(prisma.$transaction(async tx => { await lockUser(tx, a.id); await updateTrainingDayType(tx, a.id, typeId, { plan: '应回滚' }); throw new Error('模拟提交前失败'); })).rejects.toThrow('模拟提交前失败');
    expect(await types()).toEqual(before); expect(await schedules()).toEqual(days);
  });
  it('外层鉴权通过后撤销Token，等待用户锁的迟到写入仍拒绝', async () => {
    let locked!: () => void, ready!: () => void, release!: () => void;
    const acquired = new Promise<void>(r => { locked = r; }), authorized = new Promise<void>(r => { ready = r; }), proceed = new Promise<void>(r => { release = r; });
    const blocker = prisma.$transaction(async tx => { await lockUser(tx, a.id); locked(); await proceed; await tx.mcpToken.update({ where: { userId: a.id }, data: { revokedAt: new Date() } }); });
    await acquired;
    const original = prisma.mcpToken.findUnique.bind(prisma.mcpToken);
    const spy = vi.spyOn(prisma.mcpToken, 'findUnique').mockImplementationOnce(args => { const pending = original(args); void pending.then(() => ready()); return pending; });
    try {
      const call = write({ plan: '不应写入' }); await authorized; release(); await blocker;
      expect((await call).result.isError).toBe(true);
      expect(await prisma.trainingDayType.findUnique({ where: { id: typeId } })).toMatchObject({ plan: '计划A' });
    } finally { release(); spy.mockRestore(); }
  });
  it('多日期仍只批量写一次，不读取训练组；最大文本完整保存但响应简短', async () => {
    await prisma.trainingDaySchedule.createMany({ data: Array.from({ length: 70 }, (_, i) => ({ userId: a.id, dayTypeId: typeId,
      date: new Date(Date.UTC(2027,1,i+1)), typeName: '练背日', kind: 'training', color: '#123456', plan: '计划A', notes: '备注A' })) });
    const trace = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] }), queries: string[] = [];
    trace.$on('query', event => { queries.push(event.query); });
    try {
      const result = await updateDayTypeText(trace, a.id, `Bearer ${token}`, { dayTypeId: typeId, expectedUpdatedAt: version, plan: '字'.repeat(4000), notes: '记'.repeat(2000) });
      expect(JSON.stringify(result).length).toBeLessThan(200);
      expect(queries.filter(q => /^UPDATE.*"TrainingDaySchedule"/.test(q))).toHaveLength(1);
      expect(queries.some(q => /"WorkoutSet"|"WorkoutExercise"/.test(q))).toBe(false);
      expect(await prisma.trainingDaySchedule.count({ where: { userId: a.id, plan: '字'.repeat(4000), notes: '记'.repeat(2000) } })).toBe(71);
    } finally { await trace.$disconnect(); }
  });
  it('发布对齐只覆盖关联文本，孤立安排保持；重复对齐无变化', async () => {
    await prisma.trainingDayType.update({ where: { id: typeId }, data: { plan: '当前B', notes: '当前备注B' } });
    await prisma.trainingDaySchedule.create({ data: { userId: a.id, date: new Date('2026-11-01'), typeName: '无关联旧日', kind: 'rest', color: '#abcdef', plan: '孤立说明', notes: '保持' } });
    const orphan = await prisma.trainingDaySchedule.findFirstOrThrow({ where: { dayTypeId: null } });
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL }); await client.connect();
    try {
      const sql = readFileSync(new URL('./fixtures/day-type.sql', import.meta.url), 'utf8').replace(/^\\set.*$/m,'');
      await client.query(sql); const after = await schedules(); await client.query(sql);
      expect(await schedules()).toEqual(after);
      expect(after.filter(s => s.userId === a.id && s.dayTypeId === typeId).every(s => s.plan === '当前B' && s.notes === '当前备注B')).toBe(true);
      expect(after.find(s => s.id === orphan.id)).toEqual(orphan);
      expect(after.find(s => s.userId === b.id)).toMatchObject({ plan: 'B私人计划' });
    } finally { await client.end(); }
  });
});
