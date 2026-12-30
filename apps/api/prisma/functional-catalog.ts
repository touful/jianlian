import { FUNCTIONAL_CATALOG } from '@jiansheng/shared';

/** 自托管目录增量：只补缺失的系统动作。 */
export function functionalCatalogSql(): string {
  const json = JSON.stringify(FUNCTIONAL_CATALOG, null, 2).replaceAll("'", "''");
  return `-- 自托管目录：仅插入缺失的系统动作，保留所有私人动作。
BEGIN;
SELECT pg_advisory_xact_lock(20261008, 1);
INSERT INTO "Exercise" (name,category,equipment,"recordMode","cardioType","muscleTags",aliases,"loadType","trainingPurpose","weightConvention","isSystem","createdAt","updatedAt")
 SELECT c.name,c.category,c.equipment,c."recordMode",c."cardioType",c."muscleTags",c.aliases,c."loadType",c."trainingPurpose",c."weightConvention",true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
 FROM jsonb_to_recordset('${json}'::jsonb)
 AS c(name text,category text,equipment text,"recordMode" text,"cardioType" text,"muscleTags" text[],aliases text[],"loadType" text,"trainingPurpose" text,"weightConvention" text)
 WHERE NOT EXISTS(SELECT 1 FROM "Exercise" e WHERE e."isSystem" AND e.name=c.name);
COMMIT;
`;
}
