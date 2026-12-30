import { describe, expect, it } from 'vitest';
import type { WorkoutDTO } from '@jiansheng/shared';
import type { OfflineTrainingState } from '../src/lib/offline-training';
import { hasUnconfirmedCreation, mergeLocalHistory, pendingWorkoutIds, summarizeLocalWorkout } from '../src/lib/local-history';
const from = '2026-10-01T00:00:00.000Z', to = '2026-11-01T00:00:00.000Z';
function workout(id: number): WorkoutDTO {
  return { id, startedAt: '2026-10-06T01:00:00.000Z', finishedAt: null, exercises: [{ id: id * 10, workoutId: id, exerciseId: 7, order: 1,
    exercise: { id: 7, name: '深蹲', category: '腿', isSystem: true, restSeconds: null, createdAt: from, updatedAt: from },
    sets: [{ id: id * 100, workoutExerciseId: id * 10, weight: 80, reps: 8, loadType: 'external', trainingPurpose: 'resistance', setNumber: 1, completedAt: '2026-10-06T01:01:00.000Z' }],
  }] };
}
function state(workouts: WorkoutDTO[]): OfflineTrainingState { return { workouts, operations: [], batch: null, ids: {}, exercises: [] }; }
describe('待上传历史共用快照', () => {
  it('正ID pending替换同一远端摘要，负ID单独显示，分组计数不重复', () => {
    const w = workout(1), local = workout(-2), value = state([w, local]);
    w.exercises[0]!.sets.push({ ...w.exercises[0]!.sets[0]!, id: -3, weight: 90, reps: 6, setNumber: 2 });
    value.operations = [{ kind: 'set', localId: -3, entryId: 10, weight: 90, reps: 6, completedAt: w.startedAt, supplement: false }, { kind: 'workout', localId: -2, startedAt: local.startedAt }];
    const remote = summarizeLocalWorkout(workout(1)); remote.exerciseSummaries[0]!.previousMaxAverage = 75;
    const rows = mergeLocalHistory([remote], value, from, to);
    expect(rows).toHaveLength(2);
    expect(rows.find(r => r.id === 1)).toMatchObject({ setCount: 2, exerciseSummaries: [{ maxWeight: 90, previousMaxAverage: 75 }] });
    expect(pendingWorkoutIds(value)).toEqual(new Set([1, -2]));
  });
  it('未知新建回执阻止当月云端叠加；只有新增组的正ID批次不阻止读其他历史', () => {
    const w = workout(-1), value = state([w]);
    const op = { kind: 'workout' as const, localId: -1, startedAt: w.startedAt };
    value.operations = [op]; value.batch = { key: crypto.randomUUID(), createdAt: Date.now(), count: 1, operations: [op], attempted: true };
    expect(hasUnconfirmedCreation(value, from, to)).toBe(true);
    // 历史GET在POST提交后返回了正ID，但本机尚无映射：即便缓存含该行也只展示本机投影。
    expect(mergeLocalHistory([summarizeLocalWorkout(workout(101))], value, from, to).map(row => row.id)).toEqual([-1]);
    expect(hasUnconfirmedCreation(value, to, '2026-12-01T00:00:00.000Z')).toBe(false);
    value.batch.operations = [{ kind: 'set', localId: -3, entryId: 10, weight: 90, reps: 6, completedAt: w.startedAt, supplement: false }];
    expect(hasUnconfirmedCreation(value, from, to)).toBe(false);
  });
  it('读取失败可显示已缓存完整训练；远端确认删除后不复活无pending的旧快照', () => {
    const value = state([workout(1)]);
    expect(mergeLocalHistory([], value, from, to, true)).toHaveLength(1);
    expect(mergeLocalHistory([], value, from, to)).toHaveLength(0);
    expect(mergeLocalHistory([summarizeLocalWorkout(workout(1))], value, to, '2026-12-01T00:00:00.000Z')).toEqual([]);
  });
});
