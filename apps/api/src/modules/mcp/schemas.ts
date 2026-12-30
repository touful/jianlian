import * as z from 'zod/v4';
import { EXERCISE_CATEGORIES, RECORD_TYPES, CARDIO_TYPES, LOAD_TYPES, TRAINING_PURPOSES, WEIGHT_CONVENTIONS, MUSCLE_TAGS, VOLUME_DEFINITION } from '@jiansheng/shared';
import { isIanaTimeZone } from '../calendar-time';
import { DATABASE_ID_MAX } from '../../schemas/id';

export const id = z.number().int().positive().max(DATABASE_ID_MAX);
export const limit = z.number().int().min(1).max(50).default(20).describe('每页 1–50 项，默认 20');
export const page = { afterId: id.optional(), limit };
export const category = z.enum(EXERCISE_CATEGORIES);
export const zone = z.string().min(1).max(80).refine(isIanaTimeZone,
  '请提供有效 IANA 时区，例如 Asia/Shanghai').describe('IANA 时区，例如 Asia/Shanghai');
export const dateFields = {
  fromDate: z.iso.date().describe('包含的本地开始日，YYYY-MM-DD'),
  toDate: z.iso.date().describe('不包含的本地结束日，YYYY-MM-DD'), timeZone: zone,
};
export const finishedOnly = z.boolean().default(false).describe('true 仅明确结束；false 包含有记录的未结束训练');
export const includeSetMetadata = z.boolean().default(false).describe('true额外返回entryId、组ID和完成时间；实际类型、秒数/有氧度量、组标记与RIR始终返回');
const timestamp = z.iso.datetime({ offset: true });
export const workoutCursor = z.object({ startedAt: timestamp, id }).strict();
const number = z.number().nonnegative();
const count = number.int();
const profile = { equipment: z.string(), muscleTags: z.array(z.enum(MUSCLE_TAGS)), aliases: z.array(z.string()), loadType: z.enum(LOAD_TYPES), trainingPurpose: z.enum(TRAINING_PURPOSES), weightConvention: z.enum(WEIGHT_CONVENTIONS) };
const exercise = z.object({ id, name: z.string(), category: z.string(), recordMode: z.enum(RECORD_TYPES).optional(), cardioType: z.enum(CARDIO_TYPES).nullable().optional() });
const recordMeaning = { loadType: z.enum(LOAD_TYPES).nullable(), trainingPurpose: z.enum(TRAINING_PURPOSES).nullable(), weightConvention: z.enum(WEIGHT_CONVENTIONS).nullable(), resistanceNote: z.string().nullable() };
export const trainingMeta = {
  source: 'syncedCloud' as const, dateBasis: 'workoutStartedAt' as const, weightUnit: 'kg' as const,
  volumeDefinition: VOLUME_DEFINITION,
};
const meta = {
  source: z.literal(trainingMeta.source), dateBasis: z.literal(trainingMeta.dateBasis), weightUnit: z.literal(trainingMeta.weightUnit),
  volumeDefinition: z.literal(trainingMeta.volumeDefinition),
};
const range = { ...dateFields };
const dayKind = z.enum(['training', 'rest']);
const scheduledFields = { status: z.literal('scheduled'), dayTypeId: id.nullable(), name: z.string(), kind: dayKind };
const daySchedule = z.discriminatedUnion('status', [z.object({ status: z.literal('unassigned') }),
  z.object({ ...scheduledFields, plan: z.string().optional(), notes: z.string().optional() })]);
const briefDaySchedule = z.discriminatedUnion('status', [z.object({ date: z.iso.date(), status: z.literal('unassigned') }),
  z.object({ date: z.iso.date(), ...scheduledFields })]);
