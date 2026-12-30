// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
const { squat, bench, deadlift, workout } = vi.hoisted(() => {
  const stamp = new Date().toISOString();
  const squat = { id: 7, name: '深蹲', category: '腿', equipment: '杠铃', restSeconds: null, isSystem: true };
  const bench = { id: 8, name: '卧推', category: '胸', equipment: '杠铃', restSeconds: null, isSystem: true };
  const deadlift = { id: 9, name: '硬拉', category: '背', equipment: '杠铃', restSeconds: null, isSystem: true };
  const workout = { id: 1, startedAt: stamp, finishedAt: null, exercises: [
    { id: 101, workoutId: 1, exerciseId: 7, order: 1, exercise: squat, sets: [{ id: 1, workoutExerciseId: 101, setNumber: 1, weight: 100, reps: 5, completedAt: stamp }] },
    { id: 102, workoutId: 1, exerciseId: 8, order: 2, exercise: bench, sets: [] },
  ] };
  return { stamp, squat, bench, deadlift, workout };
});
const mocks = vi.hoisted(() => ({ list: vi.fn(), trained: vi.fn(), schedules: vi.fn(), load: vi.fn(), add: vi.fn() }));
vi.mock('../src/api', () => ({ apiListExercises: mocks.list, apiTrainedExercises: mocks.trained, apiListTrainingDaySchedules: mocks.schedules }));
vi.mock('../src/api/client', () => ({ apiErrorMessage: (e: any) => e?.message ?? String(e), isNetworkFailure: () => false }));
vi.mock('../src/api/operation', () => ({ hasPendingOperations: () => false }));
vi.mock('../src/lib/use-read-invalidation', () => ({ useReadInvalidation: () => 0 }));
vi.mock('../src/api/read-cache', () => ({ isReadCanceled: (e: any) => e?.name === 'AbortError' }));
vi.mock('../src/api/shortcuts', () => ({ previousPerformanceBatch: vi.fn() }));
vi.mock('../src/stores/auth', () => ({ useAuthStore: (select: any) => select({ user: { id: 71 } }) }));
vi.mock('../src/stores/workout', async () => { const { create } = await import('zustand'); return { useWorkoutStore: create(() => ({ workouts: [workout], loading: false, load: mocks.load, addExercise: mocks.add, finishActive: vi.fn(), activeWorkoutId: 1 })) }; });
vi.mock('../src/lib/platform', () => ({ isNative: () => false }));
vi.mock('../src/lib/offline-training', async () => {
  const { create } = await import('zustand');
  return { cachedExercises: () => [], useOfflineStatus: create(() => ({ remap: {}, online: true })) };
});
vi.mock('../src/lib/training-reference', () => ({ cachedSchedule: () => null, cachedTrained: () => [], localPrevious: () => null, rememberPrevious: vi.fn(), rememberSchedule: vi.fn() }));
vi.mock('../src/lib/pending-settings', () => ({ onSettingsChanged: () => () => {}, withPendingRest: (_owner: number, list: any[]) => list }));
vi.mock('../src/lib/training-drafts', async () => { const { create } = await import('zustand'); return { hasUnconfirmedSets: () => false, useSetSubmissions: create(() => ({ entries: {} })) }; });
vi.mock('../src/components/ExerciseEntry', () => ({ default: ({ entry, expanded }: any) => <div id={`exercise-entry-${entry.id}`} data-testid={`entry-${entry.id}`} data-expanded={String(expanded)} /> }));
vi.mock('../src/components/PendingRecovery', () => ({ default: () => null }));
vi.mock('../src/components/TrainingSetEditor', () => ({ default: () => null }));
vi.mock('../src/components/SyncStatus', () => ({ default: () => null }));
vi.mock('../src/components/TrainingDayPlan', () => ({ default: () => null }));
import TodayPage from '../src/pages/TodayPage';

beforeEach(() => {
  vi.resetAllMocks(); Element.prototype.scrollIntoView = vi.fn();
  mocks.list.mockResolvedValue([squat, bench, deadlift]); mocks.trained.mockResolvedValue([]); mocks.schedules.mockResolvedValue([]);
  mocks.load.mockResolvedValue(true); mocks.add.mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); });

it('进行中训练再选已有动作时回到原卡片，不新建重复条目；未有动作仍正常添加', async () => {
  render(<MemoryRouter><TodayPage /></MemoryRouter>);
  await waitFor(() => expect(screen.getByTestId('entry-102').dataset.expanded).toBe('true'));
  await waitFor(() => expect((screen.getByRole('button', { name: '添加动作' }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: '添加动作' }));
  fireEvent.click(screen.getByRole('button', { name: /^腿/ }));
  fireEvent.click(screen.getByRole('button', { name: /深蹲/ }));
  expect(mocks.add).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog', { name: '选择动作' })).toBeNull();
  expect(screen.getByTestId('entry-101').dataset.expanded).toBe('true');
  expect(screen.getByTestId('entry-102').dataset.expanded).toBe('false');

  fireEvent.click(screen.getByRole('button', { name: '添加动作' }));
  fireEvent.click(screen.getByRole('button', { name: '全部动作' }));
  fireEvent.change(screen.getByRole('textbox', { name: '搜索动作' }), { target: { value: '硬拉' } });
  fireEvent.click(screen.getByRole('button', { name: /硬拉/ }));
  await waitFor(() => expect(mocks.add).toHaveBeenCalledWith(deadlift, false));
});
