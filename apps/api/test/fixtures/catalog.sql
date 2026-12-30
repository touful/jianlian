-- 仅用于隔离测试库的回归夹具。
BEGIN;
DO $$ BEGIN IF current_database() <> 'jiansheng_security_test' THEN RAISE EXCEPTION 'test database required'; END IF; END $$;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT id FROM "User" WHERE username = 'fixture-owner' FOR UPDATE;
LOCK TABLE "Exercise" IN SHARE ROW EXCLUSIVE MODE;

CREATE TEMP TABLE catalog_names (name text PRIMARY KEY, category text NOT NULL) ON COMMIT DROP;
INSERT INTO catalog_names VALUES
('卧推','胸'),
('上斜卧推','胸'),
('哑铃卧推','胸'),
('哑铃飞鸟','胸'),
('绳索夹胸','胸'),
('引体向上','背'),
('高位下拉','背'),
('杠铃划船','背'),
('坐姿划船','背'),
('单臂哑铃划船','背'),
('杠铃推举','肩'),
('哑铃推举','肩'),
('侧平举','肩'),
('俯身飞鸟','肩'),
('深蹲','腿'),
('腿举','腿'),
('腿屈伸','腿'),
('腿弯举','腿'),
('罗马尼亚硬拉','腿'),
('硬拉','腿'),
('杠铃弯举','肱二头'),
('哑铃弯举','肱二头'),
('锤式弯举','肱二头'),
('绳索下压','肱三头'),
('窄距卧推','肱三头'),
('臂屈伸','肱三头'),
('卷腹','核心'),
('悬垂举腿','核心'),
('平板支撑','核心'),
('上斜哑铃卧推','胸'),
('下斜哑铃卧推','胸'),
('史密斯卧推','胸'),
('史密斯上斜卧推','胸'),
('器械推胸','胸'),
('蝴蝶机夹胸','胸'),
('俯卧撑','胸'),
('上斜哑铃飞鸟','胸'),
('窄握高位下拉','背'),
('反握高位下拉','背'),
('胸托划船','背'),
('T杠划船','背'),
('器械划船','背'),
('直臂下压','背'),
('反手引体向上','背'),
('单臂绳索划船','背'),
('宽握坐姿划船','背'),
('器械推肩','肩'),
('绳索侧平举','肩'),
('器械侧平举','肩'),
('反向蝴蝶机','肩'),
('面拉','肩'),
('阿诺德推举','肩'),
('哑铃前平举','肩'),
('哑铃耸肩','肩'),
('前蹲','腿'),
('哈克深蹲','腿'),
('史密斯深蹲','腿'),
('保加利亚分腿蹲','腿'),
('哑铃箭步蹲','腿'),
('杠铃臀推','腿'),
('臀桥','腿'),
('器械髋外展','腿'),
('器械髋内收','腿'),
('站姿提踵','腿'),
('坐姿提踵','腿'),
('高脚杯深蹲','腿'),
('哑铃罗马尼亚硬拉','腿'),
('相扑硬拉','腿'),
('坐姿腿弯举','腿'),
('单腿腿举','腿'),
('上斜哑铃弯举','肱二头'),
('牧师凳弯举','肱二头'),
('绳索弯举','肱二头'),
('集中弯举','肱二头'),
('反握杠铃弯举','肱二头'),
('器械弯举','肱二头'),
('直杆下压','肱三头'),
('过顶绳索臂屈伸','肱三头'),
('仰卧杠铃臂屈伸','肱三头'),
('单臂绳索下压','肱三头'),
('哑铃颈后臂屈伸','肱三头'),
('哑铃俯身臂屈伸','肱三头'),
('绳索卷腹','核心'),
('反向卷腹','核心'),
('健腹轮','核心'),
('仰卧举腿','核心'),
('器械卷腹','核心'),
('倒蹬腿举','腿'),
('上斜器械推胸','胸'),
('上斜器械推肩','肩'),
('辅助引体向上','背'),
('下斜杠铃卧推','胸'),
('宽握杠铃卧推','胸'),
('史密斯下斜卧推','胸'),
('绳索卧推','胸'),
('上斜绳索卧推','胸'),
('下斜绳索卧推','胸'),
('低位绳索夹胸','胸'),
('高位绳索夹胸','胸'),
('仰卧绳索飞鸟','胸'),
('下斜哑铃飞鸟','胸'),
('对握哑铃卧推','胸'),
('单臂哑铃卧推','胸'),
('上斜单臂哑铃卧推','胸'),
('下斜器械推胸','胸'),
('辅助双杠臂屈伸','胸'),
('双杠臂屈伸（胸）','胸'),
('宽距俯卧撑','胸'),
('弓箭俯卧撑','胸'),
('墙壁俯卧撑','胸'),
('悬吊俯卧撑','胸'),
('对握引体向上','背'),
('宽握引体向上','背'),
('肩胛引体向上','背'),
('弓箭引体向上','背'),
('悬吊划船','背'),
('反握杠铃划船','背'),
('潘德雷划船','背'),
('史密斯划船','背'),
('单臂杠铃划船','背'),
('双臂哑铃划船','背'),
('单臂绳索下拉','背'),
('对握高位下拉','背'),
('绳索对握划船','背'),
('高位绳索划船','背'),
('高位器械划船','背'),
('单臂器械划船','背'),
('器械高位下拉','背'),
('器械上拉','背'),
('哑铃上拉','背'),
('器械背伸','背'),
('杠铃前平举','肩'),
('绳索前平举','肩'),
('绳索反向飞鸟','肩'),
('上斜俯卧哑铃飞鸟','肩'),
('上斜俯卧哑铃Y举','肩'),
('上斜俯卧哑铃T举','肩'),
('坐姿哑铃侧平举','肩'),
('支撑单臂哑铃侧平举','肩'),
('单臂哑铃推举','肩'),
('站姿哑铃推举','肩'),
('绳索推肩','肩'),
('史密斯推肩','肩'),
('单臂器械推肩','肩'),
('杠铃直立划船','肩'),
('哑铃直立划船','肩'),
('绳索直立划船','肩'),
('杠铃耸肩','肩'),
('史密斯耸肩','肩'),
('绳索耸肩','肩'),
('器械耸肩','肩'),
('杠铃箱式深蹲','腿'),
('高杠深蹲','腿'),
('低杠深蹲','腿'),
('泽奇深蹲','腿'),
('杠铃过顶深蹲','腿'),
('史密斯相扑深蹲','腿'),
('史密斯哈克深蹲','腿'),
('史密斯前蹲','腿'),
('杠铃箭步蹲','腿'),
('杠铃后撤箭步蹲','腿'),
('杠铃侧弓步','腿'),
('哑铃登阶','腿'),
('杠铃登阶','腿'),
('悬吊分腿蹲','腿'),
('手枪深蹲','腿'),
('杠铃早安式','腿'),
('架上硬拉','腿'),
('杠铃直腿硬拉','腿'),
('哑铃硬拉','腿'),
('单腿哑铃硬拉','腿'),
('史密斯硬拉','腿'),
('绳索拉臀','腿'),
('绳索后踢腿','腿'),
('绳索髋内收','腿'),
('跪姿器械腿弯举','腿'),
('北欧腿弯举','腿'),
('器械反向挺身','腿'),
('杠铃站姿提踵','腿'),
('哑铃站姿提踵','腿'),
('史密斯站姿提踵','腿'),
('腿举机提踵','腿'),
('单腿哑铃提踵','腿'),
('曲杆弯举','肱二头'),
('窄握曲杆弯举','肱二头'),
('反握曲杆弯举','肱二头'),
('曲杆蜘蛛弯举','肱二头'),
('哑铃牧师凳弯举','肱二头'),
('绳索牧师凳弯举','肱二头'),
('单臂绳索弯举','肱二头'),
('绳索锤式弯举','肱二头'),
('反握绳索弯举','肱二头'),
('高位绳索弯举','肱二头'),
('上斜哑铃锤式弯举','肱二头'),
('交叉哑铃锤式弯举','肱二头'),
('佐特曼弯举','肱二头'),
('交替哑铃弯举','肱二头'),
('坐姿哑铃弯举','肱二头'),
('杠铃拖曳弯举','肱二头'),
('V杆下压','肱三头'),
('反握绳索下压','肱三头'),
('仰卧绳索臂屈伸','肱三头'),
('上斜绳索臂屈伸','肱三头'),
('单臂过顶绳索臂屈伸','肱三头'),
('仰卧哑铃臂屈伸','肱三头'),
('站姿哑铃臂屈伸','肱三头'),
('上斜曲杆臂屈伸','肱三头'),
('坐姿曲杆臂屈伸','肱三头'),
('史密斯窄距卧推','肱三头'),
('器械臂屈伸','肱三头'),
('器械下压臂屈伸','肱三头'),
('凳上臂屈伸','肱三头'),
('吊环臂屈伸','肱三头'),
('自行车卷腹','核心'),
('交替触踝卷腹','核心'),
('侧卷腹','核心'),
('俄罗斯转体','核心'),
('绳索伐木','核心'),
('绳索侧屈','核心'),
('哑铃侧屈','核心'),
('绳索反向卷腹','核心'),
('坐姿绳索卷腹','核心'),
('悬垂提膝','核心'),
('双杠举腿','核心'),
('杠铃滚腹','核心'),
('屈膝卷腹','核心'),
('平板支撑交替拍肩','核心'),
('杠铃腕弯举','其他'),
('反握杠铃腕弯举','其他'),
('绳索腕弯举','其他'),
('反握绳索腕弯举','其他'),
('史密斯腕弯举','其他'),
('器械握力训练','其他');

