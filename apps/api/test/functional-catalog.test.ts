import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { beforeEach, expect, it } from 'vitest';
import { FUNCTIONAL_CATALOG, profileError, recordError, recordVolume, matchesProfile, systemProfile } from '@jiansheng/shared';
import { SYSTEM_EXERCISES, seedExercises } from '../prisma/seed-data';
import { functionalCatalogSql } from '../prisma/functional-catalog';
import { prisma } from '../src/db';
import { Prisma } from '../src/generated/prisma';
import { authHeader, createUser, getApp, mcpResponseBody, opKey, resetDb } from './helpers';

beforeEach(resetDb);
const migrationUrl = new URL('../prisma/migrations/20261028000001_system_catalog/migration.sql', import.meta.url);
it('旧294项与已发布两份目录逐字段同序，新23项定义合法且不伪造负荷', () => {
  const old = ['20261019000000_action_semantics', '20261026000000_opengym_catalog'].flatMap(name => {
    const sql = readFileSync(new URL(`../prisma/migrations/${name}/migration.sql`, import.meta.url), 'utf8');
    return JSON.parse(sql.match(/jsonb_to_recordset\('([\s\S]*?)'::jsonb\)/)![1]!.replaceAll("''", "'"));
  }).map(({ legacy: _legacy, legacyLoadType: _load, ...e }: any) => e);
  expect(old).toHaveLength(294); expect(SYSTEM_EXERCISES.slice(0, 294)).toEqual(old);
  expect(FUNCTIONAL_CATALOG).toHaveLength(23); expect(SYSTEM_EXERCISES).toHaveLength(317);
  expect(new Set(SYSTEM_EXERCISES.map(e => e.name)).size).toBe(317);
  expect(readFileSync(migrationUrl, 'utf8')).toBe(functionalCatalogSql());
  for (const e of FUNCTIONAL_CATALOG) {
    expect(profileError(e, e.recordMode), e.name).toBeNull();
    expect(systemProfile(e.name, e.equipment, e.recordMode)).toEqual({ muscleTags:e.muscleTags,aliases:e.aliases,loadType:e.loadType,trainingPurpose:e.trainingPurpose,weightConvention:e.weightConvention });
    expect(SYSTEM_EXERCISES.find(x => x.name === e.name)).toEqual(e);
  }
  expect(matchesProfile(FUNCTIONAL_CATALOG.find(e => e.name === '半跪姿髋屈肌拉伸')!, '髂腰肌')).toBe(true);
  expect(FUNCTIONAL_CATALOG.some(e => e.aliases.includes('测试用私人动作'))).toBe(false);
  expect(FUNCTIONAL_CATALOG.some(e => e.name === '测试用待定动作')).toBe(false);
});
it('双手单只/单手总重计时行走，不计公斤容量或伪装有氧距离；柔韧协调用途独立', () => {
  for (const [name, convention] of [['双手农夫行走（哑铃）','perHand'],['单手农夫行走（哑铃）','total']]) {
    const e = FUNCTIONAL_CATALOG.find(e => e.name === name)!;
    expect(e).toMatchObject({recordMode:'timed',loadType:'external',trainingPurpose:'resistance',weightConvention:convention,cardioType:null});
    const r = { ...e, recordType:e.recordMode, weight:20, reps:null, durationSeconds:30 };
    expect(recordError(r)).toBeNull(); expect(recordVolume(r)).toBe(0);
    expect(recordError({...r,distanceMeters:10})).not.toBeNull();
  }
  for (const e of FUNCTIONAL_CATALOG.filter(e => ['mobility','balance'].includes(e.trainingPurpose))) {
    expect(e.loadType).toBe('none');
    expect(recordError({...e,recordType:e.recordMode,weight:null,reps:e.recordMode==='reps'?8:null,durationSeconds:e.recordMode==='timed'?30:null})).toBeNull();
  }
});
it('SQL 只补缺失的系统条目，私人同名、关联、设置与回执保持不变，重复执行不耗序列', async () => {
  const c = new pg.Client({ connectionString:process.env.DATABASE_URL }); await c.connect();
  const sql = readFileSync(migrationUrl,'utf8').replace(/^BEGIN;\n/m,'').replace(/^COMMIT;\n/m,'');
  const schema = `functional_${randomUUID().replaceAll('-','')}`;
  try {
    await c.query('BEGIN'); await c.query(`CREATE SCHEMA "${schema}"; SET LOCAL search_path TO "${schema}"`);
    await c.query('CREATE TABLE "User" (id int PRIMARY KEY, username text UNIQUE); INSERT INTO "User" VALUES(101,\'fixture-owner\'),(102,\'other\')');
    await c.query('CREATE TABLE "Exercise" (LIKE public."Exercise" INCLUDING DEFAULTS INCLUDING CONSTRAINTS); ALTER TABLE "Exercise" ADD PRIMARY KEY(id); CREATE SEQUENCE catalog_id; ALTER TABLE "Exercise" ALTER COLUMN id SET DEFAULT nextval(\'catalog_id\')');
    for (const e of SYSTEM_EXERCISES.slice(0,294)) await c.query('INSERT INTO "Exercise" (name,category,equipment,"recordMode","cardioType","muscleTags",aliases,"loadType","trainingPurpose","weightConvention","isSystem","updatedAt") VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true,CURRENT_TIMESTAMP)',[e.name,e.category,e.equipment,e.recordMode,e.cardioType,e.muscleTags,e.aliases,e.loadType,e.trainingPurpose,e.weightConvention]);
    await c.query(`INSERT INTO "Exercise" (name,category,equipment,"userId","loadType","trainingPurpose","weightConvention","updatedAt") VALUES('测试用私人动作','腿','其他',101,'external','resistance','perSide',CURRENT_TIMESTAMP),('测试用私人动作','腿','其他',102,'unknown','unknown','unspecified',CURRENT_TIMESTAMP),('哈克提踵','腿','其他',101,'external','resistance','unspecified',CURRENT_TIMESTAMP),('大腿单腿蹬伸训练器','腿','其他',102,'unknown','unknown','unspecified',CURRENT_TIMESTAMP)`);
    await c.query('CREATE TABLE history ("exerciseId" int REFERENCES "Exercise"(id), snapshot jsonb); CREATE TABLE settings ("exerciseId" int REFERENCES "Exercise"(id), value int); CREATE TABLE receipt (value jsonb)');
    await c.query(`INSERT INTO history VALUES(295,'{"weight":40,"reps":8,"loadType":"unknown"}'); INSERT INTO settings VALUES(295,180); INSERT INTO receipt VALUES('{"ids":{"-2":295},"originalName":"测试用私人动作"}')`);
    const before=(await c.query('SELECT * FROM "Exercise" ORDER BY id')).rows;
    const ancillary=async()=>Promise.all(['history','settings','receipt'].map(async t=>(await c.query(`SELECT * FROM ${t}`)).rows));const saved=await ancillary();
    await c.query('SAVEPOINT failure'); await c.query('ALTER TABLE "Exercise" ADD CONSTRAINT intentional_failure CHECK(name<>\'面墙前臂滑墙\')');
    await expect(c.query(sql)).rejects.toThrow('intentional_failure');await c.query('ROLLBACK TO SAVEPOINT failure');
    expect((await c.query('SELECT * FROM "Exercise" ORDER BY id')).rows).toEqual(before);
    await c.query(sql);
    const all=(await c.query('SELECT * FROM "Exercise" ORDER BY id')).rows;
    expect(all.filter(e=>e.isSystem)).toHaveLength(317);
    expect(all.filter(e=>e.id<=298)).toEqual(before);
    expect(all.find(e=>e.isSystem && e.name==='大腿单腿蹬伸训练器')).toMatchObject({name:'大腿单腿蹬伸训练器',isSystem:true,userId:null,equipment:'固定器械',loadType:'external',trainingPurpose:'resistance',weightConvention:'unspecified',legacyRecordProfile:null,aliases:['单腿蹬伸训练器']});
    expect(await ancillary()).toEqual(saved);
    const seq=(await c.query('SELECT last_value FROM catalog_id')).rows;await c.query(sql);
    expect((await c.query('SELECT * FROM "Exercise" ORDER BY id')).rows).toEqual(all);expect((await c.query('SELECT last_value FROM catalog_id')).rows).toEqual(seq);
    // 即使同名私人条目有多份或录入方式变化，也不能改变其归属。
    await c.query(`INSERT INTO "Exercise" (name,category,equipment,"userId","updatedAt") VALUES('测试用私人动作','腿','其他',101,CURRENT_TIMESTAMP)`);
    await c.query(`UPDATE "Exercise" SET "recordMode"='timed' WHERE id=295`);
    const changed = (await c.query('SELECT * FROM "Exercise" ORDER BY id')).rows;
    await c.query(sql);
    expect((await c.query('SELECT * FROM "Exercise" ORDER BY id')).rows).toEqual(changed);
  } finally { await c.query('ROLLBACK'); await c.end(); }
});
it('REST/MCP公开新目录并支持按新用途录组，系统共享不泄露他人历史/设置且禁止用户编辑系统行', async () => {
  const app=await getApp(),a=await createUser(app,'functional-a'),b=await createUser(app,'functional-b');
  expect(await seedExercises(prisma)).toBe(0);
  const list=(await app.inject({url:'/api/exercises',headers:authHeader(a)})).json().exercises;
  for(const e of FUNCTIONAL_CATALOG)expect(list.find((x:any)=>x.name===e.name)).toMatchObject(e);
  const ex=list.find((e:any)=>e.name==='大腿单腿蹬伸训练器');
  expect((await app.inject({method:'PUT',url:`/api/exercises/${ex.id}`,headers:{...authHeader(a),'x-operation-id':opKey()},payload:{name:'私自改系统'}})).statusCode).toBe(404);
  await prisma.exerciseSetting.create({data:{userId:a.id,exerciseId:ex.id,restSeconds:180}});
  const other=(await app.inject({url:'/api/exercises',headers:authHeader(b)})).json().exercises.find((e:any)=>e.id===ex.id);expect(other.restSeconds).toBeNull();
  const token=(await app.inject({method:'POST',url:'/api/mcp-token',headers:authHeader(a)})).json().token;
  const result=mcpResponseBody(await app.inject({method:'POST',url:'/mcp',headers:{authorization:`Bearer ${token}`,accept:'application/json, text/event-stream'},payload:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'jianlian_list_exercises',arguments:{query:'髂腰肌'}}}})).result;
  expect(result.isError).not.toBe(true);expect(result.structuredContent.exercises.map((e:any)=>e.name)).toContain('半跪姿髋屈肌拉伸');
});
it('seed 保留私人动作身份和成功回执，旧 ID 迟到同步独立于新系统行', async () => {
  const app=await getApp(),a=await createUser(app,'fixture-owner'),b=await createUser(app,'fixture-other');
  const target=await prisma.exercise.findFirstOrThrow({where:{isSystem:true,name:'大腿单腿蹬伸训练器'}});
  try {
    await prisma.exercise.update({where:{id:target.id},data:{name:'测试用私人动作',equipment:'其他',isSystem:false,userId:a.id,loadType:'unknown',trainingPurpose:'unknown',weightConvention:'unspecified',muscleTags:[],aliases:['本人的私人别名不公开'],legacyRecordProfile:Prisma.DbNull}});
    const at=new Date().toISOString();
    const operations=[{kind:'workout',localId:-1,startedAt:at},{kind:'exercise',localId:-2,workoutId:-1,exerciseId:target.id},{kind:'set',localId:-3,entryId:-2,weight:40,reps:8,completedAt:at,supplement:false}];
    const headers={...authHeader(a),'x-operation-id':opKey(),'x-operation-created-at':String(Date.now())};
    const submit=()=>app.inject({method:'POST',url:'/api/workouts/sync',headers,payload:{operations}});
    const saved=await submit();expect(saved.statusCode,saved.body).toBe(200);
    const before=await prisma.workoutSet.findMany(),receipts=await prisma.workoutMutation.findMany({where:{userId:a.id}});
    await prisma.exerciseSetting.create({data:{userId:a.id,exerciseId:target.id,restSeconds:175}});
    const owned = await prisma.exercise.findUniqueOrThrow({where:{id:target.id}});
    expect(await seedExercises(prisma)).toBe(1);
    expect(await prisma.exercise.findUnique({where:{id:target.id}})).toEqual(owned);
    expect(await prisma.exercise.findFirst({where:{name:target.name,isSystem:true}})).toMatchObject({userId:null,id:expect.any(Number)});
    expect(await seedExercises(prisma)).toBe(0);
    expect(await prisma.workoutSet.findMany()).toEqual(before);
    expect(await prisma.workoutMutation.findMany({where:{userId:a.id}})).toEqual(receipts);
    expect(await prisma.exerciseSetting.findUnique({where:{userId_exerciseId:{userId:a.id,exerciseId:target.id}}})).toMatchObject({restSeconds:175});
    expect((await submit()).json()).toEqual(saved.json());
    const later=await app.inject({method:'POST',url:'/api/workouts/sync',headers:{...authHeader(a),'x-operation-id':opKey(),'x-operation-created-at':String(Date.now())},payload:{operations}});
    expect(later.statusCode,later.body).toBe(200);expect(later.json().workouts[0].exercises[0].exerciseId).toBe(target.id);
    expect(later.json().workouts[0].exercises[0].sets[0]).toMatchObject({weight:40,reps:8,loadType:null,trainingPurpose:null});
    expect((await app.inject({url:`/api/workouts/${saved.json().workouts[0].id}`,headers:authHeader(b)})).statusCode).toBe(404);
  } finally {
    await prisma.exercise.deleteMany({where:{name:target.name,isSystem:true,id:{not:target.id}}});
    const {id,...data}=target;
    await prisma.exercise.update({where:{id},data:{...data,legacyRecordProfile:Prisma.DbNull}});
  }
});
it('并发 seed 不会覆盖用户对同名私人动作的修改', async () => {
  const app = await getApp();
  const owner = await createUser(app, 'parallel-owner');
  const name = '大腿单腿蹬伸训练器';
  const row = await prisma.exercise.create({data:{name,category:'腿',equipment:'其他',userId:owner.id}});
  const [added] = await Promise.all([
    seedExercises(prisma),
    prisma.exercise.update({where:{id:row.id},data:{equipment:'哑铃'}}),
  ]);
  expect(added).toBe(0);
  expect(await prisma.exercise.findUnique({where:{id:row.id}})).toMatchObject({name,isSystem:false,userId:owner.id,equipment:'哑铃'});
  expect(await prisma.exercise.count({where:{name,isSystem:true}})).toBe(1);
});
it('新条目的实际同步/统计/MCP回读保留实际字段与用途', async () => {
  const app=await getApp(),a=await createUser(app,'functional-records');
  const at=new Date().toISOString();
  const names=['双手农夫行走（哑铃）','半跪姿髋屈肌拉伸','徒手侧向跨步回位'];
  const exercises=await prisma.exercise.findMany({where:{name:{in:names},isSystem:true}});
  const operations:any[]=[{kind:'workout',localId:-1,startedAt:at}];
  names.forEach((name,i)=>{const ex=exercises.find(e=>e.name===name)!;operations.push({kind:'exercise',localId:-2-i*2,workoutId:-1,exerciseId:ex.id},{kind:'set',localId:-3-i*2,entryId:-2-i*2,recordType:ex.recordMode,loadType:ex.loadType,trainingPurpose:ex.trainingPurpose,weightConvention:ex.weightConvention,weight:i===0?20:null,reps:i===2?8:null,durationSeconds:i===2?null:30,completedAt:at,supplement:false});});
  const headers={...authHeader(a),'x-operation-id':opKey(),'x-operation-created-at':String(Date.now())};
  const response=await app.inject({method:'POST',url:'/api/workouts/sync',headers,payload:{operations}});expect(response.statusCode,response.body).toBe(200);
  const w=response.json().workouts[0];expect(w.exercises[0].sets[0]).toMatchObject({recordType:'timed',durationSeconds:30,weight:20,weightConvention:'perHand',reps:null});
  const stats=(await app.inject({url:'/api/statistics/overview?days=30&timeZone=Asia/Shanghai',headers:authHeader(a)})).json();
  expect(stats.totals).toMatchObject({workoutCount:1,setCount:1,volume:0});expect(stats.activity).toMatchObject({staticSeconds:30,mobilitySeconds:30,cardioCount:0});
  const token=(await app.inject({method:'POST',url:'/api/mcp-token',headers:authHeader(a)})).json().token;
  const result=mcpResponseBody(await app.inject({method:'POST',url:'/mcp',headers:{authorization:`Bearer ${token}`,accept:'application/json, text/event-stream'},payload:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'jianlian_get_workout',arguments:{workoutId:w.id}}}})).result;
  expect(result.isError).not.toBe(true);expect(result.structuredContent.workout.exercises[0].sets[0]).toMatchObject({durationSeconds:30,weight:20,weightConvention:'perHand'});
});
