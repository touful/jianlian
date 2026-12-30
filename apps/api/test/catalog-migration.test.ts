import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { prisma } from '../src/db';
import { seedExercises, SYSTEM_EXERCISES } from '../prisma/seed-data';
import { CATALOG_EXPANSION } from '../prisma/catalog-expansion';
import { resetDb, getApp, createUser, authHeader } from './helpers';

const sql = readFileSync(new URL('./fixtures/catalog.sql', import.meta.url), 'utf8');
const testUrl = new URL(process.env.DATABASE_URL ?? '');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(testUrl.hostname) || testUrl.pathname !== '/jiansheng_security_test') {
  throw new Error('目录迁移测试仅允许回环隔离库 jiansheng_security_test');
}
async function apply(text = sql) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try { return await client.query(text); }
  finally { await client.end(); }
}
async function fixture() {
  const app = await getApp();
  const owner = await createUser(app, 'fixture-owner');
  const other = await createUser(app, 'catalog-other');
  const actions = await Promise.all([
    ['测试内收甲', '腿'], ['测试腿举乙', '腿'], ['测试推胸丙', '胸'], ['测试推肩丁', '肩'], ['辅助引体向上', '背'],
  ].map(([name, category]) => prisma.exercise.create({ data: { name: name!, category: category!, userId: owner.id } })));
  const source = actions[0]!;
  const target = await prisma.exercise.findFirstOrThrow({ where: { name: '器械髋内收', isSystem: true } });
  for (const [index, count] of [4, 4, 4, 3, 3].entries()) {
    await prisma.workout.create({ data: { userId: owner.id, startedAt: new Date(`2026-10-0${index + 1}T02:00:00Z`), exercises: { create: {
      exerciseId: source.id, order: 1, sets: { create: Array.from({ length: count }, (_, i) => ({ weight: 40 + i * 2.5, reps: 10 - i, setNumber: i + 1 })) },
    } } } });
  }
  await prisma.workout.create({ data: { userId: owner.id, exercises: { create: { exerciseId: actions[1]!.id, order: 1, sets: { create: { weight: 100, reps: 10, setNumber: 1 } } } } } });
  await prisma.exerciseSetting.create({ data: { userId: owner.id, exerciseId: source.id, restSeconds: 120 } });
  await prisma.exerciseSetting.create({ data: { userId: owner.id, exerciseId: actions[1]!.id, restSeconds: 180 } });
  const foreign = await prisma.exercise.create({ data: { name: '测试内收甲', category: '腿', userId: other.id } });
  const template = await prisma.workoutTemplate.create({ data: { userId: owner.id, name: '旧模板', exerciseIds: [actions[1]!.id, source.id, target.id] } });
  const foreignTemplate = await prisma.workoutTemplate.create({ data: { userId: other.id, name: '他人模板', exerciseIds: [foreign.id] } });
  return { app, owner, other, actions, source, target, foreign, template, foreignTemplate };
}

beforeEach(async () => {
  await resetDb();
  await prisma.exercise.deleteMany();
  await prisma.exercise.createMany({ data: SYSTEM_EXERCISES.slice(0, 87).map(e => ({ ...e, isSystem: true })) });
});
afterAll(async () => { await resetDb(); await prisma.exercise.deleteMany(); await seedExercises(prisma); });

