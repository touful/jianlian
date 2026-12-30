import { profileOf, type ExerciseProfile } from '@jiansheng/shared';
import type { ExerciseDTO } from '@jiansheng/shared';

/** 数据库行 → JSON 友好 DTO 的统一出口（含 Decimal → number 转换）。
 *  restSeconds 为当前用户的动作级覆盖值，由调用方查 ExerciseSetting 合并后传入；
 *  不传（如训练嵌套序列化）时为 null。 */
export function toExerciseDTO(
  exercise: {
    id: number;
    name: string;
    category: string;
    equipment: string;
    isSystem: boolean;
    recordMode?: string;
    cardioType?: string | null;
    muscleTags?: string[]; aliases?: string[]; loadType?: string; trainingPurpose?: string; weightConvention?: string;
    createdAt: Date;
    updatedAt: Date;
  },
  restSeconds?: number | null,
): ExerciseDTO {
  return {
    id: exercise.id,
    name: exercise.name,
    category: exercise.category as ExerciseDTO['category'],
    equipment: exercise.equipment as ExerciseDTO['equipment'],
    isSystem: exercise.isSystem,
    ...profileOf(exercise as Partial<ExerciseProfile>),
    recordMode: (exercise.recordMode ?? 'reps') as ExerciseDTO['recordMode'],
    cardioType: (exercise.cardioType ?? null) as ExerciseDTO['cardioType'],
    restSeconds: restSeconds ?? null,
    createdAt: exercise.createdAt.toISOString(),
    updatedAt: exercise.updatedAt.toISOString(),
  };
}
