// @vitest-environment jsdom
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { WorkoutExerciseDTO } from '@jiansheng/shared';
const mocks = vi.hoisted(() => ({ save: vi.fn(), remove: vi.fn(), rest: vi.fn() }));
vi.mock('../src/stores/workout', async () => { const { create } = await import('zustand'); return { useWorkoutStore: create(() => ({ updateSet: mocks.save, removeSet: mocks.remove, removeExercise: vi.fn() })) }; });
vi.mock('../src/api', () => ({ apiUpdateMe: vi.fn(), apiUpdateExercise: mocks.rest, publishWorkout: vi.fn() }));
vi.mock('../src/lib/feedback', () => ({ haptic: vi.fn(), prepareBeep: vi.fn() }));
import ExerciseEntry from '../src/components/ExerciseEntry';
import TrainingSetEditor, { type TrainingSetSelection } from '../src/components/TrainingSetEditor';
import { useOfflineStatus } from '../src/lib/offline-training';
import { advanceSession } from '../src/lib/session-boundary';
import { readPendingSettings } from '../src/lib/pending-settings';
const exercise = { id: 7, name: '深蹲', category: '腿' as const, isSystem: true, restSeconds: 90, createdAt: '', updatedAt: '' };
function entry(id: number, setId: number): WorkoutExerciseDTO { return { id, workoutId: id < 0 ? -1 : 1, exerciseId: 7, exercise, order: 1, sets: [{ id: setId, workoutExerciseId: id, weight: 80, reps: 8, setNumber: 1, completedAt: new Date().toISOString() }] }; }
function Training({ value }: { value: WorkoutExerciseDTO }) {
  const [selected, setSelected] = useState<TrainingSetSelection | null>(null);
  return <><ExerciseEntry key={value.id} entry={value} expanded workoutFinished={false} userId={1} restSeconds={90}
    previous={null} previousStatus="ready" onToggle={() => {}} onRetryPrevious={() => {}} onEditSet={setSelected} />
    {selected && <TrainingSetEditor selection={selected} userId={1} onClose={() => setSelected(null)} />}</>;
}
beforeEach(() => { vi.resetAllMocks(); mocks.remove.mockImplementation(async id => id); advanceSession(); localStorage.clear(); useOfflineStatus.setState({ online: true }); });
afterEach(() => { cleanup(); advanceSession(); });
it('同步换组和动作编号并重挂动作卡，编辑输入仍保留且保存使用新编号', async () => {
  const view = render(<Training value={entry(-11, -100)} />);
  fireEvent.click(screen.getByRole('button', { name: '修改第1组' })); fireEvent.change(screen.getByLabelText('修改重量'), { target: { value: '82.5' } });
  act(() => { useOfflineStatus.setState({ remap: { '-100': 100, '-11': 11, '-1': 1 } }); });
  view.rerender(<Training value={entry(11, 100)} />);
  expect((screen.getByLabelText('修改重量') as HTMLInputElement).value).toBe('82.5');
  fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledExactlyOnceWith(100, expect.objectContaining({ weight: 82.5, reps: 8, recordType: 'reps' }), undefined));
});
it('休息设置立即本机生效且网络挂起时控件仍可继续更改', async () => {
  let release!: (value: unknown) => void;
  mocks.rest.mockImplementationOnce(() => new Promise(done => { release = done; })).mockResolvedValue({ ...exercise, restSeconds: 180 });
  render(<Training value={entry(11, 100)} />);
  fireEvent.click(screen.getByRole('button', { name: '更多操作：深蹲' }));
  const select = screen.getByLabelText('深蹲休息时长') as HTMLSelectElement;
  fireEvent.change(select, { target: { value: '120' } });
  expect(select.disabled).toBe(false); expect(readPendingSettings(1).exerciseRest['7']).toBe(120);
  await waitFor(() => expect(mocks.rest).toHaveBeenCalledTimes(1));
  fireEvent.change(select, { target: { value: '180' } }); expect(readPendingSettings(1).exerciseRest['7']).toBe(180);
  await act(async () => release({ ...exercise, restSeconds: 120 }));
  await waitFor(() => expect(mocks.rest).toHaveBeenCalledTimes(2));
  expect(mocks.rest.mock.calls.map(call => call[1])).toEqual([{ restSeconds: 120 }, { restSeconds: 180 }]);
});
