-- 自托管目录：仅插入缺失的系统动作，保留所有私人动作。
BEGIN;
SELECT pg_advisory_xact_lock(20261008, 1);
INSERT INTO "Exercise" (name,category,equipment,"recordMode","cardioType","muscleTags",aliases,"loadType","trainingPurpose","weightConvention","isSystem","createdAt","updatedAt")
 SELECT c.name,c.category,c.equipment,c."recordMode",c."cardioType",c."muscleTags",c.aliases,c."loadType",c."trainingPurpose",c."weightConvention",true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
 FROM jsonb_to_recordset('[
  {
    "name": "大腿单腿蹬伸训练器",
    "category": "腿",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "external",
    "trainingPurpose": "resistance",
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [
      "单腿蹬伸训练器"
    ],
    "weightConvention": "unspecified"
  },
  {
    "name": "哈克提踵",
    "category": "腿",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "external",
    "trainingPurpose": "resistance",
    "muscleTags": [
      "小腿"
    ],
    "aliases": [
      "哈克机提踵"
    ],
    "weightConvention": "unspecified"
  },
  {
    "name": "面墙前臂滑墙",
    "category": "肩",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "none",
    "trainingPurpose": "mobility",
    "muscleTags": [
      "前锯肌",
      "肩袖"
    ],
    "aliases": [
      "前臂滑墙",
      "面墙滑臂"
    ],
    "weightConvention": "unspecified"
  },
  {
    "name": "哑铃反向腕弯举",
    "category": "其他",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "external",
    "trainingPurpose": "resistance",
    "muscleTags": [
      "前臂"
    ],
    "aliases": [
      "哑铃伸腕"
    ],
    "weightConvention": "perHand"
  },
  {
    "name": "上斜凳胸托哑铃划船",
    "category": "背",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "external",
    "trainingPurpose": "resistance",
    "muscleTags": [
      "上背",
      "背阔肌"
    ],
    "aliases": [
      "哑铃胸托划船",
      "上斜哑铃划船"
    ],
    "weightConvention": "perHand"
  },
  {
    "name": "徒手前后跨步回位",
    "category": "腿",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "none",
    "trainingPurpose": "balance",
    "muscleTags": [
      "核心稳定",
      "臀部"
    ],
    "aliases": [
      "前后跨步回位"
    ],
    "weightConvention": "unspecified"
  },
  {
    "name": "徒手侧向跨步回位",
    "category": "腿",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "none",
    "trainingPurpose": "balance",
    "muscleTags": [
      "核心稳定",
      "髋外展肌"
    ],
    "aliases": [
      "侧向跨步回位"
    ],
    "weightConvention": "unspecified"
  },
  {
    "name": "半跪姿髋屈肌拉伸",
    "category": "腿",
    "equipment": "自重",
    "recordMode": "timed",
    "cardioType": null,
    "loadType": "none",
    "trainingPurpose": "mobility",
    "muscleTags": [
      "髋屈肌"
    ],
    "aliases": [
      "半跪姿髂腰肌拉伸"
    ],
    "weightConvention": "unspecified"
  },
  {
    "name": "站姿股四头肌拉伸",
    "category": "腿",
    "equipment": "自重",
    "recordMode": "timed",
    "cardioType": null,
    "loadType": "none",
    "trainingPurpose": "mobility",
    "muscleTags": [
      "股四头肌"
    ],
    "aliases": [],
    "weightConvention": "unspecified"
  },
  {
    "name": "仰卧腘绳肌拉伸",
    "category": "腿",
    "equipment": "自重",
    "recordMode": "timed",
    "cardioType": null,
    "loadType": "none",
    "trainingPurpose": "mobility",
    "muscleTags": [
      "腘绳肌"
    ],
    "aliases": [],
    "weightConvention": "unspecified"
  },
  {
    "name": "跪姿踝背屈前移",
    "category": "腿",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "none",
    "trainingPurpose": "mobility",
    "muscleTags": [
      "小腿"
    ],
    "aliases": [
      "膝触墙活动",
      "踝背屈活动"
    ],
    "weightConvention": "unspecified"
  },
  {
    "name": "90/90坐姿转髋",
    "category": "腿",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "none",
    "trainingPurpose": "mobility",
    "muscleTags": [
      "臀部",
      "髋外展肌",
      "大腿内侧"
    ],
    "aliases": [
      "90/90转髋",
      "坐姿转髋"
    ],
    "weightConvention": "unspecified"
  },
  {
    "name": "侧卧开书式",
    "category": "背",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "none",
    "trainingPurpose": "mobility",
    "muscleTags": [
      "上背",
      "胸肌"
    ],
    "aliases": [
      "开书式",
      "胸椎旋转"
    ],
    "weightConvention": "unspecified"
  },
  {
    "name": "双手农夫行走（哑铃）",
    "category": "其他",
    "equipment": "哑铃",
    "recordMode": "timed",
    "cardioType": null,
    "loadType": "external",
    "trainingPurpose": "resistance",
    "muscleTags": [
      "前臂",
      "核心稳定"
    ],
    "aliases": [
      "双手农夫行走",
      "农夫行走"
    ],
    "weightConvention": "perHand"
  },
  {
    "name": "单手农夫行走（哑铃）",
    "category": "核心",
    "equipment": "哑铃",
    "recordMode": "timed",
    "cardioType": null,
    "loadType": "external",
    "trainingPurpose": "resistance",
    "muscleTags": [
      "前臂",
      "核心稳定",
      "腹斜肌"
    ],
    "aliases": [
      "单手农夫行走",
      "行李箱行走"
    ],
    "weightConvention": "total"
  },
  {
    "name": "侧卧哑铃肩外旋",
    "category": "肩",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "external",
    "trainingPurpose": "resistance",
    "muscleTags": [
      "肩袖"
    ],
    "aliases": [
      "侧卧肩外旋"
    ],
    "weightConvention": "perHand"
  },
  {
    "name": "哑铃腕弯举",
    "category": "其他",
    "equipment": "哑铃",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "external",
    "trainingPurpose": "resistance",
    "muscleTags": [
      "前臂"
    ],
    "aliases": [
      "哑铃屈腕"
    ],
    "weightConvention": "perHand"
  },
  {
    "name": "哥本哈根支撑（屈膝）",
    "category": "核心",
    "equipment": "自重",
    "recordMode": "timed",
    "cardioType": null,
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "muscleTags": [
      "大腿内侧",
      "腹斜肌",
      "核心稳定"
    ],
    "aliases": [
      "屈膝哥本哈根支撑",
      "短杠杆哥本哈根支撑"
    ],
    "weightConvention": "unspecified"
  },
  {
    "name": "健身球腿弯举",
    "category": "腿",
    "equipment": "健身球",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "muscleTags": [
      "腘绳肌",
      "臀部"
    ],
    "aliases": [
      "瑞士球腿弯举"
    ],
    "weightConvention": "unspecified"
  },
  {
    "name": "反向北欧挺",
    "category": "腿",
    "equipment": "自重",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "bodyweight",
    "trainingPurpose": "resistance",
    "muscleTags": [
      "股四头肌"
    ],
    "aliases": [
      "反向北欧弯举"
    ],
    "weightConvention": "unspecified"
  },
  {
    "name": "半跪姿单臂地雷管推举",
    "category": "肩",
    "equipment": "杠铃",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "external",
    "trainingPurpose": "resistance",
    "muscleTags": [
      "肩前束",
      "前锯肌",
      "核心稳定"
    ],
    "aliases": [
      "半跪姿地雷管推举",
      "单臂地雷管推举"
    ],
    "weightConvention": "unspecified"
  },
  {
    "name": "腰带深蹲",
    "category": "腿",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "external",
    "trainingPurpose": "resistance",
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [
      "Belt squat"
    ],
    "weightConvention": "unspecified"
  },
  {
    "name": "钟摆深蹲",
    "category": "腿",
    "equipment": "固定器械",
    "recordMode": "reps",
    "cardioType": null,
    "loadType": "external",
    "trainingPurpose": "resistance",
    "muscleTags": [
      "股四头肌",
      "臀部"
    ],
    "aliases": [
      "钟摆深蹲机",
      "Pendulum squat"
    ],
    "weightConvention": "unspecified"
  }
]'::jsonb)
 AS c(name text,category text,equipment text,"recordMode" text,"cardioType" text,"muscleTags" text[],aliases text[],"loadType" text,"trainingPurpose" text,"weightConvention" text)
 WHERE NOT EXISTS(SELECT 1 FROM "Exercise" e WHERE e."isSystem" AND e.name=c.name);
COMMIT;
