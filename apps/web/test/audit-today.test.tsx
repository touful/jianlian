// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
const mocks = vi.hoisted(() => ({ list: vi.fn(), trained: vi.fn(), schedules: vi.fn(), load: vi.fn(), rememberExercises: vi.fn(), rememberSchedule: vi.fn() }));
vi.mock('../src/api', () => ({ apiListExercises: mocks.list, apiTrainedExercises: mocks.trained, apiListTrainingDaySchedules: mocks.schedules }));
vi.mock('../src/api/client', () => ({ apiErrorMessage: (e: any) => e?.message ?? String(e), isNetworkFailure: () => false }));
vi.mock('../src/api/operation', () => ({ hasPendingOperations: () => false }));
vi.mock('../src/lib/use-read-invalidation', () => ({ useReadInvalidation: () => 0 }));
vi.mock('../src/api/read-cache', () => ({ isReadCanceled: (e: any) => e?.name === 'AbortError' }));
vi.mock('../src/api/shortcuts', () => ({ previousPerformanceBatch: vi.fn() }));
vi.mock('../src/stores/auth', () => ({ useAuthStore: (select: any) => select({ user: { id: 71 } }) }));
vi.mock('../src/stores/workout', async () => { const { create } = await import('zustand'); return { useWorkoutStore: create(() => ({ workouts: [], loading: false, load: mocks.load, addExercise: vi.fn(), finishActive: vi.fn(), activeWorkoutId: null })) }; });
vi.mock('../src/lib/platform', () => ({ isNative: () => false }));
vi.mock('../src/lib/offline-training', async () => {
  const { create } = await import('zustand');
  return { cachedExercises: () => [], rememberExercises: mocks.rememberExercises, useOfflineStatus: create(() => ({ remap: {}, online: true })) };
});
vi.mock('../src/lib/training-reference', () => ({ cachedSchedule: () => null, cachedTrained: () => [], localPrevious: () => undefined, rememberPrevious: vi.fn(), rememberSchedule: mocks.rememberSchedule, rememberTrained: vi.fn() }));
vi.mock('../src/lib/pending-settings', () => ({ onSettingsChanged: () => () => {}, withPendingRest: (_owner: number, list: any[]) => list }));
vi.mock('../src/lib/training-drafts', async () => { const { create } = await import('zustand'); return { hasUnconfirmedSets: () => false, useSetSubmissions: create(() => ({ entries: {} })) }; });
vi.mock('../src/components/ExerciseEntry', () => ({ default: () => null }));
vi.mock('../src/components/PendingRecovery', () => ({ default: () => null }));
vi.mock('../src/components/TrainingSetEditor', () => ({ default: () => null }));
vi.mock('../src/components/SyncStatus', () => ({ default: () => null }));
vi.mock('../src/components/TrainingDayPlan', () => ({ default: ({ schedule }: any) => <div data-testid="visible-schedule">{schedule ? schedule.typeName : '无计划'}</div> }));
import TodayPage from '../src/pages/TodayPage';
import { planningToday } from '@jiansheng/shared';
function deferred<T>() { let resolve!: (x: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { resolve, promise }; }
const exercise = { id: 7, name: '深蹲', category: '腿', equipment: '杠铃', restSeconds: null, isSystem: true };
const schedule = () => ({ id: 1, date: planningToday(), dayTypeId: 1, typeName: '旧计划', kind: 'training', color: '#3b82f6', plan: '旧说明', notes: '', updatedAt: '2026-01-01T00:00:00Z' });
beforeEach(() => { vi.resetAllMocks(); mocks.list.mockResolvedValue([exercise]); mocks.trained.mockResolvedValue([]); mocks.rememberExercises.mockResolvedValue(undefined); Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' }); Object.defineProperty(navigator, 'onLine', { configurable: true, value: true }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('目录镜像由公共API负责，页面不重复写盘或阻断其他成功读取', async () => {
  mocks.rememberExercises.mockRejectedValue(new Error('disk full')); mocks.load.mockResolvedValue(true);
  mocks.schedules.mockResolvedValue([schedule()]); render(<MemoryRouter><TodayPage /></MemoryRouter>);
  await screen.findByRole('button', { name: '今日计划：旧计划' });
  expect(mocks.rememberExercises).not.toHaveBeenCalled(); expect(mocks.rememberSchedule).toHaveBeenCalled();
});

it('跨UTC+8午夜旧聚合结果不覆盖已显示的新一天计划', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-18T15:59:59Z'));
  const training = deferred<boolean>(); mocks.load.mockReturnValue(training.promise);
  const previousDay = schedule();
  mocks.schedules.mockResolvedValueOnce([previousDay]);
  render(<MemoryRouter><TodayPage /></MemoryRouter>);
  await waitFor(() => expect(mocks.schedules).toHaveBeenCalledTimes(1));
  await act(async () => {});
  vi.setSystemTime(new Date('2026-10-18T16:00:10Z'));
  mocks.schedules.mockResolvedValueOnce([{ ...schedule(), typeName: '新一天计划' }]);
  fireEvent.click(screen.getByRole('button', { name: '查看今日计划' }));
  await waitFor(() => expect(screen.getByTestId('visible-schedule').textContent).toBe('新一天计划'));
  expect(screen.getByRole('dialog').textContent).toContain('2026-10-19');
  await act(async () => training.resolve(true));
  expect(screen.getByTestId('visible-schedule').textContent).toBe('新一天计划');
  expect(screen.getByRole('dialog').textContent).toContain('2026-10-19');
});

