-- 仅用于隔离测试库的回归夹具。
BEGIN;
DO $$ BEGIN IF current_database() <> 'jiansheng_security_test' THEN RAISE EXCEPTION 'test database required'; END IF; END $$;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT id FROM "User" ORDER BY id FOR UPDATE;
LOCK TABLE "TrainingDayType" IN SHARE MODE;
LOCK TABLE "TrainingDaySchedule" IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE before_schedules ON COMMIT DROP AS SELECT * FROM "TrainingDaySchedule";
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "TrainingDaySchedule" s JOIN "TrainingDayType" t ON t.id=s."dayTypeId" WHERE s."userId"<>t."userId") THEN
    RAISE EXCEPTION '发现日类型归属不一致，拒绝对齐';
  END IF;
END $$;
CREATE TEMP TABLE changed_schedules ON COMMIT DROP AS
WITH changed AS (
  UPDATE "TrainingDaySchedule" s SET plan=t.plan, notes=t.notes, "updatedAt"=CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
  FROM "TrainingDayType" t
  WHERE s."dayTypeId"=t.id AND s."userId"=t."userId" AND (s.plan IS DISTINCT FROM t.plan OR s.notes IS DISTINCT FROM t.notes)
  RETURNING s.id
) SELECT * FROM changed;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "TrainingDaySchedule" s JOIN "TrainingDayType" t ON t.id=s."dayTypeId" AND t."userId"=s."userId"
    WHERE s.plan IS DISTINCT FROM t.plan OR s.notes IS DISTINCT FROM t.notes) OR
    EXISTS (SELECT 1 FROM before_schedules b FULL JOIN "TrainingDaySchedule" s USING (id)
      WHERE b.id IS NULL OR s.id IS NULL OR
        (to_jsonb(b)-'plan'-'notes'-'updatedAt') IS DISTINCT FROM (to_jsonb(s)-'plan'-'notes'-'updatedAt')) OR
    EXISTS (SELECT 1 FROM before_schedules b JOIN "TrainingDaySchedule" s USING (id)
      WHERE NOT EXISTS (SELECT 1 FROM changed_schedules c WHERE c.id=s.id) AND to_jsonb(b) IS DISTINCT FROM to_jsonb(s)) THEN
    RAISE EXCEPTION '说明对齐不变量失败，回滚';
  END IF;
END $$;
SELECT count(*) AS aligned_dates FROM changed_schedules;
COMMIT;