CREATE TEMP TABLE catalog_promotions (old_name text PRIMARY KEY, name text, category text) ON COMMIT DROP;
INSERT INTO catalog_promotions VALUES
('测试腿举乙', '倒蹬腿举', '腿'),
('测试推胸丙', '上斜器械推胸', '胸'),
('测试推肩丁', '上斜器械推肩', '肩'),
('辅助引体向上', '辅助引体向上', '背');

CREATE TEMP TABLE catalog_context (user_id integer, source_id integer, target_id integer) ON COMMIT DROP;
DO $$
DECLARE u integer; src integer; dst integer;
BEGIN
  SELECT id INTO STRICT u FROM "User" WHERE username = 'fixture-owner';
  SELECT id INTO STRICT src FROM "Exercise" WHERE "userId" = u AND NOT "isSystem" AND name = '测试内收甲' AND "deletedAt" IS NULL;
  SELECT id INTO STRICT dst FROM "Exercise" WHERE "isSystem" AND "userId" IS NULL AND name = '器械髋内收' AND category = '腿' AND "deletedAt" IS NULL;
  IF (SELECT count(*) FROM "Exercise" e JOIN catalog_promotions p ON e.name=p.old_name WHERE e."userId"=u AND NOT e."isSystem" AND e."deletedAt" IS NULL) <> 4 THEN
    RAISE EXCEPTION '四个待转系统的私人动作不符合基线';
  END IF;
  IF EXISTS (SELECT 1 FROM "Exercise" e JOIN catalog_promotions p ON e.name=p.name WHERE e."isSystem") THEN
    RAISE EXCEPTION '目标系统动作名称已存在，停止避免拆分历史 ID';
  END IF;
  IF EXISTS (SELECT 1 FROM "WorkoutExercise" we JOIN "Workout" w ON w.id=we."workoutId" JOIN "Exercise" e ON e.id=we."exerciseId" WHERE (e.id=src OR (e."userId"=u AND e.name IN (SELECT old_name FROM catalog_promotions))) AND w."userId"<>u) THEN
    RAISE EXCEPTION '私人动作出现其他账号历史关联，停止';
  END IF;
  IF EXISTS (SELECT 1 FROM "ExerciseSetting" WHERE "exerciseId"=src AND "userId"<>u) OR EXISTS (SELECT 1 FROM "ExerciseSetting" WHERE "exerciseId"=dst AND "userId"=u) THEN
    RAISE EXCEPTION '源/目标休息设置冲突，停止';
  END IF;
  IF (SELECT count(*) FROM "Exercise" WHERE "isSystem") <> 87 OR EXISTS (SELECT 1 FROM "Exercise" e LEFT JOIN catalog_names c ON c.name=e.name AND c.category=e.category WHERE e."isSystem" AND (c.name IS NULL OR e."deletedAt" IS NOT NULL OR e."userId" IS NOT NULL)) THEN
    RAISE EXCEPTION '既有系统目录不符合 87 项基线';
  END IF;
  INSERT INTO catalog_context VALUES (u,src,dst);
