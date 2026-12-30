import { readFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { beforeEach, expect, it } from 'vitest';
import { EXERCISE_EQUIPMENT, OPENGYM_CATALOG, matchesProfile, profileError, systemProfile } from '@jiansheng/shared';
import { SYSTEM_EXERCISES, seedExercises } from '../prisma/seed-data';
import { opengymCatalogSql } from '../prisma/opengym-catalog';
import { prisma } from '../src/db';
import { authHeader, createUser, getApp, mcpResponseBody, opKey, resetDb } from './helpers';

const migration = readFileSync(new URL('../prisma/migrations/20261026000000_opengym_catalog/migration.sql', import.meta.url), 'utf8');
// 正式迁移自带事务；本测试包在外层schema事务中，仅移除生成器固定的事务行。
const inTransaction = migration.replace(/^BEGIN;\n/m, '').replace(/^COMMIT;\n/m, '');
beforeEach(resetDb);
it('保留已发布262项逐字段及顺序；新增32个来源唯一、合法的明确配置', () => {
  const oldSql = readFileSync(new URL('../prisma/migrations/20261019000000_action_semantics/migration.sql', import.meta.url), 'utf8');
  const literal = oldSql.match(/jsonb_to_recordset\('([\s\S]*?)'::jsonb\)/)![1]!;
  const old = JSON.parse(literal.replaceAll("''", "'"));
  expect(old).toHaveLength(262);
  expect(SYSTEM_EXERCISES.slice(0, 262)).toEqual(old.map(({ legacy: _legacy, legacyLoadType: _load, ...definition }: any) => definition));
  expect(OPENGYM_CATALOG).toHaveLength(32); expect(new Set(OPENGYM_CATALOG.map(e => e.sourceId)).size).toBe(32);
  expect(new Set(SYSTEM_EXERCISES.slice(0, 294).map(e => e.name)).size).toBe(294);
  expect(migration).toBe(opengymCatalogSql());
  for (const { sourceId, ...e } of OPENGYM_CATALOG) {
    expect(sourceId).toMatch(/^\d{4}$/); expect(EXERCISE_EQUIPMENT).toContain(e.equipment);
    expect(profileError(e, e.recordMode), e.name).toBeNull();
    expect(systemProfile(e.name, e.equipment, e.recordMode)).toEqual({ muscleTags: e.muscleTags, aliases: e.aliases,
      loadType: e.loadType, trainingPurpose: e.trainingPurpose, weightConvention: e.weightConvention });
    expect(SYSTEM_EXERCISES.find(ex => ex.name === e.name)).toEqual(e);
  }
  expect(matchesProfile(OPENGYM_CATALOG.find(e => e.name === '半球平衡球俯卧撑')!, 'BOSU')).toBe(true);
  expect(OPENGYM_CATALOG.find(e => e.name === '药球窄距俯卧撑')!.loadType).toBe('bodyweight');
  expect(OPENGYM_CATALOG.find(e => e.name === '弹力带辅助引体向上')!.loadType).toBe('bandAssistance');
});
it('存在固定本地参考时逐个核对真实来源ID/器械，不运行上游JS', () => {
  const path = new URL('../../../reference/openGym/frontend/src/lib/exercises-data.js', import.meta.url);
  if (!existsSync(path)) return; // CI不下载不执行上游；固定来源及许可随仓库文档保留。
  const text = readFileSync(path, 'utf8');
  const rows: Array<{ id: string; eq: string }> = JSON.parse(text.slice(text.indexOf('=[') + 1).trim().replace(/;\s*$/, ''));
  expect(rows).toHaveLength(1324);
  const equipment: Record<string, string[]> = { '弹力带': ['band', 'resistance band'], '壶铃': ['kettlebell'], '药球': ['medicine ball'],
    '健身球': ['stability ball'], '半球平衡球': ['bosu ball'], '六角杠': ['trap bar'], '自重': ['body weight'] };
  for (const e of OPENGYM_CATALOG) { const source = rows.find(row => row.id === e.sourceId); expect(source, e.name).toBeDefined(); expect(equipment[e.equipment]).toContain(source!.eq); }
});
it('增量迁移只插缺失项，不改原ID/定义/私人同名/关联/快照/回执；重复执行不增行', async () => {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL }); await client.connect();
  const schema = `opengym_${randomUUID().replaceAll('-', '')}`;
  try {
    await client.query('BEGIN'); await client.query(`CREATE SCHEMA "${schema}"`); await client.query(`SET LOCAL search_path TO "${schema}"`);
    // 复制实际列/约束但换独立序列，避免事务回滚仍消耗public序列。
    await client.query('CREATE TABLE "Exercise" (LIKE public."Exercise" INCLUDING DEFAULTS INCLUDING CONSTRAINTS)');
    await client.query('CREATE SEQUENCE catalog_id; ALTER TABLE "Exercise" ALTER COLUMN id SET DEFAULT nextval(\'catalog_id\')');
    // 还原发布前器械白名单；不能用已升级public约束假装验证了约束扩展。
    await client.query("ALTER TABLE \"Exercise\" DROP CONSTRAINT \"Exercise_equipment_check\"; ALTER TABLE \"Exercise\" ADD CONSTRAINT \"Exercise_equipment_check\" CHECK (equipment IN ('杠铃','哑铃','绳索','固定器械','史密斯','自重','壶铃','弹力带','悬吊','其他'))");
    for (const e of SYSTEM_EXERCISES.slice(0, 262)) await client.query('INSERT INTO "Exercise" (name,category,equipment,"recordMode","cardioType","muscleTags",aliases,"loadType","trainingPurpose","weightConvention","isSystem","updatedAt") VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true,CURRENT_TIMESTAMP)',
      [e.name,e.category,e.equipment,e.recordMode,e.cardioType,e.muscleTags,e.aliases,e.loadType,e.trainingPurpose,e.weightConvention]);
    await client.query('INSERT INTO "Exercise" (name,category,"userId","updatedAt") VALUES($1,$2,123,CURRENT_TIMESTAMP)', ['六角杠硬拉','肩']);
    await client.query('INSERT INTO "Exercise" (name,category,"isSystem","updatedAt") VALUES($1,$2,true,CURRENT_TIMESTAMP)', ['药球胸前传球','其他']);
    await client.query('CREATE TABLE history (id INT, "exerciseId" INT, snapshot JSONB); CREATE TABLE receipt (key TEXT, result JSONB)');
    const snapshot = JSON.stringify({ weight: 40, reps: 8, loadType: 'unknown', note: '旧原文' });
    await client.query('INSERT INTO history VALUES(7,263,$1)', [snapshot]);
    await client.query('INSERT INTO receipt VALUES(\'original-op\',$1)', [snapshot]);
    const before = (await client.query('SELECT * FROM "Exercise" ORDER BY id')).rows;
    const history = (await client.query('SELECT * FROM history')).rows, receipts = (await client.query('SELECT * FROM receipt')).rows;
    const constraint = () => client.query("SELECT pg_get_constraintdef(oid) def FROM pg_constraint WHERE conrelid='\"Exercise\"'::regclass AND conname='Exercise_equipment_check'");
    const originalConstraint = (await constraint()).rows;
    await client.query('SAVEPOINT failed_insert');
    await client.query("ALTER TABLE \"Exercise\" ADD CONSTRAINT intentional_failure CHECK (name<>'药球过顶砸地')");
    await expect(client.query(inTransaction)).rejects.toThrow('intentional_failure');
    await client.query('ROLLBACK TO SAVEPOINT failed_insert');
    expect((await constraint()).rows).toEqual(originalConstraint);
    expect((await client.query('SELECT * FROM "Exercise" ORDER BY id')).rows).toEqual(before);
    // PG sequence天然不随事务回滚，后续只验证原ID不变，不假称失败零消耗序列。
    await client.query(inTransaction);
    expect((await client.query('SELECT COUNT(*)::int n FROM "Exercise" WHERE id>264')).rows[0].n).toBe(31);
    expect((await client.query('SELECT * FROM "Exercise" WHERE id<=264 ORDER BY id')).rows).toEqual(before);
    expect((await client.query('SELECT * FROM history')).rows).toEqual(history); expect((await client.query('SELECT * FROM receipt')).rows).toEqual(receipts);
    const inserted = (await client.query('SELECT * FROM "Exercise" WHERE id>264')).rows;
    expect(inserted).toHaveLength(31); expect(inserted.every(e => e.legacyRecordProfile === null && e.userId === null)).toBe(true);
    const all = (await client.query('SELECT * FROM "Exercise" ORDER BY id')).rows;
    const seq = (await client.query('SELECT last_value FROM catalog_id')).rows;
    await client.query(inTransaction);
    expect((await client.query('SELECT * FROM "Exercise" ORDER BY id')).rows).toEqual(all);
    expect((await client.query('SELECT last_value FROM catalog_id')).rows).toEqual(seq);
    // 新插数据和seed定义同源；已有同名系统项故意改过也不被覆盖。
    for (const { sourceId: _sourceId, ...e } of OPENGYM_CATALOG.filter(e => e.name !== '药球胸前传球')) expect(inserted.find(row => row.name === e.name)).toMatchObject(e);
  } finally { await client.query('ROLLBACK'); await client.end(); }
});
it('新增项目经REST/MCP公开，合法自定义新器械可保存；seed不碰既有设置/回执', async () => {
  const app = await getApp(), user = await createUser(app, 'opengym-reader');
  const before = await prisma.exercise.findMany({ where: { isSystem: true }, orderBy: { id: 'asc' } });
  const ex = before.find(e => e.name === '弹力带辅助引体向上')!;
  await prisma.exerciseSetting.create({ data: { userId: user.id, exerciseId: ex.id, restSeconds: 180 } });
  await prisma.workoutMutation.create({ data: { userId: user.id, key: opKey(), fingerprint: '0'.repeat(64), result: { original: '保持' } } });
  const receipts = await prisma.workoutMutation.findMany({ where: { userId: user.id } });
  expect(await seedExercises(prisma)).toBe(0);
  expect(await prisma.exercise.findMany({ where: { isSystem: true }, orderBy: { id: 'asc' } })).toEqual(before);
  expect(await prisma.workoutMutation.findMany({ where: { userId: user.id } })).toEqual(receipts);
  expect(await prisma.exerciseSetting.findFirst({ where: { userId: user.id } })).toMatchObject({ exerciseId: ex.id, restSeconds: 180 });
  const catalog = (await app.inject({ url: '/api/exercises', headers: authHeader(user) })).json().exercises;
  for (const { sourceId: _sourceId, ...e } of OPENGYM_CATALOG) expect(catalog.find((row: any) => row.name === e.name)).toMatchObject(e);
  for (const equipment of ['药球', '健身球', '半球平衡球', '六角杠']) {
    const r = await app.inject({ method: 'POST', url: '/api/exercises', headers: { ...authHeader(user), 'x-operation-id': opKey() },
      payload: { name: `私人${equipment}动作`, category: '其他', equipment } });
    expect(r.statusCode, r.body).toBe(201); expect(r.json().exercise.equipment).toBe(equipment);
  }
  const token = (await app.inject({ method: 'POST', url: '/api/mcp-token', headers: authHeader(user) })).json().token;
  const response = mcpResponseBody(await app.inject({ method: 'POST', url: '/mcp', headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' },
    payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'jianlian_list_exercises', arguments: { query: 'BOSU' } } } })).result;
  expect(response.isError).not.toBe(true); expect(response.structuredContent.exercises.map((e: any) => e.name)).toEqual(['半球平衡球俯卧撑', '半球平衡球深蹲']);
});
