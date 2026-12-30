import { expect, it, vi } from 'vitest';
import { exerciseHistory } from '../src/modules/mcp/queries';
import { MAX_DETAIL_ENTRIES } from '../src/modules/training-details';

it('先有界读取条目，超限立即拒绝，不构建无界组查询', async () => {
  const sets = vi.fn();
  const entries = vi.fn().mockResolvedValue(Array.from({ length: MAX_DETAIL_ENTRIES + 1 }, (_, i) => ({ id: i + 1, workoutId: 1 })));
  const db = { exercise: { findFirst: vi.fn().mockResolvedValue({ id: 1 }) }, workout: { findMany: vi.fn().mockResolvedValue([{ id: 1, startedAt: new Date(), finishedAt: null }]) }, workoutExercise: { findMany: entries }, workoutSet: { findMany: sets } };
  await expect(exerciseHistory(db as any, 1, { exerciseId: 1, timeZone: 'Asia/Shanghai', limit: 1, finishedOnly: false, includeSetMetadata: false })).rejects.toThrow('动作条目');
  expect(entries).toHaveBeenCalledWith(expect.objectContaining({ take: MAX_DETAIL_ENTRIES + 1 }));
  expect(sets).not.toHaveBeenCalled();
});
