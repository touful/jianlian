import type { WorkoutDTO, WorkoutSetDTO } from '@jiansheng/shared';

/** 新增、修改共用同一响应合并逻辑，保留不相关条目的引用。 */
export function mergeWorkoutSet(workout: WorkoutDTO, row: WorkoutSetDTO): WorkoutDTO {
  return { ...workout, exercises: workout.exercises.map(entry => entry.id === row.workoutExerciseId
    ? { ...entry, sets: [...entry.sets.filter(set => set.id !== row.id), row].sort((a, b) => a.setNumber - b.setNumber || a.id - b.id) } : entry) };
}
export function removeWorkoutSet(workout: WorkoutDTO, id: number): WorkoutDTO {
  return { ...workout, exercises: workout.exercises.map(entry => entry.sets.some(set => set.id === id)
    ? { ...entry, sets: entry.sets.filter(set => set.id !== id) } : entry) };
}
