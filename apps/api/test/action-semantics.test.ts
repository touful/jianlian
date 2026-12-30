import { beforeEach, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { getApp, resetDb, createUser, authHeader, opKey, mcpResponseBody } from './helpers';
import { prisma } from '../src/db';
import { SYSTEM_EXERCISES, seedExercises } from '../prisma/seed-data';
import { actionSemanticsSql } from '../prisma/action-semantics';
import { recordInput } from '../src/modules/record-values';
import { EXERCISE_CATEGORIES, EXERCISE_EQUIPMENT, SYSTEM_EQUIPMENT, SYSTEM_MUSCLES, profileError, matchesProfile, recordLabel, type RecordValues } from '@jiansheng/shared';
beforeEach(resetDb);
it('旧请求仅使用迁移冻结的系统ID解释，不修改原body；显式未知不被当前目录覆盖', () => {
  const body = { weight: 45, reps: 8 }, original = JSON.stringify(body);
  const frozen = { loadType: 'assistance', trainingPurpose: 'resistance', weightConvention: 'stack' };
  const saved = recordInput(body, frozen); expect(saved).toMatchObject({ loadType: 'assistance', trainingPurpose: 'resistance' });
  expect(JSON.stringify(body)).toBe(original);
  expect(recordInput({ ...body, loadType: 'unknown' }, frozen).loadType).toBe('unknown');
  expect(recordInput(body).loadType).toBeNull();
  const rollout=SYSTEM_EXERCISES.find(e=>e.name==='杠铃滚腹')!;expect(rollout).toMatchObject({equipment:'杠铃',loadType:'bodyweight'});
  expect(recordInput({weight:20,reps:8},{loadType:'unknown',trainingPurpose:'resistance',weightConvention:'unspecified'}).loadType).toBe('unknown');
});
it('目录增量保持旧262项，全部定义合法，历史迁移与seed一致', async () => {
  expect(SYSTEM_EXERCISES.length).toBe(317); expect(new Set(SYSTEM_EXERCISES.map(e=>e.name)).size).toBe(SYSTEM_EXERCISES.length);
  expect(Object.keys(SYSTEM_MUSCLES).sort()).toEqual(SYSTEM_EXERCISES.map(e=>e.name).sort());
  for(const ex of SYSTEM_EXERCISES){expect(EXERCISE_CATEGORIES).toContain(ex.category);expect(EXERCISE_EQUIPMENT).toContain(ex.equipment);expect(profileError(ex,ex.recordMode),ex.name).toBeNull();if(SYSTEM_EQUIPMENT[ex.name])expect(ex.equipment).toBe(SYSTEM_EQUIPMENT[ex.name]);}
  expect(SYSTEM_EXERCISES.find(e=>e.name==='高脚杯深蹲')?.equipment).toBe('哑铃');expect(SYSTEM_EXERCISES.find(e=>e.name==='站姿提踵')?.equipment).toBe('固定器械');
  expect(readFileSync(new URL('../prisma/migrations/20261019000000_action_semantics/migration.sql',import.meta.url),'utf8')).toBe(actionSemanticsSql());
  const before=await prisma.exercise.findMany({where:{isSystem:true},orderBy:{id:'asc'}});expect(await seedExercises(prisma)).toBe(0);expect(await prisma.exercise.findMany({where:{isSystem:true},orderBy:{id:'asc'}})).toEqual(before);
  for(const e of SYSTEM_EXERCISES)expect(before.find(x=>x.name===e.name),e.name).toMatchObject(e);
});
it('旧原文批次由冻结系统ID入库解释且重放不重复，目录后来改含义也不影响', async()=>{
  const app=await getApp(),a=await createUser(app,'legacy-assistance');const ex=await prisma.exercise.findFirstOrThrow({where:{name:'辅助引体向上',isSystem:true}});
  const frozen={loadType:'assistance',trainingPurpose:'resistance',weightConvention:'stack'};
  try{
    await prisma.exercise.update({where:{id:ex.id},data:{legacyRecordProfile:frozen,loadType:'external'}});
    const at=new Date().toISOString();const payload={operations:[{kind:'workout',localId:-1,startedAt:at},{kind:'exercise',localId:-2,workoutId:-1,exerciseId:ex.id},{kind:'set',localId:-3,entryId:-2,weight:45,reps:8,completedAt:at,supplement:false}]};const original=JSON.stringify(payload);
    const headers={...authHeader(a),'x-operation-id':opKey(),'x-operation-created-at':String(Date.now())};const submit=()=>app.inject({method:'POST',url:'/api/workouts/sync',headers,payload});const first=await submit();expect(first.statusCode,first.body).toBe(200);expect((await submit()).json()).toEqual(first.json());expect(await prisma.workoutSet.count()).toBe(1);expect(JSON.stringify(payload)).toBe(original);expect(first.json().workouts[0].exercises[0].sets[0]).toMatchObject(frozen);
  }finally{await prisma.exercise.update({where:{id:ex.id},data:{loadType:ex.loadType,legacyRecordProfile:ex.legacyRecordProfile ?? (await import('../src/generated/prisma')).Prisma.DbNull}});}
});
it('常用肌肉精准命中已有条目，无整类泛化，MCP共享同一检索与公开配置', async () => {
  const app=await getApp(),a=await createUser(app,'classification-search');
  const words:Record<string,string>={'臀部':'杠铃臀推','小腿':'坐姿提踵','前臂':'杠铃腕弯举','小臂':'锤式弯举','腹肌':'卷腹','后束':'反向蝴蝶机','背阔肌':'高位下拉','股四头肌':'腿屈伸','腘绳肌':'坐姿腿弯举','下背':'器械背伸','开腿':'器械髋外展','夹腿':'器械髋内收'};
  const token=(await app.inject({method:'POST',url:'/api/mcp-token',headers:authHeader(a)})).json().token;
  for(const [q,name] of Object.entries(words)){
    const found=SYSTEM_EXERCISES.filter(e=>matchesProfile(e,q));expect(found.map(e=>e.name)).toContain(name);expect(found.map(e=>e.name)).not.toContain('卧推');
    const res=mcpResponseBody(await app.inject({method:'POST',url:'/mcp',headers:{authorization:`Bearer ${token}`,accept:'application/json, text/event-stream'},payload:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'jianlian_list_exercises',arguments:{query:q,limit:50}}}})).result;
    expect(res.isError,JSON.stringify(res)).not.toBe(true);expect(res.structuredContent.exercises.map((e:{name:string})=>e.name)).toContain(name);expect(res.structuredContent.exercises[0]).toHaveProperty('muscleTags');
  }
});
it('全负荷实际保存/编辑/同步/归属/摘要/统计/MCP：助力不进公斤容量且用途不混', async () => {
  const app=await getApp(),a=await createUser(app,'classification-records'),b=await createUser(app,'classification-other');
  const list=(await app.inject({url:'/api/exercises',headers:authHeader(a)})).json().exercises;
  const names=['卧推','俯卧撑','辅助引体向上','弹力带划船','平板支撑','站姿小腿拉伸','单腿站立','跑步'];
  const values:RecordValues[]=[
    {weight:40,reps:8,loadType:'external',trainingPurpose:'resistance',weightConvention:'total'},
    {weight:0,reps:8,loadType:'bodyweight',trainingPurpose:'resistance'},
    {weight:45,reps:8,loadType:'assistance',trainingPurpose:'resistance',weightConvention:'stack'},
    {weight:null,reps:8,loadType:'bandResistance',resistanceNote:'B12 同一条带',trainingPurpose:'resistance'},
    {weight:5,reps:null,recordType:'timed',durationSeconds:40,loadType:'added',trainingPurpose:'resistance',setRole:'work'},
    {weight:null,reps:null,recordType:'timed',durationSeconds:30,loadType:'none',trainingPurpose:'mobility',setRole:'work'},
    {weight:null,reps:null,recordType:'timed',durationSeconds:20,loadType:'none',trainingPurpose:'balance',setRole:'work'},
    {weight:null,reps:null,recordType:'cardio',durationSeconds:4500,cardioType:'running',distanceMeters:9500,loadType:'none',trainingPurpose:'cardio'},
  ];
  const at=new Date().toISOString(), operations:any[]=[{kind:'workout',localId:-1,startedAt:at}];
  names.forEach((n,i)=>{operations.push({kind:'exercise',localId:-10-i,workoutId:-1,exerciseId:list.find((e:any)=>e.name===n).id});operations.push({kind:'set',localId:-30-i,entryId:-10-i,completedAt:at,supplement:false,...values[i]});});
  const raw=JSON.stringify({operations}),headers={...authHeader(a),'x-operation-id':opKey(),'x-operation-created-at':String(Date.now()),'content-type':'application/json'};
  const submit=()=>app.inject({method:'POST',url:'/api/workouts/sync',headers,payload:raw});const res=await submit();expect(res.statusCode,res.body).toBe(200);expect((await submit()).json()).toEqual(res.json());expect(JSON.stringify({operations})).toBe(raw);
  const workout=res.json().workouts[0];for(let i=0;i<values.length;i++)expect(workout.exercises[i].sets[0]).toMatchObject(values[i]!);
  const stats=(await app.inject({url:'/api/statistics/overview?days=30&timeZone=Asia/Shanghai',headers:authHeader(a)})).json();
  expect(stats.totals).toMatchObject({workoutCount:1,setCount:5,volume:320});expect(stats.activity).toMatchObject({workSets:1,mobilitySeconds:30,balanceSeconds:20,staticSeconds:40,cardioCount:1});
  const assisted=workout.exercises[2].sets[0];expect(recordLabel(assisted)).toContain('辅助 45 kg');
  for(const weight of [40,50]){const r=await app.inject({method:'PUT',url:`/api/workout-sets/${assisted.id}`,headers:{...authHeader(a),'x-operation-id':opKey()},payload:{weight}});expect(r.statusCode,r.body).toBe(200);expect(r.json().set).toMatchObject({weight,loadType:'assistance'});}
  const progress=(await app.inject({url:`/api/statistics/exercises/${workout.exercises[2].exerciseId}?range=30d&timeZone=Asia/Shanghai`,headers:authHeader(a)})).json();expect(progress.metric.maxWeight).toEqual([]);expect(progress.metric.volume).toEqual([]);expect(progress.metric.maxReps[0].value).toBe(8);
  const records=(await app.inject({url:'/api/statistics/records',headers:authHeader(a)})).json();expect(records.records.map((r:any)=>r.exercise.name)).toEqual(['卧推']);
  expect((await app.inject({method:'PUT',url:`/api/workout-sets/${assisted.id}`,headers:{...authHeader(b),'x-operation-id':opKey()},payload:{weight:1}})).statusCode).toBe(404);
  const token=(await app.inject({method:'POST',url:'/api/mcp-token',headers:authHeader(a)})).json().token;
  for(const [name,args] of [['jianlian_get_workout',{workoutId:workout.id}],['jianlian_get_training_summary',{fromDate:at.slice(0,10),toDate:new Date(Date.parse(at.slice(0,10))+86400000).toISOString().slice(0,10),timeZone:'UTC'}],['jianlian_get_exercise_progress',{exerciseId:workout.exercises[2].exerciseId,timeZone:'UTC'}],['jianlian_get_exercise_records',{}]] as const){
    const data=mcpResponseBody(await app.inject({method:'POST',url:'/mcp',headers:{authorization:`Bearer ${token}`,accept:'application/json, text/event-stream'},payload:{jsonrpc:'2.0',id:2,method:'tools/call',params:{name,arguments:args}}})).result;
    expect(data.isError,JSON.stringify(data)).not.toBe(true);expect(JSON.parse(data.content[0].text)).toEqual(data.structuredContent);
    if(name==='jianlian_get_workout')expect(data.structuredContent.workout.exercises[3].sets[0]).toMatchObject({resistanceNote:'B12 同一条带',loadType:'bandResistance'});
    if(name==='jianlian_get_training_summary')expect(data.structuredContent.totals).toMatchObject({volume:320,setCount:5,workoutCount:1});
  }
});
it('私人配置可编辑/不越权；目录改变不重解释记录；未知及缺失不同，错误原类型拒绝', async()=>{
  const app=await getApp(),a=await createUser(app,'classification-custom'),b=await createUser(app,'classification-private');const headers=()=>({...authHeader(a),'x-operation-id':opKey()});
  const ex=(await app.inject({method:'POST',url:'/api/exercises',headers:headers(),payload:{name:'私人带助力',category:'背',equipment:'弹力带',loadType:'bandAssistance',trainingPurpose:'resistance',muscleTags:['背阔肌'],aliases:['T1动作']}})).json().exercise;
  expect(ex).toMatchObject({loadType:'bandAssistance',muscleTags:['背阔肌']});const w=await prisma.workout.create({data:{userId:a.id,exercises:{create:{exerciseId:ex.id,order:1}}},include:{exercises:true}});
  const url='/api/workout-sets',base={workoutExerciseId:w.exercises[0]!.id,reps:8,loadType:'bandAssistance',trainingPurpose:'resistance',weight:null,resistanceNote:'我的T1'};
  const made=await app.inject({method:'POST',url,headers:headers(),payload:base});expect(made.statusCode,made.body).toBe(201);
  expect((await app.inject({method:'PUT',url:`/api/exercises/${ex.id}`,headers:headers(),payload:{loadType:'external',equipment:'绳索'}})).statusCode).toBe(200);
  expect((await app.inject({url:`/api/workouts/${w.id}`,headers:authHeader(a)})).json().workout.exercises[0].sets[0]).toMatchObject({loadType:'bandAssistance',weight:null,resistanceNote:'我的T1'});
  expect((await app.inject({method:'PUT',url:`/api/exercises/${ex.id}`,headers:{...authHeader(b),'x-operation-id':opKey()},payload:{loadType:'external'}})).statusCode).toBe(404);
  const system=await prisma.exercise.findFirstOrThrow({where:{isSystem:true,name:'卧推'}});expect((await app.inject({method:'PUT',url:`/api/exercises/${system.id}`,headers:headers(),payload:{muscleTags:['臀部']}})).statusCode).toBe(404);
  for(const patch of [{weight:20},{loadType:'bad'},{trainingPurpose:'cardio'},{loadType:'none',weight:1},{loadType:'assistance',weight:-1},{loadType:'bodyweight',weight:1},{resistanceNote:3},{trainingPurpose:3},{loadType:'unknown',weightConvention:'bad'}])expect((await app.inject({method:'POST',url,headers:headers(),payload:{...base,...patch}})).statusCode).toBe(400);
  const unknown=await app.inject({method:'POST',url,headers:headers(),payload:{...base,loadType:'unknown',resistanceNote:null}});expect(unknown.statusCode,unknown.body).toBe(201);
  expect((await app.inject({method:'DELETE',url:`/api/workout-sets/${unknown.json().set.id}`,headers:headers()})).statusCode).toBe(204);
});
