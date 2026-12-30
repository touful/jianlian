import { describe, expect, it } from 'vitest';
import type { WorkoutExerciseDTO } from '@jiansheng/shared';
import { formatVolume, setDelta, summarizeExercises } from '../src/lib/training-display';

const entry = (exerciseId: number, weights: number[], name = '同名动作') => ({
  exerciseId, exercise: { name }, sets: weights.map(weight => ({ weight, reps: 10, loadType: weight === 0 ? 'bodyweight' : 'external', trainingPurpose: 'resistance' })),
}) as WorkoutExerciseDTO;

describe('自重与今日概览', () => {
  it('容量按中文千分位格式化，最多两位小数', () => {
    expect(formatVolume(1234.56)).toBe('1,234.56');
  });
  it('跨条目同ID合并，保留次数容量、混合组数、同名不同ID和空动作', () => {
    const rows = summarizeExercises([entry(1, [0]), entry(2, [0, 0]), entry(1, [20]), entry(3, [])]);
    expect(rows).toEqual([
      { exerciseId: 1, name: '同名动作', volume: 200, sets: 2, bodyweightOnly: false, hasSets: true, hasReps: true, hasVolume: true, durationSeconds: 0 },
      { exerciseId: 2, name: '同名动作', volume: 0, sets: 2, bodyweightOnly: true, hasSets: true, hasReps: true, hasVolume: false, durationSeconds: 0 },
      { exerciseId: 3, name: '同名动作', volume: 0, sets: 0, bodyweightOnly: false, hasSets: false, hasReps: false, hasVolume: false, durationSeconds: 0 },
    ]);
    expect(summarizeExercises([])).toEqual([]);
  });
  it('与上次同序号组比较：重量优先，次数其次，无对应组不比较', () => {
    expect(setDelta({ weight: 52.5, reps: 8 }, { weight: 50, reps: 10 })).toBe('+2.5 kg');
    expect(setDelta({ weight: 50, reps: 8 }, { weight: 50, reps: 10 })).toBe('−2 次');
    expect(setDelta({ weight: 0, reps: 12 }, { weight: 0, reps: 12 })).toBeNull();
    expect(setDelta({ weight: 60, reps: 5 })).toBeNull();
  });
});

describe('今日概览记录列与录入方式（纯函数）', () => {
  const entry = (exerciseId: number, sets: object[]) => ({ id: exerciseId * 10, workoutId: 1, exerciseId, order: 1, exercise: { id: exerciseId, name: `动作${exerciseId}` }, sets }) as never;
  it('记录列按无组、自重、容量、不计容量、时长区分', async () => {
    const { summarizeExercises, summaryRecordLabel } = await import('../src/lib/training-display');
    const rows = summarizeExercises([
      entry(1, []),
      entry(2, [{ recordType: 'reps', loadType: 'bodyweight', trainingPurpose: 'resistance', weight: 0, reps: 10 }]),
      entry(3, [{ recordType: 'reps', loadType: 'external', trainingPurpose: 'resistance', weight: 50, reps: 10 }]),
      entry(4, [{ recordType: 'reps', loadType: 'assistance', trainingPurpose: 'resistance', weight: 20, reps: 8 }]),
      entry(5, [{ recordType: 'timed', durationSeconds: 40 }, { recordType: 'timed', durationSeconds: 20 }]),
    ]);
    expect(rows.map(summaryRecordLabel)).toEqual(['—', '自重', '500 kg', '不计公斤容量', '1分']);
  });
  it('录入方式优先级：计时 > 待确认 > 有效编辑草稿 > 次数草稿 > 目录', async () => {
    const { resolveEntryMode } = await import('../src/lib/training-display');
    const base = { hasTiming: false, hasPending: false, hasUser: true, intentRecorded: false, catalogMode: 'cardio' as const };
    expect(resolveEntryMode({ ...base, hasTiming: true, hasPending: true })).toBe('timed');
    expect(resolveEntryMode({ ...base, hasPending: true, held: { source: 'edited', recordMode: 'cardio', manualIntent: 'x' } })).toBe('reps');
    expect(resolveEntryMode({ ...base, held: { source: 'edited', recordMode: 'cardio', manualIntent: 'x' } })).toBe('cardio');
    expect(resolveEntryMode({ ...base, intentRecorded: true, held: { source: 'edited', recordMode: 'timed', manualIntent: 'x' }, catalogMode: 'reps' })).toBe('reps');
    expect(resolveEntryMode({ ...base, held: { source: 'edited', recordMode: 'reps' } })).toBe('reps');
    expect(resolveEntryMode({ ...base, draftWeight: '40', draftReps: '' })).toBe('reps');
    expect(resolveEntryMode({ ...base, held: { recordMode: 'timed' }, draftWeight: '40' })).toBe('cardio');
    expect(resolveEntryMode({ ...base, catalogMode: undefined })).toBe('reps');
  });
});
