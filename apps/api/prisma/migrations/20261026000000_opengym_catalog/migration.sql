-- OpenGym f049465c英文动作元数据参考；只补32项，不合并同名私人动作，不重解释历史。
-- 同名系统项无论是否已编辑均保留；不生成legacyRecordProfile，不更改旧迁移。
BEGIN;
SELECT pg_advisory_xact_lock(20261008, 1);
ALTER TABLE "Exercise" DROP CONSTRAINT "Exercise_equipment_check";
ALTER TABLE "Exercise" ADD CONSTRAINT "Exercise_equipment_check" CHECK (equipment IN ('杠铃','哑铃','绳索','固定器械','史密斯','自重','壶铃','弹力带','悬吊','药球','健身球','半球平衡球','六角杠','其他'));
INSERT INTO "Exercise" (name,category,equipment,"recordMode","cardioType","muscleTags",aliases,"loadType","trainingPurpose","weightConvention","isSystem","createdAt","updatedAt")
 SELECT c.name,c.category,c.equipment,c."recordMode",c."cardioType",c."muscleTags",c.aliases,c."loadType",c."trainingPurpose",c."weightConvention",true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
 FROM jsonb_to_recordset('[
  {
    "name": "弹力带卧推",
    "category": "胸",
    "equipment": "弹力带",
    "loadType": "bandResistance",
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "窄握弹力带下拉",
    "category": "背",
    "equipment": "弹力带",
    "loadType": "bandResistance",
    "muscleTags": [
      "背阔肌"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "弹力带前平举",
    "category": "肩",
    "equipment": "弹力带",
    "loadType": "bandResistance",
    "muscleTags": [
      "肩前束"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "弹力带反向飞鸟",
    "category": "肩",
    "equipment": "弹力带",
    "loadType": "bandResistance",
    "muscleTags": [
      "肩后束",
      "上背"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "弹力带推肩",
    "category": "肩",
    "equipment": "弹力带",
    "loadType": "bandResistance",
    "muscleTags": [
      "肩前束",
      "肩中束"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "交替弹力带弯举",
    "category": "肱二头",
    "equipment": "弹力带",
    "loadType": "bandResistance",
    "muscleTags": [
      "肱二头肌"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "弹力带侧向臂屈伸",
    "category": "肱三头",
    "equipment": "弹力带",
    "loadType": "bandResistance",
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "弹力带深蹲",
    "category": "腿",
    "equipment": "弹力带",
    "loadType": "bandResistance",
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "弹力带直腿硬拉",
    "category": "腿",
    "equipment": "弹力带",
    "loadType": "bandResistance",
    "muscleTags": [
      "臀部",
      "腘绳肌",
      "下背"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "弹力带抗旋转推举",
    "category": "核心",
    "equipment": "弹力带",
    "loadType": "bandResistance",
    "muscleTags": [
      "核心稳定",
      "腹肌"
    ],
    "aliases": [
      "弹力带Pallof推举",
      "弹力带帕洛夫推举"
    ],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "弹力带辅助引体向上",
    "category": "背",
    "equipment": "弹力带",
    "loadType": "bandAssistance",
    "muscleTags": [
      "背阔肌"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "坐姿弹力带髋外展",
    "category": "腿",
    "equipment": "弹力带",
    "loadType": "bandResistance",
    "muscleTags": [
      "臀部",
      "髋外展肌"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "单臂壶铃地板卧推",
    "category": "胸",
    "equipment": "壶铃",
    "loadType": "external",
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "total"
  },
  {
    "name": "单臂壶铃划船",
    "category": "背",
    "equipment": "壶铃",
    "loadType": "external",
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "total"
  },
  {
    "name": "单臂壶铃侧向推举",
    "category": "肩",
    "equipment": "壶铃",
    "loadType": "external",
    "muscleTags": [
      "肩前束",
      "肩中束"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "total"
  },
  {
    "name": "壶铃前蹲",
    "category": "腿",
    "equipment": "壶铃",
    "loadType": "external",
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "total"
  },
  {
    "name": "壶铃悬垂翻举",
    "category": "腿",
    "equipment": "壶铃",
    "loadType": "external",
    "muscleTags": [
      "臀部",
      "腘绳肌"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "total"
  },
  {
    "name": "单臂壶铃抓举",
    "category": "肩",
    "equipment": "壶铃",
    "loadType": "external",
    "muscleTags": [
      "肩中束",
      "斜方肌"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "total"
  },
  {
    "name": "壶铃风车",
    "category": "核心",
    "equipment": "壶铃",
    "loadType": "external",
    "muscleTags": [
      "腹斜肌",
      "核心稳定"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "total"
  },
  {
    "name": "壶铃土耳其起立（深蹲式）",
    "category": "腿",
    "equipment": "壶铃",
    "loadType": "external",
    "muscleTags": [
      "臀部",
      "股四头肌",
      "核心稳定"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "total"
  },
  {
    "name": "健身球卷腹",
    "category": "核心",
    "equipment": "健身球",
    "loadType": "bodyweight",
    "muscleTags": [
      "腹肌"
    ],
    "aliases": [
      "瑞士球卷腹"
    ],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "健身球收膝",
    "category": "核心",
    "equipment": "健身球",
    "loadType": "bodyweight",
    "muscleTags": [
      "腹肌",
      "核心稳定"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "健身球反向挺身",
    "category": "腿",
    "equipment": "健身球",
    "loadType": "bodyweight",
    "muscleTags": [
      "臀部",
      "腘绳肌"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "健身球俯卧撑",
    "category": "胸",
    "equipment": "健身球",
    "loadType": "bodyweight",
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "药球过顶砸地",
    "category": "背",
    "equipment": "药球",
    "loadType": "external",
    "muscleTags": [
      "上背",
      "核心稳定"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "total"
  },
  {
    "name": "药球胸前传球",
    "category": "胸",
    "equipment": "药球",
    "loadType": "external",
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "total"
  },
  {
    "name": "药球窄距俯卧撑",
    "category": "肱三头",
    "equipment": "药球",
    "loadType": "bodyweight",
    "muscleTags": [
      "肱三头肌",
      "胸肌"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "半球平衡球俯卧撑",
    "category": "胸",
    "equipment": "半球平衡球",
    "loadType": "bodyweight",
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [
      "BOSU俯卧撑"
    ],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "半球平衡球深蹲",
    "category": "腿",
    "equipment": "半球平衡球",
    "loadType": "bodyweight",
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [
      "BOSU深蹲"
    ],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "六角杠硬拉",
    "category": "腿",
    "equipment": "六角杠",
    "loadType": "external",
    "muscleTags": [
      "臀部",
      "腘绳肌",
      "股四头肌"
    ],
    "aliases": [
      "陷阱杠硬拉",
      "Trap bar deadlift"
    ],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "total"
  },
  {
    "name": "侧卧髋外展",
    "category": "腿",
    "equipment": "自重",
    "loadType": "bodyweight",
    "muscleTags": [
      "髋外展肌",
      "臀部"
    ],
    "aliases": [],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  },
  {
    "name": "罗马椅背伸",
    "category": "背",
    "equipment": "自重",
    "loadType": "bodyweight",
    "muscleTags": [
      "下背",
      "臀部",
      "腘绳肌"
    ],
    "aliases": [
      "山羊挺身",
      "罗马椅挺身"
    ],
    "recordMode": "reps",
    "cardioType": null,
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified"
  }
]'::jsonb)
 AS c(name text,category text,equipment text,"recordMode" text,"cardioType" text,"muscleTags" text[],aliases text[],"loadType" text,"trainingPurpose" text,"weightConvention" text)
 WHERE NOT EXISTS (SELECT 1 FROM "Exercise" e WHERE e."isSystem" AND e.name=c.name);
COMMIT;
