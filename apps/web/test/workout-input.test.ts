import { describe, expect, it, vi } from 'vitest';
import { recordDraft, parseRecordDraft } from '../src/lib/record-draft';
import { mergeWorkoutSet, removeWorkoutSet } from '../src/lib/workout-input';
import { stabilizeWorkouts } from '../src/lib/workout-snapshot';
import { updateSubmission, useSetSubmissions } from '../src/lib/training-drafts';
import type { WorkoutDTO, WorkoutSetDTO } from '@jiansheng/shared';

describe('组输入与响应复用', () => {
  it('统一负荷草稿支持零/小数，区分未记外部重量，拒绝非有限数和非整数次数', () => {
    const parse = (weight: string, reps: string) => parseRecordDraft({ ...recordDraft(), loadType: 'external', trainingPurpose: 'resistance', weight, reps }, 'reps');
    expect(parse('0','8')).toMatchObject({ weight: 0, reps: 8, loadType: 'external' });
    expect(parse('5.0','10')).toEqual(parse('5','10'));
    expect(parse('123.5','8')).toMatchObject({ weight: 123.5, reps: 8 });
    expect(parse('','8')).toMatchObject({ loadType: 'external', weight: null, reps: 8 });
    for(const [weight,reps] of [['NaN','8'],['Infinity','8'],['1000','8'],['5',''],['5','1.5'],['5','0']]) expect(() => parse(weight!,reps!)).toThrow();
  });
  it('替换或新增服务端组不重复记录，保留不相关动作引用，删除只影响目标组', () => {
    const row = { id: 1, workoutExerciseId: 10, setNumber: 1, weight: 5, reps: 8 } as WorkoutSetDTO;
    const untouched = { id: 20, sets: [] };
    const workout = { id: 1, exercises: [{ id: 10, sets: [row] }, untouched] } as unknown as WorkoutDTO;
    const changed = mergeWorkoutSet(workout, { ...row, weight: 10 });
    expect(changed.exercises[0]!.sets).toHaveLength(1); expect(changed.exercises[0]!.sets[0]!.weight).toBe(10);
    expect(changed.exercises[1]).toBe(untouched);
    expect(removeWorkoutSet(changed, 1).exercises[0]!.sets).toEqual([]);
    expect(workout.exercises[0]!.sets[0]!.weight).toBe(5);
  });
  it('自底向上稳定训练快照引用，且无变化提交状态不触发多余订阅通知', () => {
    const s1 = { id: 1, workoutExerciseId: 10, setNumber: 1, weight: 60, reps: 8, completedAt: '2026-01-01T00:00:00Z' } as WorkoutSetDTO;
    const s2 = { id: 2, workoutExerciseId: 20, setNumber: 1, weight: 40, reps: 10, completedAt: '2026-01-01T00:00:00Z' } as WorkoutSetDTO;
    const prev: WorkoutDTO[] = [{
      id: 1, startedAt: '2026-01-01T00:00:00Z', finishedAt: null,
      exercises: [
        { id: 10, workoutId: 1, exerciseId: 1, order: 1, exercise: { id: 1, name: '卧推', category: '胸', isSystem: true, restSeconds: null, createdAt: '', updatedAt: '' }, sets: [s1] },
        { id: 20, workoutId: 1, exerciseId: 2, order: 2, exercise: { id: 2, name: '弯举', category: '肱二头', isSystem: true, restSeconds: null, createdAt: '', updatedAt: '' }, sets: [s2] },
      ],
    }];
    const cloned = structuredClone(prev);
    expect(stabilizeWorkouts(prev, cloned)).toBe(prev);
    const modified = structuredClone(prev);
    modified[0]!.exercises[0]!.sets[0]!.weight = 65;
    const next = stabilizeWorkouts(prev, modified);
    expect(next).not.toBe(prev);
    expect(next[0]!.exercises[1]).toBe(prev[0]!.exercises[1]);

    const listener = vi.fn();
    const unsub = useSetSubmissions.subscribe(listener);
    updateSubmission('1:1:10', { saved: false });
    expect(listener).toHaveBeenCalledTimes(0);
    updateSubmission('1:1:10', { saved: true });
    expect(listener).toHaveBeenCalledTimes(1);
    updateSubmission('1:1:10', { saved: true });
    expect(listener).toHaveBeenCalledTimes(1);
    unsub();
  });
});
