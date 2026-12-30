-- 只扩展实际记录，旧行保留重量/次数语义，不推断时长、组角色或RIR。
ALTER TABLE "Exercise" ADD COLUMN "recordMode" VARCHAR(8) NOT NULL DEFAULT 'reps', ADD COLUMN "cardioType" VARCHAR(16);
ALTER TABLE "WorkoutSet" ALTER COLUMN "weight" DROP NOT NULL, ALTER COLUMN "reps" DROP NOT NULL,
 ADD COLUMN "recordType" VARCHAR(8) NOT NULL DEFAULT 'reps', ADD COLUMN "durationSeconds" INTEGER,
 ADD COLUMN "setRole" VARCHAR(8), ADD COLUMN "rir" INTEGER, ADD COLUMN "cardioType" VARCHAR(16),
 ADD COLUMN "distanceMeters" DOUBLE PRECISION, ADD COLUMN "rpe" DOUBLE PRECISION,
 ADD COLUMN "averageHeartRate" INTEGER, ADD COLUMN "notes" VARCHAR(500), ADD COLUMN "rounds" INTEGER,
 ADD COLUMN "workSeconds" INTEGER, ADD COLUMN "recoverySeconds" INTEGER, ADD COLUMN "count" INTEGER, ADD COLUMN "floors" INTEGER;
ALTER TABLE "Exercise" ADD CONSTRAINT "Exercise_record_mode_check" CHECK (
 "recordMode" IN ('reps','timed','cardio') AND (("recordMode" = 'cardio' AND "cardioType" IS NOT NULL AND "cardioType" IN ('running','walking','cycling','swimming','rowing','elliptical','stairs','rope')) OR ("recordMode" <> 'cardio' AND "cardioType" IS NULL)));
ALTER TABLE "WorkoutSet" ADD CONSTRAINT "WorkoutSet_record_shape_check" CHECK (
 ("recordType" = 'reps' AND "weight" IS NOT NULL AND "reps" IS NOT NULL AND "reps" BETWEEN 1 AND 999 AND "durationSeconds" IS NULL AND "cardioType" IS NULL)
 OR ("recordType" = 'timed' AND "reps" IS NULL AND "rir" IS NULL AND "durationSeconds" IS NOT NULL AND "durationSeconds" BETWEEN 1 AND 86400 AND "cardioType" IS NULL)
 OR ("recordType" = 'cardio' AND "weight" IS NULL AND "reps" IS NULL AND "setRole" IS NULL AND "rir" IS NULL AND "cardioType" IS NOT NULL AND "durationSeconds" IS NOT NULL AND "durationSeconds" BETWEEN 1 AND 86400 AND "cardioType" IN ('running','walking','cycling','swimming','rowing','elliptical','stairs','rope')));
ALTER TABLE "WorkoutSet" ADD CONSTRAINT "WorkoutSet_quality_check" CHECK (("setRole" IS NULL OR "setRole" IN ('warmup','work')) AND ("rir" IS NULL OR "rir" BETWEEN 0 AND 10));
-- 仅动作默认录入元数据按明确配置更新，历史记录保持reps。
UPDATE "Exercise" SET "recordMode"='timed' WHERE "isSystem"=true AND name IN ('平板支撑','侧桥','靠墙静蹲');
INSERT INTO "Exercise" (name,category,equipment,"recordMode","cardioType","isSystem","createdAt","updatedAt")
SELECT name,category,equipment,mode,cardio,true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP FROM (VALUES
 ('侧桥','核心','自重','timed',NULL),('靠墙静蹲','腿','自重','timed',NULL),
 ('跑步','其他','其他','cardio','running'),('步行','其他','其他','cardio','walking'),
 ('骑行','其他','其他','cardio','cycling'),('游泳','其他','其他','cardio','swimming'),
 ('划船机','其他','固定器械','cardio','rowing'),('椭圆机','其他','固定器械','cardio','elliptical'),
 ('登阶/爬楼','其他','其他','cardio','stairs'),('跳绳','其他','其他','cardio','rope')) AS x(name,category,equipment,mode,cardio)
WHERE NOT EXISTS(SELECT 1 FROM "Exercise" e WHERE e."isSystem"=true AND e.name=x.name);
