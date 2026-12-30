import { matchesProfile, type ExerciseDTO, type ExerciseEquipment, type TrainedExerciseDTO } from '@jiansheng/shared';

/** 仅对筛选结果排序，绝不改动目录镜像或训练内的动作顺序。 */
export function exerciseList(exercises: ExerciseDTO[], options: {
  category?: string | null; equipment?: ExerciseEquipment | ''; query?: string;
  mine?: boolean; trainedIds?: ReadonlySet<number>; trained?: readonly TrainedExerciseDTO[];
}) {
  const { category, equipment, query, mine, trainedIds, trained } = options;
  const result = exercises.filter(e => (!category || e.category === category) && (!equipment || e.equipment === equipment)
    && (!mine || !e.isSystem) && (!trainedIds || trainedIds.has(e.id)) && (!query || matchesProfile(e, query)));
  if (!trained?.length) return result;
  const rank = new Map(trained.map(row => [row.exerciseId, row]));
  return result.sort((a, b) => {
    const left = rank.get(a.id), right = rank.get(b.id);
    // 旧缓存只知道练过；不从上一次的组数猜测场次。
    return (right?.workoutCount ?? Number(!!right)) - (left?.workoutCount ?? Number(!!left))
      || (right?.lastCompletedAt ?? '').localeCompare(left?.lastCompletedAt ?? '') || a.id - b.id;
  });
}