END $$;

CREATE TEMP TABLE catalog_before_exercises AS SELECT * FROM "Exercise";
CREATE TEMP TABLE catalog_before_entries AS SELECT * FROM "WorkoutExercise";
CREATE TEMP TABLE catalog_before_settings AS SELECT * FROM "ExerciseSetting";
CREATE TEMP TABLE catalog_before_templates AS SELECT * FROM "WorkoutTemplate";
CREATE TEMP TABLE catalog_unchanged (tag text, digest text) ON COMMIT DROP;
-- 所有实际组值/时间/编号以及训练、日类型、认证和回执只核对摘要，不输出内容。
INSERT INTO catalog_unchanged
SELECT 'sets', md5(coalesce(string_agg(row_to_json(t)::text, '' ORDER BY id), '')) FROM "WorkoutSet" t UNION ALL
SELECT 'workouts', md5(coalesce(string_agg(row_to_json(t)::text, '' ORDER BY id), '')) FROM "Workout" t UNION ALL
SELECT 'users', md5(coalesce(string_agg(row_to_json(t)::text, '' ORDER BY id), '')) FROM "User" t UNION ALL
SELECT 'tokens', md5(coalesce(string_agg(row_to_json(t)::text, '' ORDER BY "userId"), '')) FROM "McpToken" t UNION ALL
SELECT 'sessions', md5(coalesce(string_agg(row_to_json(t)::text, '' ORDER BY id), '')) FROM "Session" t UNION ALL
SELECT 'receipts', md5(coalesce(string_agg(row_to_json(t)::text, '' ORDER BY id), '')) FROM "WorkoutMutation" t UNION ALL
SELECT 'day_types', md5(coalesce(string_agg(row_to_json(t)::text, '' ORDER BY id), '')) FROM "TrainingDayType" t UNION ALL
SELECT 'schedules', md5(coalesce(string_agg(row_to_json(t)::text, '' ORDER BY id), '')) FROM "TrainingDaySchedule" t;

