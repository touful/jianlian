import { expect, it } from 'vitest';
import pg from 'pg';
import { readFileSync, readdirSync } from 'node:fs';
import { OPENGYM_CATALOG } from '@jiansheng/shared';
it('真实PG事务隔离schema升级：保留旧行/关联/回执，按系统身份补全，私人及变更定义不猜；新增CHECK拒绝非法写', async () => {
  const url=new URL(process.env.DATABASE_URL!);expect(['127.0.0.1','localhost','[::1]']).toContain(url.hostname);expect(url.pathname).toBe('/jiansheng_security_test');
  const client=new pg.Client({connectionString:url.toString()});await client.connect();
  const root=new URL('../prisma/migrations/',import.meta.url);const name='20261019000000_action_semantics';
  try{
    await client.query('BEGIN');await client.query('CREATE SCHEMA action_semantics_upgrade');await client.query('SET LOCAL search_path TO action_semantics_upgrade');
    for(const d of readdirSync(root).filter(n=>n<name&&/^\d/.test(n)).sort())await client.query(readFileSync(new URL(d+'/migration.sql',root),'utf8'));
    await client.query(`INSERT INTO "User"(username,"passwordHash","updatedAt") VALUES ('isolated-fixture','fake',now());
      INSERT INTO "Exercise"(name,category,equipment,"isSystem","updatedAt") VALUES ('卧推','胸','杠铃',true,now()),('辅助引体向上','背','固定器械',true,now()),('俯卧撑','胸','自重',true,now()),('腿屈伸','腿','其他',true,now());
      INSERT INTO "Exercise"(name,category,equipment,"isSystem","userId","updatedAt") VALUES ('辅助双杠臂屈伸','胸','固定器械',false,1,now());
      INSERT INTO "Workout"("userId","updatedAt") VALUES(1,now());
      INSERT INTO "WorkoutExercise"("workoutId","exerciseId","order") SELECT 1,id,row_number() over(order by id) FROM "Exercise" WHERE name IN ('卧推','辅助引体向上','俯卧撑','腿屈伸','辅助双杠臂屈伸');
      INSERT INTO "WorkoutSet"("workoutExerciseId",weight,reps,"setNumber","updatedAt") SELECT id,CASE WHEN "order"=3 THEN 0 ELSE 45 END,8,1,now() FROM "WorkoutExercise";
      INSERT INTO "WorkoutMutation"("userId",key,fingerprint,result) VALUES(1,'00000000-0000-4000-8000-000000000010',repeat('a',64),'{"immutable":"old original receipt"}');`);
    await client.query(`INSERT INTO "Exercise"(name,category,equipment,"recordMode","isSystem","updatedAt") VALUES('平板支撑','核心','自重','timed',true,now());
      INSERT INTO "WorkoutExercise"("workoutId","exerciseId","order") SELECT 1,id,9 FROM "Exercise" WHERE name='平板支撑';
      INSERT INTO "WorkoutSet"("workoutExerciseId",weight,reps,"setNumber","updatedAt") SELECT id,0,1,1,now() FROM "WorkoutExercise" WHERE "order"=9;
      INSERT INTO "WorkoutSet"("workoutExerciseId",weight,reps,"recordType","durationSeconds","setNumber","updatedAt") SELECT id,5,NULL,'timed',40,2,now() FROM "WorkoutExercise" WHERE "order"=9;`);
    await client.query(`INSERT INTO "Exercise"(name,category,equipment,"isSystem","updatedAt") VALUES('杠铃滚腹','核心','杠铃',true,now());
      INSERT INTO "WorkoutExercise"("workoutId","exerciseId","order") SELECT 1,id,10 FROM "Exercise" WHERE name='杠铃滚腹';
      INSERT INTO "WorkoutSet"("workoutExerciseId",weight,reps,"setNumber","updatedAt") SELECT id,20,8,1,now() FROM "WorkoutExercise" WHERE "order"=10;`);
    const beforeSets=(await client.query('SELECT * FROM "WorkoutSet" ORDER BY id')).rows, beforeEntries=(await client.query('SELECT * FROM "WorkoutExercise" ORDER BY id')).rows, beforeReceipts=(await client.query('SELECT * FROM "WorkoutMutation" ORDER BY id')).rows;
    await client.query(readFileSync(new URL(name+'/migration.sql',root),'utf8'));
    const after=(await client.query('SELECT * FROM "WorkoutSet" ORDER BY id')).rows;
    expect(after.map(({loadType,trainingPurpose,weightConvention,resistanceNote,...old})=>old)).toEqual(beforeSets);
    expect((await client.query('SELECT * FROM "WorkoutExercise" ORDER BY id')).rows).toEqual(beforeEntries);expect((await client.query('SELECT * FROM "WorkoutMutation" ORDER BY id')).rows).toEqual(beforeReceipts);
    const explained=(await client.query('SELECT e.name,s."loadType",s."trainingPurpose",s.weight,s.reps FROM "WorkoutSet" s JOIN "WorkoutExercise" we ON we.id=s."workoutExerciseId" JOIN "Exercise" e ON e.id=we."exerciseId"')).rows;
    expect(explained.find(r=>r.name==='辅助引体向上')).toMatchObject({loadType:'assistance',weight:'45.00',reps:8});expect(explained.find(r=>r.name==='俯卧撑')).toMatchObject({loadType:'bodyweight',weight:'0.00',reps:8});expect(explained.find(r=>r.name==='辅助双杠臂屈伸').loadType).toBeNull();expect(explained.find(r=>r.name==='腿屈伸').loadType).toBeNull();
    expect(after.find(r=>r.weight==='0.00' && r.reps===1)).toMatchObject({recordType:'reps',durationSeconds:null,loadType:'bodyweight'});
    expect(after.find(r=>r.durationSeconds===40)).toMatchObject({weight:'5.00',loadType:'added',trainingPurpose:'resistance'});
    expect(explained.find(r=>r.name==='杠铃滚腹')).toMatchObject({loadType:'unknown',weight:'20.00',reps:8});
    const rollout=(await client.query(`SELECT "loadType","legacyRecordProfile" FROM "Exercise" WHERE name='杠铃滚腹'`)).rows[0];expect(rollout).toMatchObject({loadType:'bodyweight',legacyRecordProfile:{loadType:'unknown'}});
    const catalog=(await client.query('SELECT name,"loadType","trainingPurpose" FROM "Exercise" WHERE "isSystem"')).rows;expect(catalog.length).toBe(262);expect(catalog.some(e=>OPENGYM_CATALOG.some(n=>n.name===e.name))).toBe(false);expect(catalog.find(e=>e.name==='单腿站立')).toMatchObject({trainingPurpose:'balance',loadType:'none'});
    const id=after[0].id;
    for(const patch of [`"loadType"='bandResistance',weight=1`,`"loadType"='bodyweight',weight=1`,`"loadType"='none',weight=1`,`"loadType"='bad'`,`"trainingPurpose"='bad'`,`weight=-1`]){
      await client.query('SAVEPOINT illegal');await expect(client.query(`UPDATE "WorkoutSet" SET ${patch} WHERE id=$1`,[id])).rejects.toMatchObject({code:'23514'});await client.query('ROLLBACK TO SAVEPOINT illegal');
    }
  }finally{await client.query('ROLLBACK');await client.end();}
});