export const scheduleSemantics = 'currentSavedSnapshot' as const;
const workoutSet = z.object({ ...recordMeaning, setNumber: count.positive(), weight: number.nullable(), reps: count.positive().nullable(),
  recordType: z.enum(RECORD_TYPES), durationSeconds: count.nullable(), setRole: z.enum(['warmup','work']).nullable(), rir: count.nullable(),
  cardioType: z.enum(CARDIO_TYPES).nullable(), distanceMeters: number.nullable(), rpe: number.nullable(), averageHeartRate: count.nullable(),
  notes: z.string().nullable(), rounds: count.nullable(), workSeconds: count.nullable(), recoverySeconds: count.nullable(), count: count.nullable(), floors: count.nullable(),
  id: id.optional(), completedAt: timestamp.optional() });
const workout = z.object({ id, startedAt: timestamp, finishedAt: timestamp.nullable(), exercises: z.array(z.object({
  exerciseId: id, name: z.string(), category: z.string(), entryId: id.optional(), sets: z.array(workoutSet),
})) });
export const workoutOutput = z.object({ workout, ...meta });
export const dayOutput = z.object({ date: z.iso.date(), timeZone: zone, workouts: z.array(workout), nextCursor: id.nullable(),
  daySchedule, scheduleSemantics: z.literal(scheduleSemantics), ...meta });
export const listOutput = z.object({ ...range, workouts: z.array(z.object({
  id, startedAt: timestamp, finishedAt: timestamp.nullable(), setCount: count, volume: number, durationSeconds: count, cardioCount: count, workSets: count, date: z.iso.date().optional(),
  exercises: z.array(z.object({ exerciseId: id, name: z.string(), category: z.string(), setCount: count, volume: number, durationSeconds: count, cardioCount: count, workSets: count })),
})), nextCursor: workoutCursor.nullable(), daySchedules: z.array(briefDaySchedule).optional(),
  scheduleSemantics: z.literal(scheduleSemantics).optional(), ...meta });
export const exercisesOutput = z.object({ exercises: z.array(exercise.extend({ ...profile,
  restSeconds: count.nullable().describe('本人动作休息覆盖；null 跟随 defaultRestSeconds'),
})), defaultRestSeconds: count, nextCursor: id.nullable(),
  missingIds: z.array(id).optional().describe('仅传ids时返回：不存在、已删除或非本人可见的动作ID') });
export const historyOutput = z.object({ exercise: exercise.extend(profile), timeZone: zone, sessions: z.array(z.object({
  workoutId: id, date: z.iso.date().describe('按请求时区的训练开始日'), startedAt: timestamp, finishedAt: timestamp.nullable(),
  sets: z.array(workoutSet.extend({ entryId: id.optional() })).describe('该动作在本次训练的全部实际记录；同一训练多次添加时按条目顺序列出，setNumber保留各条目原值'),
})), nextCursor: workoutCursor.nullable(), ...meta });
export const progressOutput = z.object({ ...range, exercise: exercise.extend(profile), cardioDistances: z.array(z.object({ date: z.iso.date(), cardioType: z.enum(CARDIO_TYPES), value: number, workoutIds: z.array(id) })), days: z.array(z.object({
  date: z.iso.date(), maxWeight: number.nullable().describe('当天独立最高重量；不可与 maxReps 拼接成一组'),
  maxReps: count.nullable().describe('当天独立最大次数；不保证来自最高重量组'),
  volume: number, setCount: count, durationSeconds: count.nullable(), distanceMeters: number.nullable(), workSets: count, workoutIds: z.array(id),
})), ...meta });
const activity = z.object({ mobilitySeconds: count, balanceSeconds: count, unknownPurposeCount: count, repsSets: count, timedSets: count, workSets: count, warmupSets: count, unmarkedSets: count,
  staticSeconds: count, cardioCount: count, cardioSeconds: count, cardio: z.array(z.object({ type: z.enum(CARDIO_TYPES), count, durationSeconds: count, distanceMeters: number.nullable() })) });
const counts = { trainingDays: count, workoutCount: count, setCount: count, volume: number };
export const summaryOutput = z.object({ ...range, groupBy: z.enum(['day', 'week']), activity,
  totals: z.object({ ...counts, unfinishedWorkoutCount: count, finishedWorkoutCount: count, finishedDurationSeconds: number }),
  periods: z.array(z.object({ periodStart: z.iso.date(), ...counts })),
  categories: z.array(z.object({ category: z.string(), setCount: count, volume: number })), ...meta });
