import { OPENGYM_CATALOG, EXERCISE_EQUIPMENT } from '@jiansheng/shared';

/** 只生成待审查的增量SQL，应用迁移/seed由运维显式执行。原ID/定义/快照一律不更新。 */
export function opengymCatalogSql(): string {
  const json = JSON.stringify(OPENGYM_CATALOG.map(({ sourceId: _sourceId, ...definition }) => definition), null, 2);
  return `-- OpenGym f049465c英文动作元数据参考；只补32项，不合并同名私人动作，不重解释历史。
-- 同名系统项无论是否已编辑均保留；不生成legacyRecordProfile，不更改旧迁移。
BEGIN;
SELECT pg_advisory_xact_lock(20261008, 1);
ALTER TABLE "Exercise" DROP CONSTRAINT "Exercise_equipment_check";
ALTER TABLE "Exercise" ADD CONSTRAINT "Exercise_equipment_check" CHECK (equipment IN (${EXERCISE_EQUIPMENT.map(v => `'${v.replaceAll("'", "''")}'`).join(',')}));
INSERT INTO "Exercise" (name,category,equipment,"recordMode","cardioType","muscleTags",aliases,"loadType","trainingPurpose","weightConvention","isSystem","createdAt","updatedAt")
 SELECT c.name,c.category,c.equipment,c."recordMode",c."cardioType",c."muscleTags",c.aliases,c."loadType",c."trainingPurpose",c."weightConvention",true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
 FROM jsonb_to_recordset('${json.replaceAll("'", "''")}'::jsonb)
 AS c(name text,category text,equipment text,"recordMode" text,"cardioType" text,"muscleTags" text[],aliases text[],"loadType" text,"trainingPurpose" text,"weightConvention" text)
 WHERE NOT EXISTS (SELECT 1 FROM "Exercise" e WHERE e."isSystem" AND e.name=c.name);
COMMIT;
`;
}