UPDATE "WorkoutExercise" SET "exerciseId"=c.target_id FROM catalog_context c WHERE "exerciseId"=c.source_id;
UPDATE "ExerciseSetting" SET "exerciseId"=c.target_id FROM catalog_context c WHERE "userId"=c.user_id AND "exerciseId"=c.source_id;
UPDATE "WorkoutTemplate" t SET "exerciseIds"=(SELECT jsonb_agg(CASE WHEN v.value::text=c.source_id::text THEN to_jsonb(c.target_id) ELSE v.value END ORDER BY v.ordinality) FROM jsonb_array_elements(t."exerciseIds"::jsonb) WITH ORDINALITY v(value,ordinality)) FROM catalog_context c WHERE t."userId"=c.user_id AND t."exerciseIds"::jsonb @> jsonb_build_array(c.source_id);
-- 留存旧行供恢复，正常动作库只显示目标动作，不物理删除任何历史。
UPDATE "Exercise" SET "deletedAt"=now(), "updatedAt"=now() FROM catalog_context c WHERE id=c.source_id;
UPDATE "Exercise" e SET name=p.name, category=p.category, "isSystem"=true, "userId"=NULL, "updatedAt"=now() FROM catalog_promotions p,catalog_context c WHERE e."userId"=c.user_id AND NOT e."isSystem" AND e.name=p.old_name AND e."deletedAt" IS NULL;
INSERT INTO "Exercise" (name,category,"isSystem","userId","createdAt","updatedAt") SELECT c.name,c.category,true,NULL,now(),now() FROM catalog_names c WHERE NOT EXISTS (SELECT 1 FROM "Exercise" e WHERE e."isSystem" AND e.name=c.name);