it.each([true, false])('昨日已显示后跨午夜，今日计划存在=%s均不混入昨日', async assigned => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-18T15:59:59Z'));
  mocks.load.mockResolvedValue(true); mocks.schedules.mockResolvedValueOnce([schedule()]);
  render(<MemoryRouter><TodayPage /></MemoryRouter>); await screen.findByRole('button', { name: '今日计划：旧计划' });
  vi.setSystemTime(new Date('2026-10-18T16:00:10Z'));
  mocks.schedules.mockResolvedValueOnce(assigned ? [{ ...schedule(), typeName: '新一天计划' }] : []);
  fireEvent.click(screen.getByRole('button', { name: '今日计划：旧计划' }));
  await waitFor(() => expect(screen.getByTestId('visible-schedule').textContent).toBe(assigned ? '新一天计划' : '无计划'));
  expect(screen.getByRole('dialog').textContent).toContain('2026-10-19');
  expect(mocks.rememberSchedule).toHaveBeenLastCalledWith(71, '2026-10-19', assigned ? expect.objectContaining({ date: '2026-10-19' }) : null);
});
it('新世代成功读到空安排，旧聚合不能复活计划', async () => {
  const training = deferred<boolean>(); mocks.load.mockReturnValue(training.promise);
  mocks.schedules.mockResolvedValueOnce([schedule()]).mockResolvedValueOnce([]);
  render(<MemoryRouter><TodayPage /></MemoryRouter>);
  await waitFor(() => expect(mocks.schedules).toHaveBeenCalledTimes(1));
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: '查看今日计划' }));
  await waitFor(() => expect(mocks.schedules).toHaveBeenCalledTimes(2));
  expect(screen.getByTestId('visible-schedule').textContent).toBe('无计划');
  await act(async () => training.resolve(true));
  expect(screen.getByTestId('visible-schedule').textContent).toBe('无计划');
});
it('旧空结果不清除新世代成功计划', async () => {
  const training = deferred<boolean>(); mocks.load.mockReturnValue(training.promise);
  mocks.schedules.mockResolvedValueOnce([]).mockResolvedValueOnce([schedule()]);
  render(<MemoryRouter><TodayPage /></MemoryRouter>);
  await waitFor(() => expect(mocks.schedules).toHaveBeenCalledTimes(1));
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: '查看今日计划' }));
  await waitFor(() => expect(screen.getByTestId('visible-schedule').textContent).toBe('旧计划'));
  expect(screen.getByTestId('visible-schedule').textContent).toBe('旧计划');
  await act(async () => training.resolve(true));
  expect(screen.getByTestId('visible-schedule').textContent).toBe('旧计划');
});
