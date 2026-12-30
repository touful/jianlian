import { normalizedRecord, recordError, type RecordValues } from '@jiansheng/shared';
import { Prisma } from '../generated/prisma';
import { HttpError } from '../plugins/error-handler';

export function recordInput(value: RecordValues, legacy?: unknown) {
  const error = recordError(value);
  if (error) throw new HttpError(error, 400);
  // 只补数据库解释，不改客户端body/幂等原文。固定系统身份的迁移快照，不是当前名称/目录。
  const old = value.loadType === undefined && value.trainingPurpose === undefined && legacy && typeof legacy === 'object' && !Array.isArray(legacy) ? legacy as Pick<RecordValues, 'loadType' | 'trainingPurpose' | 'weightConvention'> : undefined;
  const meaning = value.recordType === 'cardio' ? { loadType: 'none' as const, trainingPurpose: 'cardio' as const, weightConvention: 'unspecified' as const }
    : !old ? {} : old.trainingPurpose === 'cardio' ? { loadType: 'unknown' as const, trainingPurpose: 'unknown' as const, weightConvention: 'unspecified' as const }
    : { ...old, loadType: old.loadType === 'bodyweight' && value.weight != null && value.weight > 0 ? 'added' as const : old.loadType };
  const fields = normalizedRecord({ ...value, ...meaning });
  return { ...fields, weight: fields.weight === null ? null : new Prisma.Decimal(Math.round(fields.weight * 100) / 100) };
}
export function recordDto(value: { weight: Prisma.Decimal | number | null; reps: number | null } & { [key: string]: unknown }): RecordValues {
  return normalizedRecord({ ...value, weight: value.weight === null ? null : Number(value.weight), reps: value.reps } as RecordValues);
}
export const recordSelect = { loadType: true, trainingPurpose: true, weightConvention: true, resistanceNote: true, recordType: true, durationSeconds: true, setRole: true, rir: true, cardioType: true,
  distanceMeters: true, rpe: true, averageHeartRate: true, notes: true, rounds: true, workSeconds: true, recoverySeconds: true, count: true, floors: true } as const;
export const referenceRecordSql = Prisma.sql`jsonb_build_object('loadType',s."loadType",'trainingPurpose',s."trainingPurpose",'weightConvention',s."weightConvention",'resistanceNote',s."resistanceNote",'recordType',s."recordType",'weight',s.weight,'reps',s.reps,
 'durationSeconds',s."durationSeconds",'setRole',s."setRole",'rir',s.rir,'cardioType',s."cardioType",'distanceMeters',s."distanceMeters",
 'rpe',s.rpe,'averageHeartRate',s."averageHeartRate",'notes',s.notes,'rounds',s.rounds,'workSeconds',s."workSeconds",'recoverySeconds',s."recoverySeconds",'count',s.count,'floors',s.floors)`;

/**
 * “上次表现”的共用片段。列引用均为调用方固定常量（非用户输入），以Prisma.raw嵌入。
 * latestWorkoutWithExerciseSql：本人含该动作且有组的最近一次训练（LATERAL子查询体），
 * 给出beforeColumn时只取更早开始的训练。
 */
export function latestWorkoutWithExerciseSql(userId: number, exerciseColumn: string, beforeColumn?: string): Prisma.Sql {
  const before = beforeColumn ? Prisma.sql` AND w."startedAt" < ${Prisma.raw(beforeColumn)}` : Prisma.empty;
  return Prisma.sql`SELECT w.id, w."startedAt" FROM "Workout" w
        WHERE w."userId" = ${userId}${before}
          AND EXISTS (SELECT 1 FROM "WorkoutExercise" e JOIN "WorkoutSet" s ON s."workoutExerciseId" = e.id
            WHERE e."workoutId" = w.id AND e."exerciseId" = ${Prisma.raw(exerciseColumn)})
        ORDER BY w."startedAt" DESC, w.id DESC LIMIT 1`;
}
/** 指定训练内该动作全部组的参考投影，按条目顺序、组号排序聚合为sets。 */
export function performanceSetsSql(workoutColumn: string, exerciseColumn: string): Prisma.Sql {
  return Prisma.sql`SELECT jsonb_agg(${referenceRecordSql}
          ORDER BY e."order", e.id, s."setNumber", s.id) AS sets
        FROM "WorkoutExercise" e JOIN "WorkoutSet" s ON s."workoutExerciseId" = e.id
        WHERE e."workoutId" = ${Prisma.raw(workoutColumn)} AND e."exerciseId" = ${Prisma.raw(exerciseColumn)}`;
}