export const recordsOutput = z.object({ records: z.array(z.object({ exercise,
  maxRecordedWeight: z.object({ loadType: z.enum(['external','added']), weightConvention: z.enum(WEIGHT_CONVENTIONS).nullable(), weight: number, reps: count, workoutId: id, setId: id, startedAt: timestamp }),
})), nextCursor: id.nullable(), weightUnit: z.literal('kg'), source: z.literal('syncedCloud'),
  recordDefinition: z.literal('仅抗阻用途外部/附加重量及同组次数；同重取次数最多，再取最新。不含自重、辅助、弹力带和未知负荷；不同口径不可直接比较') });

const planRef = z.string().describe('仅本响应内的plans引用，不是数据库ID');
const planFields = { today: z.iso.date(), ...dateFields, source: z.literal('syncedCloud'),
  dateBasis: z.literal('calendarDate'), scheduleSemantics: z.literal(scheduleSemantics), nextTypeCursor: id.nullable() };
const planDayType = z.object({ id, name: z.string(), kind: dayKind, isActive: z.boolean(), updatedAt: timestamp }).strict();
const unassignedDay = z.object({ date: z.iso.date(), status: z.literal('unassigned') }).strict();
const scheduledDay = z.object({ date: z.iso.date(), ...scheduledFields }).strict();
export const planOutput = z.union([
  z.object({ ...planFields, dayTypes: z.array(planDayType.extend({ planRef })),
    plans: z.array(z.object({ ref: planRef, plan: z.string(), notes: z.string() })),
    days: z.array(z.discriminatedUnion('status', [unassignedDay, scheduledDay.extend({ planRef })])).optional() }).strict()
    .describe('默认includePlanText=true：最多31天，含plans字典及所有已安排日期/目录的planRef'),
  z.object({ ...planFields, dayTypes: z.array(planDayType),
    days: z.array(z.discriminatedUnion('status', [unassignedDay, scheduledDay])).optional() }).strict()
    .describe('includePlanText=false：最多366天，不含plans、planRef或正文/备注；updatedAt仅表示目录类型版本'),
]);

const planningContext = { serverTime: timestamp, today: z.iso.date(), editableFrom: z.iso.date(), timeZone: z.literal('Asia/Shanghai') };
const cyclePlan = z.object({ id, name: z.string(), startDate: z.iso.date(), endDate: z.iso.date(), dayTypeIds: z.array(id), updatedAt: timestamp });
export const cyclePlansOutput = z.object({ ...planningContext, plans: z.array(cyclePlan) });
const clearedDays = count.describe('本次实际删除的、仍属于该循环计划的未来安排数量；保存仅计新范围外，删除计全部仍拥有的未来日期，不含后被其他来源覆盖的日期');
export const scheduleOutput = z.union([
  z.object({ schedule: z.object({ id, date: z.iso.date(), dayTypeId: id.nullable(), typeName: z.string(), kind: dayKind,
    color: z.string(), plan: z.string(), notes: z.string(), createdAt: timestamp, updatedAt: timestamp }) }).strict()
    .describe('setDay且dayTypeId非null：本次保存的单日快照'),
  z.object({ date: z.iso.date(), cleared: z.literal(true).describe('setDay且dayTypeId=null：清空成功，不表示此前存在安排') }).strict(),
  z.object({ ...planningContext, plan: cyclePlan,
    assignedDays: count.describe('本次批量写入的可编辑日期数量，覆盖已有日期或内容相同也计入；不是新增日期数或内容变化数'), clearedDays }).strict()
    .describe('saveCycle：新建或完整替换规则的成功回执，实际写入范围为max(plan.startDate,editableFrom)至plan.endDate（首尾包含）'),
  z.object({ ...planningContext, clearedDays }).strict().describe('deleteCycle：归档规则并清除仍拥有的未来日期'),
]).describe('成功回执仅描述本次操作；原ID/时间/参数重试返回旧回执，不代表当前日历，须另行读取核验');
