// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ExerciseDTO } from '@jiansheng/shared';
import ExercisePicker from '../src/components/ExercisePicker';
import { exerciseList } from '../src/lib/exercise-list';
import { useTrainedExercises } from '../src/lib/use-exercise-frequency';
import { rememberTrained } from '../src/lib/training-reference';
import { advanceSession } from '../src/lib/session-boundary';
const readFrequency = vi.hoisted(() => vi.fn());
vi.mock('../src/api', () => ({ apiTrainedExercises: readFrequency }));

const catalog: ExerciseDTO[] = [1, 2, 3, 4, 5, 6].map(id => ({ id, name: `动作${id}`, category: '胸', equipment: id === 3 ? '哑铃' : '杠铃',
  createdAt: '', updatedAt: '', restSeconds: null, isSystem: id !== 4 }));
const trained = [2, 3, 4, 5].map(id => ({ exerciseId: id, workoutCount: id === 4 ? 8 : 2,
  lastCompletedAt: id === 2 ? '2026-11-02T00:00:00.000Z' : '2026-11-03T00:00:00.000Z' }));
afterEach(() => { cleanup(); advanceSession(); localStorage.clear(); });

it('切换账号先展示新账号的离线参考，上一账号慢响应和本账号失败均不能覆盖', async () => {
  let finish!: () => void;
  rememberTrained(11, [trained[0]]); rememberTrained(12, [trained[1]]);
  readFrequency.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve(trained); }))
    .mockRejectedValueOnce(new Error('离线'));
  const { result, rerender } = renderHook(({ userId }) => useTrainedExercises(userId), { initialProps: { userId: 11 } });
  expect(result.current).toEqual([trained[0]]);
  rerender({ userId: 12 });
  expect(result.current).toEqual([trained[1]]);
  await act(async () => finish());
  expect(result.current).toEqual([trained[1]]);
});

it('按场次、最近完成和ID排序，旧缓存与未练项仍可查，不修改目录', () => {
  const rows = exerciseList(catalog, { trained: [...trained, { exerciseId: 6, lastCompletedAt: '' }] });
  expect(rows.map(r => r.id)).toEqual([4, 3, 5, 2, 6, 1]);
  expect(exerciseList(catalog, { trained, mine: true, query: '动作', equipment: '杠铃' })).toEqual([catalog[3]]);
  expect(catalog.map(e => e.id)).toEqual([1, 2, 3, 4, 5, 6]);
});
it('部位、器械与搜索都使用打开时的频率，重开才更新', () => {
  const props = { exercises: catalog, trained, trainedIds: [2, 3, 4, 5], onSelect: vi.fn(), onClose: vi.fn() };
  const view = render(<ExercisePicker open {...props} />);
  const click = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const order = () => screen.getAllByRole('button', { name: /^动作\d/ }).map(b => b.textContent!.slice(2, 3)).join('');
  click(/^胸/); expect(order()).toBe('4352');
  click(/^器械筛选/); click(/^杠铃$/); expect(order()).toBe('452');
  fireEvent.change(screen.getByLabelText('搜索动作'), { target: { value: '动作' } });
  const next = { ...props, trained: trained.map(t => t.exerciseId === 2 ? { ...t, workoutCount: 10 } : t) };
  view.rerender(<ExercisePicker open {...next} />); expect(order()).toBe('452');
  view.rerender(<ExercisePicker open={false} {...next} />);
  view.rerender(<ExercisePicker open {...next} />); click(/^胸/); expect(order()).toBe('2435');
});
