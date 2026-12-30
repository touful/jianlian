-- 增量扩展：保留原ID、原组值、时间、关联、回执。不得修改旧迁移。
ALTER TABLE "Exercise" ADD COLUMN "legacyRecordProfile" JSONB, ADD COLUMN "muscleTags" TEXT[] NOT NULL DEFAULT '{}', ADD COLUMN aliases TEXT[] NOT NULL DEFAULT '{}',
 ADD COLUMN "loadType" VARCHAR(20) NOT NULL DEFAULT 'unknown', ADD COLUMN "trainingPurpose" VARCHAR(16) NOT NULL DEFAULT 'unknown', ADD COLUMN "weightConvention" VARCHAR(16) NOT NULL DEFAULT 'unspecified';
ALTER TABLE "WorkoutSet" ADD COLUMN "loadType" VARCHAR(20), ADD COLUMN "trainingPurpose" VARCHAR(16), ADD COLUMN "weightConvention" VARCHAR(16), ADD COLUMN "resistanceNote" VARCHAR(100);
CREATE TEMP TABLE action_catalog ON COMMIT DROP AS SELECT * FROM jsonb_to_recordset('[
  {
    "name": "卧推",
    "category": "胸",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [
      "平板卧推"
    ],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "上斜卧推",
    "category": "胸",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "哑铃卧推",
    "category": "胸",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "哑铃飞鸟",
    "category": "胸",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索夹胸",
    "category": "胸",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "引体向上",
    "category": "背",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "高位下拉",
    "category": "背",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "背阔肌"
    ],
    "aliases": [
      "下拉"
    ],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "杠铃划船",
    "category": "背",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "坐姿划船",
    "category": "背",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "单臂哑铃划船",
    "category": "背",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "杠铃推举",
    "category": "肩",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩前束",
      "肩中束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "哑铃推举",
    "category": "肩",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩前束",
      "肩中束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "侧平举",
    "category": "肩",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩中束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "俯身飞鸟",
    "category": "肩",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩后束",
      "上背"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "深蹲",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "腿举",
    "category": "腿",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "腿屈伸",
    "category": "腿",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "腿弯举",
    "category": "腿",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腘绳肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "罗马尼亚硬拉",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "臀部",
      "腘绳肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "硬拉",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "臀部",
      "腘绳肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "杠铃弯举",
    "category": "肱二头",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "哑铃弯举",
    "category": "肱二头",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "锤式弯举",
    "category": "肱二头",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌",
      "前臂"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索下压",
    "category": "肱三头",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "窄距卧推",
    "category": "肱三头",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "臂屈伸",
    "category": "肱三头",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "卷腹",
    "category": "核心",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腹肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "悬垂举腿",
    "category": "核心",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腹肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "平板支撑",
    "category": "核心",
    "equipment": "自重",
    "recordMode": "timed",
    "cardioType": null,
    "muscleTags": [
      "核心稳定",
      "腹肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "上斜哑铃卧推",
    "category": "胸",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "下斜哑铃卧推",
    "category": "胸",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "史密斯卧推",
    "category": "胸",
    "equipment": "史密斯",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "史密斯上斜卧推",
    "category": "胸",
    "equipment": "史密斯",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "器械推胸",
    "category": "胸",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "蝴蝶机夹胸",
    "category": "胸",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [
      "器械飞鸟",
      "夹胸机"
    ],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "俯卧撑",
    "category": "胸",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "上斜哑铃飞鸟",
    "category": "胸",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "窄握高位下拉",
    "category": "背",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "反握高位下拉",
    "category": "背",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "胸托划船",
    "category": "背",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "T杠划船",
    "category": "背",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [
      "T杆划船",
      "地雷管划船"
    ],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "器械划船",
    "category": "背",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "直臂下压",
    "category": "背",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "反手引体向上",
    "category": "背",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "单臂绳索划船",
    "category": "背",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "宽握坐姿划船",
    "category": "背",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "器械推肩",
    "category": "肩",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩前束",
      "肩中束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索侧平举",
    "category": "肩",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩中束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "器械侧平举",
    "category": "肩",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩中束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "反向蝴蝶机",
    "category": "肩",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩后束",
      "上背"
    ],
    "aliases": [
      "反向飞鸟",
      "器械后束飞鸟"
    ],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "面拉",
    "category": "肩",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩后束",
      "上背"
    ],
    "aliases": [
      "绳索面拉"
    ],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "阿诺德推举",
    "category": "肩",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩前束",
      "肩中束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "哑铃前平举",
    "category": "肩",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩前束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "哑铃耸肩",
    "category": "肩",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "斜方肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "前蹲",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "哈克深蹲",
    "category": "腿",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "史密斯深蹲",
    "category": "腿",
    "equipment": "史密斯",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "保加利亚分腿蹲",
    "category": "腿",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "哑铃箭步蹲",
    "category": "腿",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "杠铃臀推",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "臀部"
    ],
    "aliases": [
      "臀推"
    ],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "臀桥",
    "category": "腿",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "臀部"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "器械髋外展",
    "category": "腿",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "臀部",
      "髋外展肌"
    ],
    "aliases": [
      "腿外展",
      "开腿"
    ],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "器械髋内收",
    "category": "腿",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "大腿内侧"
    ],
    "aliases": [
      "腿内收",
      "夹腿"
    ],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "站姿提踵",
    "category": "腿",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "小腿"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "坐姿提踵",
    "category": "腿",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "小腿"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "高脚杯深蹲",
    "category": "腿",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "哑铃罗马尼亚硬拉",
    "category": "腿",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "臀部",
      "腘绳肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "相扑硬拉",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "臀部",
      "腘绳肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "坐姿腿弯举",
    "category": "腿",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腘绳肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "单腿腿举",
    "category": "腿",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "上斜哑铃弯举",
    "category": "肱二头",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "牧师凳弯举",
    "category": "肱二头",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索弯举",
    "category": "肱二头",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "集中弯举",
    "category": "肱二头",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "反握杠铃弯举",
    "category": "肱二头",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌",
      "前臂"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "器械弯举",
    "category": "肱二头",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "直杆下压",
    "category": "肱三头",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "过顶绳索臂屈伸",
    "category": "肱三头",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "仰卧杠铃臂屈伸",
    "category": "肱三头",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "单臂绳索下压",
    "category": "肱三头",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "哑铃颈后臂屈伸",
    "category": "肱三头",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "哑铃俯身臂屈伸",
    "category": "肱三头",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索卷腹",
    "category": "核心",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腹肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "反向卷腹",
    "category": "核心",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腹肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "健腹轮",
    "category": "核心",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "核心稳定",
      "腹肌"
    ],
    "aliases": [
      "腹肌轮"
    ],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "仰卧举腿",
    "category": "核心",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腹肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "器械卷腹",
    "category": "核心",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腹肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "倒蹬腿举",
    "category": "腿",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "上斜器械推胸",
    "category": "胸",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "上斜器械推肩",
    "category": "肩",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩前束",
      "肩中束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "辅助引体向上",
    "category": "背",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "assistance",
    "trainingPurpose": "resistance",
    "weightConvention": "stack",
    "legacyLoadType": "assistance",
    "legacy": true
  },
  {
    "name": "下斜杠铃卧推",
    "category": "胸",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "宽握杠铃卧推",
    "category": "胸",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "史密斯下斜卧推",
    "category": "胸",
    "equipment": "史密斯",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索卧推",
    "category": "胸",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "上斜绳索卧推",
    "category": "胸",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "下斜绳索卧推",
    "category": "胸",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "低位绳索夹胸",
    "category": "胸",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "高位绳索夹胸",
    "category": "胸",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "仰卧绳索飞鸟",
    "category": "胸",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "下斜哑铃飞鸟",
    "category": "胸",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "对握哑铃卧推",
    "category": "胸",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "单臂哑铃卧推",
    "category": "胸",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "上斜单臂哑铃卧推",
    "category": "胸",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "下斜器械推胸",
    "category": "胸",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "辅助双杠臂屈伸",
    "category": "胸",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "assistance",
    "trainingPurpose": "resistance",
    "weightConvention": "stack",
    "legacyLoadType": "assistance",
    "legacy": true
  },
  {
    "name": "双杠臂屈伸（胸）",
    "category": "胸",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "宽距俯卧撑",
    "category": "胸",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "弓箭俯卧撑",
    "category": "胸",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "墙壁俯卧撑",
    "category": "胸",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "悬吊俯卧撑",
    "category": "胸",
    "equipment": "悬吊",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "对握引体向上",
    "category": "背",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "宽握引体向上",
    "category": "背",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "肩胛引体向上",
    "category": "背",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "斜方肌",
      "上背"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "弓箭引体向上",
    "category": "背",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "悬吊划船",
    "category": "背",
    "equipment": "悬吊",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "反握杠铃划船",
    "category": "背",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "潘德雷划船",
    "category": "背",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "史密斯划船",
    "category": "背",
    "equipment": "史密斯",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "单臂杠铃划船",
    "category": "背",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "双臂哑铃划船",
    "category": "背",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "单臂绳索下拉",
    "category": "背",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "对握高位下拉",
    "category": "背",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索对握划船",
    "category": "背",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "高位绳索划船",
    "category": "背",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "高位器械划船",
    "category": "背",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "单臂器械划船",
    "category": "背",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "器械高位下拉",
    "category": "背",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "器械上拉",
    "category": "背",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "哑铃上拉",
    "category": "背",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "背阔肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "器械背伸",
    "category": "背",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "下背"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "杠铃前平举",
    "category": "肩",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩前束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索前平举",
    "category": "肩",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩前束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索反向飞鸟",
    "category": "肩",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩后束",
      "上背"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "上斜俯卧哑铃飞鸟",
    "category": "肩",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩后束",
      "上背"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "上斜俯卧哑铃Y举",
    "category": "肩",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "斜方肌",
      "上背"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "上斜俯卧哑铃T举",
    "category": "肩",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "斜方肌",
      "上背"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "坐姿哑铃侧平举",
    "category": "肩",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩中束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "支撑单臂哑铃侧平举",
    "category": "肩",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩中束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "单臂哑铃推举",
    "category": "肩",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩前束",
      "肩中束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "站姿哑铃推举",
    "category": "肩",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩前束",
      "肩中束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索推肩",
    "category": "肩",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩前束",
      "肩中束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "史密斯推肩",
    "category": "肩",
    "equipment": "史密斯",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩前束",
      "肩中束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "单臂器械推肩",
    "category": "肩",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩前束",
      "肩中束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "杠铃直立划船",
    "category": "肩",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩中束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "哑铃直立划船",
    "category": "肩",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩中束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索直立划船",
    "category": "肩",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肩中束"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "杠铃耸肩",
    "category": "肩",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "斜方肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "史密斯耸肩",
    "category": "肩",
    "equipment": "史密斯",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "斜方肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索耸肩",
    "category": "肩",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "斜方肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "器械耸肩",
    "category": "肩",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "斜方肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "杠铃箱式深蹲",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "高杠深蹲",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "低杠深蹲",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "泽奇深蹲",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "杠铃过顶深蹲",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "史密斯相扑深蹲",
    "category": "腿",
    "equipment": "史密斯",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "史密斯哈克深蹲",
    "category": "腿",
    "equipment": "史密斯",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "史密斯前蹲",
    "category": "腿",
    "equipment": "史密斯",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "杠铃箭步蹲",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "杠铃后撤箭步蹲",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "杠铃侧弓步",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "哑铃登阶",
    "category": "腿",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "杠铃登阶",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "悬吊分腿蹲",
    "category": "腿",
    "equipment": "悬吊",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "手枪深蹲",
    "category": "腿",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "杠铃早安式",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "臀部",
      "腘绳肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "架上硬拉",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "臀部",
      "腘绳肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "杠铃直腿硬拉",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "臀部",
      "腘绳肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "哑铃硬拉",
    "category": "腿",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "臀部",
      "腘绳肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "单腿哑铃硬拉",
    "category": "腿",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "臀部",
      "腘绳肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "史密斯硬拉",
    "category": "腿",
    "equipment": "史密斯",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "臀部",
      "腘绳肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索拉臀",
    "category": "腿",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "臀部",
      "腘绳肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索后踢腿",
    "category": "腿",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "臀部"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索髋内收",
    "category": "腿",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "大腿内侧"
    ],
    "aliases": [
      "绳索夹腿"
    ],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "跪姿器械腿弯举",
    "category": "腿",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腘绳肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "北欧腿弯举",
    "category": "腿",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腘绳肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "器械反向挺身",
    "category": "腿",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "臀部",
      "腘绳肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "杠铃站姿提踵",
    "category": "腿",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "小腿"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "哑铃站姿提踵",
    "category": "腿",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "小腿"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "史密斯站姿提踵",
    "category": "腿",
    "equipment": "史密斯",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "小腿"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "腿举机提踵",
    "category": "腿",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "小腿"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "单腿哑铃提踵",
    "category": "腿",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "小腿"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "曲杆弯举",
    "category": "肱二头",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "窄握曲杆弯举",
    "category": "肱二头",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "反握曲杆弯举",
    "category": "肱二头",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌",
      "前臂"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "曲杆蜘蛛弯举",
    "category": "肱二头",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "哑铃牧师凳弯举",
    "category": "肱二头",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索牧师凳弯举",
    "category": "肱二头",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "单臂绳索弯举",
    "category": "肱二头",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索锤式弯举",
    "category": "肱二头",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌",
      "前臂"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "反握绳索弯举",
    "category": "肱二头",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌",
      "前臂"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "高位绳索弯举",
    "category": "肱二头",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "上斜哑铃锤式弯举",
    "category": "肱二头",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌",
      "前臂"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "交叉哑铃锤式弯举",
    "category": "肱二头",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌",
      "前臂"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "佐特曼弯举",
    "category": "肱二头",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌",
      "前臂"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "交替哑铃弯举",
    "category": "肱二头",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "坐姿哑铃弯举",
    "category": "肱二头",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "杠铃拖曳弯举",
    "category": "肱二头",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱二头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "V杆下压",
    "category": "肱三头",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "反握绳索下压",
    "category": "肱三头",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "仰卧绳索臂屈伸",
    "category": "肱三头",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "上斜绳索臂屈伸",
    "category": "肱三头",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "单臂过顶绳索臂屈伸",
    "category": "肱三头",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "仰卧哑铃臂屈伸",
    "category": "肱三头",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "站姿哑铃臂屈伸",
    "category": "肱三头",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "上斜曲杆臂屈伸",
    "category": "肱三头",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "坐姿曲杆臂屈伸",
    "category": "肱三头",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "史密斯窄距卧推",
    "category": "肱三头",
    "equipment": "史密斯",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "器械臂屈伸",
    "category": "肱三头",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "器械下压臂屈伸",
    "category": "肱三头",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "凳上臂屈伸",
    "category": "肱三头",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "吊环臂屈伸",
    "category": "肱三头",
    "equipment": "悬吊",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "肱三头肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "自行车卷腹",
    "category": "核心",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腹斜肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "交替触踝卷腹",
    "category": "核心",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腹斜肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "侧卷腹",
    "category": "核心",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腹斜肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "俄罗斯转体",
    "category": "核心",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腹斜肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "绳索伐木",
    "category": "核心",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腹斜肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索侧屈",
    "category": "核心",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腹斜肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "哑铃侧屈",
    "category": "核心",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腹斜肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索反向卷腹",
    "category": "核心",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腹肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "坐姿绳索卷腹",
    "category": "核心",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腹肌"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "悬垂提膝",
    "category": "核心",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腹肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "双杠举腿",
    "category": "核心",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腹肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "杠铃滚腹",
    "category": "核心",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "核心稳定",
      "腹肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "unknown",
    "legacy": true
  },
  {
    "name": "屈膝卷腹",
    "category": "核心",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "腹肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "平板支撑交替拍肩",
    "category": "核心",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "核心稳定",
      "腹肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "杠铃腕弯举",
    "category": "其他",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "前臂"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "反握杠铃腕弯举",
    "category": "其他",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "前臂"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "绳索腕弯举",
    "category": "其他",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "前臂"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "反握绳索腕弯举",
    "category": "其他",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "前臂"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "史密斯腕弯举",
    "category": "其他",
    "equipment": "史密斯",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "前臂"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "器械握力训练",
    "category": "其他",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "muscleTags": [
      "前臂"
    ],
    "aliases": [],
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "external",
    "legacy": true
  },
  {
    "name": "侧桥",
    "category": "核心",
    "equipment": "自重",
    "recordMode": "timed",
    "cardioType": null,
    "muscleTags": [
      "腹斜肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "靠墙静蹲",
    "category": "腿",
    "equipment": "自重",
    "recordMode": "timed",
    "cardioType": null,
    "muscleTags": [
      "股四头肌"
    ],
    "aliases": [],
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "legacyLoadType": "bodyweight",
    "legacy": true
  },
  {
    "name": "跑步",
    "category": "其他",
    "equipment": "其他",
    "recordMode": "cardio",
    "cardioType": "running",
    "muscleTags": [],
    "aliases": [],
    "loadType": "none",
    "trainingPurpose": "cardio",
    "weightConvention": "unspecified",
    "legacyLoadType": "none",
    "legacy": true
  },
  {
    "name": "步行",
    "category": "其他",
    "equipment": "其他",
    "recordMode": "cardio",
    "cardioType": "walking",
    "muscleTags": [],
    "aliases": [],
    "loadType": "none",
    "trainingPurpose": "cardio",
    "weightConvention": "unspecified",
    "legacyLoadType": "none",
    "legacy": true
  },
  {
    "name": "骑行",
    "category": "其他",
    "equipment": "其他",
    "recordMode": "cardio",
    "cardioType": "cycling",
    "muscleTags": [],
    "aliases": [],
    "loadType": "none",
    "trainingPurpose": "cardio",
    "weightConvention": "unspecified",
    "legacyLoadType": "none",
    "legacy": true
  },
  {
    "name": "游泳",
    "category": "其他",
    "equipment": "其他",
    "recordMode": "cardio",
    "cardioType": "swimming",
    "muscleTags": [],
    "aliases": [],
    "loadType": "none",
    "trainingPurpose": "cardio",
    "weightConvention": "unspecified",
    "legacyLoadType": "none",
    "legacy": true
  },
  {
    "name": "划船机",
    "category": "其他",
    "equipment": "固定器械",
    "recordMode": "cardio",
    "cardioType": "rowing",
    "muscleTags": [],
    "aliases": [],
    "loadType": "none",
    "trainingPurpose": "cardio",
    "weightConvention": "unspecified",
    "legacyLoadType": "none",
    "legacy": true
  },
  {
    "name": "椭圆机",
    "category": "其他",
    "equipment": "固定器械",
    "recordMode": "cardio",
    "cardioType": "elliptical",
    "muscleTags": [],
    "aliases": [],
    "loadType": "none",
    "trainingPurpose": "cardio",
    "weightConvention": "unspecified",
    "legacyLoadType": "none",
    "legacy": true
  },
  {
    "name": "登阶/爬楼",
    "category": "其他",
    "equipment": "其他",
    "recordMode": "cardio",
    "cardioType": "stairs",
    "muscleTags": [],
    "aliases": [],
    "loadType": "none",
    "trainingPurpose": "cardio",
    "weightConvention": "unspecified",
    "legacyLoadType": "none",
    "legacy": true
  },
  {
    "name": "跳绳",
    "category": "其他",
    "equipment": "其他",
    "recordMode": "cardio",
    "cardioType": "rope",
    "muscleTags": [],
    "aliases": [],
    "loadType": "none",
    "trainingPurpose": "cardio",
    "weightConvention": "unspecified",
    "legacyLoadType": "none",
    "legacy": true
  },
  {
    "name": "绳索肩外旋",
    "category": "肩",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "muscleTags": [
      "肩袖"
    ],
    "aliases": [],
    "legacyLoadType": "external",
    "legacy": false
  },
  {
    "name": "弹力带肩外旋",
    "category": "肩",
    "equipment": "弹力带",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "bandResistance",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "muscleTags": [
      "肩袖"
    ],
    "aliases": [],
    "legacyLoadType": "bandResistance",
    "legacy": false
  },
  {
    "name": "肩胛俯卧撑",
    "category": "肩",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "muscleTags": [
      "前锯肌"
    ],
    "aliases": [],
    "legacyLoadType": "bodyweight",
    "legacy": false
  },
  {
    "name": "死虫式",
    "category": "核心",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "muscleTags": [
      "核心稳定",
      "腹肌"
    ],
    "aliases": [],
    "legacyLoadType": "bodyweight",
    "legacy": false
  },
  {
    "name": "鸟狗式",
    "category": "核心",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "muscleTags": [
      "核心稳定",
      "下背",
      "臀部"
    ],
    "aliases": [],
    "legacyLoadType": "bodyweight",
    "legacy": false
  },
  {
    "name": "绳索抗旋转推举（Pallof推举）",
    "category": "核心",
    "equipment": "绳索",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "muscleTags": [
      "核心稳定",
      "腹肌"
    ],
    "aliases": [
      "Pallof press",
      "帕洛夫推举",
      "抗旋转推举"
    ],
    "legacyLoadType": "external",
    "legacy": false
  },
  {
    "name": "靠墙胫骨前肌抬脚尖",
    "category": "腿",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "muscleTags": [
      "胫骨前肌"
    ],
    "aliases": [
      "胫骨前肌提踵",
      "抬脚尖"
    ],
    "legacyLoadType": "bodyweight",
    "legacy": false
  },
  {
    "name": "自重悬垂",
    "category": "其他",
    "equipment": "自重",
    "recordMode": "timed",
    "cardioType": null,
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "muscleTags": [
      "前臂"
    ],
    "aliases": [],
    "legacyLoadType": "bodyweight",
    "legacy": false
  },
  {
    "name": "农夫静态持握（哑铃）",
    "category": "其他",
    "equipment": "哑铃",
    "recordMode": "timed",
    "cardioType": null,
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "perHand",
    "muscleTags": [
      "前臂"
    ],
    "aliases": [],
    "legacyLoadType": "external",
    "legacy": false
  },
  {
    "name": "徒手深蹲",
    "category": "腿",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "legacyLoadType": "bodyweight",
    "legacy": false
  },
  {
    "name": "跪姿俯卧撑",
    "category": "胸",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "muscleTags": [
      "胸肌"
    ],
    "aliases": [],
    "legacyLoadType": "bodyweight",
    "legacy": false
  },
  {
    "name": "自重站姿提踵",
    "category": "腿",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "muscleTags": [
      "小腿"
    ],
    "aliases": [],
    "legacyLoadType": "bodyweight",
    "legacy": false
  },
  {
    "name": "弹力带划船",
    "category": "背",
    "equipment": "弹力带",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "bandResistance",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [],
    "legacyLoadType": "bandResistance",
    "legacy": false
  },
  {
    "name": "弹力带侧向走",
    "category": "腿",
    "equipment": "弹力带",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "bandResistance",
    "trainingPurpose": "resistance",
    "weightConvention": "unspecified",
    "muscleTags": [
      "臀部",
      "髋外展肌"
    ],
    "aliases": [],
    "legacyLoadType": "bandResistance",
    "legacy": false
  },
  {
    "name": "壶铃高脚杯深蹲",
    "category": "腿",
    "equipment": "壶铃",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "total",
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [],
    "legacyLoadType": "external",
    "legacy": false
  },
  {
    "name": "壶铃硬拉",
    "category": "腿",
    "equipment": "壶铃",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "total",
    "muscleTags": [
      "臀部",
      "腘绳肌"
    ],
    "aliases": [],
    "legacyLoadType": "external",
    "legacy": false
  },
  {
    "name": "壶铃摆荡",
    "category": "腿",
    "equipment": "壶铃",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "external",
    "trainingPurpose": "resistance",
    "weightConvention": "total",
    "muscleTags": [
      "臀部",
      "腘绳肌"
    ],
    "aliases": [],
    "legacyLoadType": "external",
    "legacy": false
  },
  {
    "name": "单腿站立",
    "category": "腿",
    "equipment": "自重",
    "recordMode": "timed",
    "cardioType": null,
    "loadType": "none",
    "trainingPurpose": "balance",
    "weightConvention": "unspecified",
    "muscleTags": [
      "核心稳定",
      "髋外展肌"
    ],
    "aliases": [],
    "legacyLoadType": "none",
    "legacy": false
  },
  {
    "name": "站姿小腿拉伸",
    "category": "腿",
    "equipment": "自重",
    "recordMode": "timed",
    "cardioType": null,
    "loadType": "none",
    "trainingPurpose": "mobility",
    "weightConvention": "unspecified",
    "muscleTags": [
      "小腿"
    ],
    "aliases": [],
    "legacyLoadType": "none",
    "legacy": false
  }
]'::jsonb) AS x(legacy boolean,"legacyLoadType" text,name text,category text,equipment text,"recordMode" text,"cardioType" text,"muscleTags" text[],aliases text[],"loadType" text,"trainingPurpose" text,"weightConvention" text);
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
