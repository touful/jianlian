import { SYSTEM_EXERCISES } from './seed-data';
import { NEW_SYSTEM_EXERCISES, LEGACY_LOAD_OVERRIDES, OPENGYM_CATALOG, FUNCTIONAL_CATALOG } from '@jiansheng/shared';

/** 0.2.38已发布迁移的262项快照生成器；后续目录增量不得进入历史SQL。 */
export function actionSemanticsSql(): string {
  const q = (v: string) => `'${v.replaceAll("'", "''")}'`;
  const json = JSON.stringify(SYSTEM_EXERCISES.filter(e => ![...OPENGYM_CATALOG, ...FUNCTIONAL_CATALOG].some(n => n.name === e.name)).map(e => ({ ...e, legacyLoadType: LEGACY_LOAD_OVERRIDES[e.name] ?? e.loadType, legacy: !NEW_SYSTEM_EXERCISES.some(n => n.name === e.name) })), null, 2);
  return `-- 增量扩展：保留原ID、原组值、时间、关联、回执。不得修改旧迁移。
ALTER TABLE "Exercise" ADD COLUMN "legacyRecordProfile" JSONB, ADD COLUMN "muscleTags" TEXT[] NOT NULL DEFAULT '{}', ADD COLUMN aliases TEXT[] NOT NULL DEFAULT '{}',
 ADD COLUMN "loadType" VARCHAR(20) NOT NULL DEFAULT 'unknown', ADD COLUMN "trainingPurpose" VARCHAR(16) NOT NULL DEFAULT 'unknown', ADD COLUMN "weightConvention" VARCHAR(16) NOT NULL DEFAULT 'unspecified';
ALTER TABLE "WorkoutSet" ADD COLUMN "loadType" VARCHAR(20), ADD COLUMN "trainingPurpose" VARCHAR(16), ADD COLUMN "weightConvention" VARCHAR(16), ADD COLUMN "resistanceNote" VARCHAR(100);
CREATE TEMP TABLE action_catalog ON COMMIT DROP AS SELECT * FROM jsonb_to_recordset(${q(json)}::jsonb) AS x(legacy boolean,"legacyLoadType" text,name text,category text,equipment text,"recordMode" text,"cardioType" text,"muscleTags" text[],aliases text[],"loadType" text,"trainingPurpose" text,"weightConvention" text);
-- 仅匹配固定历史定义的系统身份；同名私人项、重复或定义已改均不推断。
CREATE TEMP TABLE action_identities ON COMMIT DROP AS
 SELECT e.id,c.* FROM "Exercise" e JOIN action_catalog c ON e.name=c.name AND e.category=c.category AND e.equipment=c.equipment AND e."recordMode"=c."recordMode" AND e."cardioType" IS NOT DISTINCT FROM c."cardioType"
 WHERE c.legacy AND e."isSystem" AND e."userId" IS NULL AND (SELECT count(*) FROM "Exercise" e2 WHERE e2."isSystem" AND e2.name=e.name)=1;
UPDATE "Exercise" e SET "legacyRecordProfile"=jsonb_build_object('loadType',c."legacyLoadType",'trainingPurpose',c."trainingPurpose",'weightConvention',c."weightConvention"),"muscleTags"=c."muscleTags",aliases=c.aliases,"loadType"=c."loadType","trainingPurpose"=c."trainingPurpose","weightConvention"=c."weightConvention" FROM action_identities c WHERE e.id=c.id;
-- 实际记录补充解释快照。原数值原封不动；旧0×1仍是reps，不补体重、不产生组。
UPDATE "WorkoutSet" s SET "loadType"=CASE WHEN s."recordType"='cardio' THEN 'none' WHEN c."trainingPurpose"='cardio' THEN 'unknown' WHEN c."legacyLoadType"='bodyweight' AND s.weight>0 THEN 'added' ELSE c."legacyLoadType" END,
 "trainingPurpose"=CASE WHEN s."recordType"='cardio' THEN 'cardio' WHEN c."trainingPurpose"='cardio' THEN 'unknown' ELSE c."trainingPurpose" END,"weightConvention"=CASE WHEN s."recordType"='cardio' THEN 'unspecified' ELSE c."weightConvention" END
 FROM "WorkoutExercise" we,action_identities c WHERE we.id=s."workoutExerciseId" AND we."exerciseId"=c.id;
-- 实际心肺类型自身已明确，无需借目录/名称推测。
UPDATE "WorkoutSet" SET "loadType"='none',"trainingPurpose"='cardio',"weightConvention"='unspecified' WHERE "recordType"='cardio';
INSERT INTO "Exercise" (name,category,equipment,"recordMode","cardioType","muscleTags",aliases,"loadType","trainingPurpose","weightConvention","isSystem","createdAt","updatedAt")
 SELECT c.name,c.category,c.equipment,c."recordMode",c."cardioType",c."muscleTags",c.aliases,c."loadType",c."trainingPurpose",c."weightConvention",true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP FROM action_catalog c
 WHERE NOT EXISTS (SELECT 1 FROM "Exercise" e WHERE e."isSystem" AND e.name=c.name);
ALTER TABLE "WorkoutSet" DROP CONSTRAINT "WorkoutSet_record_shape_check";
ALTER TABLE "WorkoutSet" ADD CONSTRAINT "WorkoutSet_record_shape_check" CHECK (
 ("recordType"='reps' AND (weight IS NOT NULL OR "loadType" IS NOT NULL) AND reps IS NOT NULL AND reps BETWEEN 1 AND 999 AND "durationSeconds" IS NULL AND "cardioType" IS NULL)
 OR ("recordType"='timed' AND reps IS NULL AND rir IS NULL AND "durationSeconds" BETWEEN 1 AND 86400 AND "durationSeconds" IS NOT NULL AND "cardioType" IS NULL)
 OR ("recordType"='cardio' AND weight IS NULL AND reps IS NULL AND "setRole" IS NULL AND rir IS NULL AND "durationSeconds" BETWEEN 1 AND 86400 AND "durationSeconds" IS NOT NULL AND "cardioType" IS NOT NULL AND "cardioType" IN ('running','walking','cycling','swimming','rowing','elliptical','stairs','rope')));
ALTER TABLE "WorkoutSet" ADD CONSTRAINT "WorkoutSet_load_check" CHECK (
 ("loadType" IS NULL OR "loadType" IN ('external','bodyweight','added','assistance','bandResistance','bandAssistance','none','unknown')) AND
 ("trainingPurpose" IS NULL OR "trainingPurpose" IN ('resistance','cardio','mobility','balance','unknown')) AND
 ("weightConvention" IS NULL OR "weightConvention" IN ('unspecified','total','perHand','perSide','stack')) AND
 ("loadType" NOT IN ('none','bandResistance','bandAssistance') OR weight IS NULL) AND
 ("loadType"<>'bodyweight' OR weight IS NULL OR weight=0) AND (weight IS NULL OR weight BETWEEN 0 AND 999.9) AND
 ("recordType"<>'cardio' OR (("loadType" IS NULL OR "loadType"='none') AND ("trainingPurpose" IS NULL OR "trainingPurpose"='cardio') AND "resistanceNote" IS NULL AND ("weightConvention" IS NULL OR "weightConvention"='unspecified'))) AND
 ("recordType"='cardio' OR "trainingPurpose" IS NULL OR "trainingPurpose"<>'cardio') AND
 ("loadType" NOT IN ('none','bodyweight','bandResistance','bandAssistance') OR "weightConvention" IS NULL OR "weightConvention"='unspecified'));
ALTER TABLE "Exercise" ADD CONSTRAINT "Exercise_profile_check" CHECK (
 "loadType" IN ('external','bodyweight','added','assistance','bandResistance','bandAssistance','none','unknown') AND
 "trainingPurpose" IN ('resistance','cardio','mobility','balance','unknown') AND "weightConvention" IN ('unspecified','total','perHand','perSide','stack'));
`;
}