describe('动作目录与 fixture-owner 数据迁移', () => {
  it('保留所有组值和历史条目 ID，迁移休息和旧模板，原四动作 ID 转系统且不改其他账号', async () => {
    const f = await fixture();
    const beforeSets = await prisma.workoutSet.findMany({ orderBy: { id: 'asc' } });
    const beforeEntries = await prisma.workoutExercise.findMany({ orderBy: { id: 'asc' } });
    const system = await prisma.exercise.findMany({ where: { isSystem: true }, orderBy: { id: 'asc' } });
    await apply();
    expect(await prisma.workoutSet.findMany({ orderBy: { id: 'asc' } })).toEqual(beforeSets);
    expect(await prisma.workoutExercise.findMany({ orderBy: { id: 'asc' } })).toEqual(beforeEntries.map(e => ({ ...e, exerciseId: e.exerciseId === f.source.id ? f.target.id : e.exerciseId })));
    expect(await prisma.exercise.findUnique({ where: { id: f.source.id } })).toMatchObject({ deletedAt: expect.any(Date) });
    for (const [i, name] of ['倒蹬腿举', '上斜器械推胸', '上斜器械推肩', '辅助引体向上'].entries()) {
      expect(await prisma.exercise.findUnique({ where: { id: f.actions[i + 1]!.id } })).toMatchObject({ name, isSystem: true, userId: null });
    }
    expect(await prisma.exerciseSetting.findMany({ where: { userId: f.owner.id }, orderBy: { restSeconds: 'asc' } })).toMatchObject([
      { exerciseId: f.target.id, restSeconds: 120 }, { exerciseId: f.actions[1]!.id, restSeconds: 180 },
    ]);
    expect(await prisma.workoutTemplate.findUnique({ where: { id: f.template.id } })).toMatchObject({ exerciseIds: [f.actions[1]!.id, f.target.id, f.target.id] });
    expect(await prisma.workoutTemplate.findUnique({ where: { id: f.foreignTemplate.id } })).toEqual(f.foreignTemplate);
    expect(await prisma.exercise.findUnique({ where: { id: f.foreign.id } })).toEqual(f.foreign);
    expect(await prisma.exercise.findMany({ where: { id: { in: system.map(e => e.id) } }, orderBy: { id: 'asc' } })).toEqual(system);
    const response = await f.app.inject({ method: 'GET', url: '/api/exercises', headers: authHeader(f.other) });
    expect(response.json().exercises.filter((e: { isSystem: boolean }) => e.isSystem)).toHaveLength(233);
    // 历史归并脚本保持233项；当前seed补当前目录，不为新功能改历史脚本。
    expect(await seedExercises(prisma)).toBe(SYSTEM_EXERCISES.length - 233);
    expect(await prisma.exercise.count({ where: { isSystem: true } })).toBe(SYSTEM_EXERCISES.length);
    const beforeRetry = await prisma.exercise.findMany({ orderBy: { id: 'asc' } });
    await expect(apply()).rejects.toThrow();
    expect(await prisma.exercise.findMany({ orderBy: { id: 'asc' } })).toEqual(beforeRetry);
  });
  it('休息设置冲突在写入前拒绝，原数据保持', async () => {
    const f = await fixture();
    await prisma.exerciseSetting.create({ data: { userId: f.owner.id, exerciseId: f.target.id, restSeconds: 90 } });
    const before = await prisma.workoutExercise.findMany({ orderBy: { id: 'asc' } });
    await expect(apply()).rejects.toThrow('源/目标休息设置冲突');
    expect(await prisma.workoutExercise.findMany({ orderBy: { id: 'asc' } })).toEqual(before);
    expect(await prisma.exercise.count({ where: { isSystem: true } })).toBe(87);
  });
  it('迁移后的不变量检查失败则回滚历史、目录和设置', async () => {
    const f = await fixture();
    const before = await prisma.exercise.findMany({ orderBy: { id: 'asc' } });
    const settings = await prisma.exerciseSetting.findMany({ orderBy: { id: 'asc' } });
    const sets = await prisma.workoutSet.findMany({ orderBy: { id: 'asc' } });
    await expect(apply(sql.replace('DO $$\nDECLARE c record;', () => 'UPDATE "WorkoutSet" SET reps=reps+1;\nDO $$\nDECLARE c record;'))).rejects.toThrow('训练数据或其他业务数据被改动');
    expect(await prisma.exercise.findMany({ orderBy: { id: 'asc' } })).toEqual(before);
    expect(await prisma.exerciseSetting.findMany({ orderBy: { id: 'asc' } })).toEqual(settings);
    expect(await prisma.workoutSet.findMany({ orderBy: { id: 'asc' } })).toEqual(sets);
    expect(await prisma.workoutExercise.count({ where: { exerciseId: f.source.id } })).toBe(5);
  });
  it('目录有唯一名称、合法部位和来源 ID，seed 批量补齐且保持原 ID', async () => {
    expect(CATALOG_EXPANSION).toHaveLength(142);
    expect(new Set(CATALOG_EXPANSION.map(e => e.sourceId)).size).toBe(142);
    const before = await prisma.exercise.findMany({ where: { isSystem: true }, orderBy: { id: 'asc' } });
    expect((await Promise.all([seedExercises(prisma), seedExercises(prisma)])).sort((a, b) => a - b)).toEqual([0, SYSTEM_EXERCISES.length - 87]);
    expect(await seedExercises(prisma)).toBe(0);
    expect(await prisma.exercise.findMany({ where: { id: { in: before.map(e => e.id) } }, orderBy: { id: 'asc' } })).toEqual(before);
  });
});