DO $$
DECLARE c record;
BEGIN
  SELECT * INTO STRICT c FROM catalog_context;
  IF EXISTS (
    (SELECT id,"workoutId",CASE WHEN "exerciseId"=c.source_id THEN c.target_id ELSE "exerciseId" END,"order","createdAt" FROM catalog_before_entries EXCEPT SELECT id,"workoutId","exerciseId","order","createdAt" FROM "WorkoutExercise")
    UNION ALL
    (SELECT id,"workoutId","exerciseId","order","createdAt" FROM "WorkoutExercise" EXCEPT SELECT id,"workoutId",CASE WHEN "exerciseId"=c.source_id THEN c.target_id ELSE "exerciseId" END,"order","createdAt" FROM catalog_before_entries)
  ) THEN RAISE EXCEPTION '动作历史关联超出预期，回滚'; END IF;
  IF EXISTS (
    (SELECT id,"userId",CASE WHEN "exerciseId"=c.source_id AND "userId"=c.user_id THEN c.target_id ELSE "exerciseId" END,"restSeconds","createdAt","updatedAt" FROM catalog_before_settings EXCEPT SELECT * FROM "ExerciseSetting")
    UNION ALL
    (SELECT * FROM "ExerciseSetting" EXCEPT SELECT id,"userId",CASE WHEN "exerciseId"=c.source_id AND "userId"=c.user_id THEN c.target_id ELSE "exerciseId" END,"restSeconds","createdAt","updatedAt" FROM catalog_before_settings)
  ) THEN RAISE EXCEPTION '休息设置超出预期，回滚'; END IF;
  IF EXISTS (SELECT 1 FROM catalog_before_exercises b LEFT JOIN "Exercise" e ON e.id=b.id WHERE e.id IS NULL OR ((b.id<>c.source_id AND NOT (b."userId"=c.user_id AND b.name IN (SELECT old_name FROM catalog_promotions))) AND row_to_json(e)::jsonb<>row_to_json(b)::jsonb)) THEN
    RAISE EXCEPTION '既有系统动作或其他账号动作发生变化，回滚';
  END IF;
  IF (SELECT count(*) FROM "Exercise" WHERE "isSystem" AND "userId" IS NULL AND "deletedAt" IS NULL) <> 233 OR EXISTS (SELECT 1 FROM catalog_names n LEFT JOIN "Exercise" e ON e.name=n.name AND e.category=n.category AND e."isSystem" WHERE e.id IS NULL) THEN
    RAISE EXCEPTION '系统目录补齐失败，回滚';
  END IF;
  IF EXISTS (WITH current_digest AS (
    SELECT 'sets', md5(coalesce(string_agg(row_to_json(t)::text, '' ORDER BY id), '')) FROM "WorkoutSet" t UNION ALL
    SELECT 'workouts', md5(coalesce(string_agg(row_to_json(t)::text, '' ORDER BY id), '')) FROM "Workout" t UNION ALL
    SELECT 'users', md5(coalesce(string_agg(row_to_json(t)::text, '' ORDER BY id), '')) FROM "User" t UNION ALL
    SELECT 'tokens', md5(coalesce(string_agg(row_to_json(t)::text, '' ORDER BY "userId"), '')) FROM "McpToken" t UNION ALL
    SELECT 'sessions', md5(coalesce(string_agg(row_to_json(t)::text, '' ORDER BY id), '')) FROM "Session" t UNION ALL
    SELECT 'receipts', md5(coalesce(string_agg(row_to_json(t)::text, '' ORDER BY id), '')) FROM "WorkoutMutation" t UNION ALL
    SELECT 'day_types', md5(coalesce(string_agg(row_to_json(t)::text, '' ORDER BY id), '')) FROM "TrainingDayType" t UNION ALL
    SELECT 'schedules', md5(coalesce(string_agg(row_to_json(t)::text, '' ORDER BY id), '')) FROM "TrainingDaySchedule" t)
    SELECT * FROM catalog_unchanged EXCEPT SELECT * FROM current_digest) THEN
    RAISE EXCEPTION '训练数据或其他业务数据被改动，回滚';
  END IF;
  IF EXISTS (WITH expected AS (
    SELECT b.id,b."userId",b.name,CASE WHEN b."userId"=c.user_id AND b."exerciseIds"::jsonb @> jsonb_build_array(c.source_id)
      THEN (SELECT jsonb_agg(CASE WHEN v.value::text=c.source_id::text THEN to_jsonb(c.target_id) ELSE v.value END ORDER BY v.ordinality) FROM jsonb_array_elements(b."exerciseIds"::jsonb) WITH ORDINALITY v(value,ordinality))
      ELSE b."exerciseIds"::jsonb END AS ids,b."createdAt" FROM catalog_before_templates b)
    (SELECT * FROM expected EXCEPT SELECT id,"userId",name,"exerciseIds"::jsonb,"createdAt" FROM "WorkoutTemplate")
    UNION ALL (SELECT id,"userId",name,"exerciseIds"::jsonb,"createdAt" FROM "WorkoutTemplate" EXCEPT SELECT * FROM expected)) THEN
    RAISE EXCEPTION '既有模板变更超出源编号替换，回滚';
  END IF;
END $$;

SELECT (SELECT count(*) FROM "Exercise" WHERE "isSystem" AND "deletedAt" IS NULL) AS system_exercises,
 (SELECT count(*) FROM catalog_before_entries e,catalog_context c WHERE e."exerciseId"=c.source_id) AS moved_entries,
 (SELECT count(*) FROM "WorkoutSet" s JOIN catalog_before_entries e ON e.id=s."workoutExerciseId" JOIN catalog_context c ON e."exerciseId"=c.source_id) AS preserved_sets;
COMMIT;
