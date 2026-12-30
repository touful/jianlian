// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
const mocks = vi.hoisted(() => ({ storage: new Map<string, string>(), get: vi.fn(), update: vi.fn(), remove: vi.fn(), sync: vi.fn() }));
vi.mock('../src/api', () => ({
  apiGetWorkout: mocks.get, apiListWorkouts: vi.fn(), apiUpdateWorkoutSet: mocks.update, apiDeleteWorkoutSet: mocks.remove,
  apiDeleteWorkoutExercise: vi.fn(), publishWorkout: vi.fn(), publishTodayWorkouts: vi.fn(), apiSyncTraining: mocks.sync, apiTrainingSyncReceipt: vi.fn(), apiResolveTrainingSync: vi.fn(),
}));
vi.mock('../src/stores/auth', async () => { const { create } = await import('zustand'); return { useAuthStore: create(() => ({ user: { id: 71 } })) }; });
vi.mock('../src/stores/timer', () => ({ useTimerStore: { getState: () => ({ skip: vi.fn() }) } }));
vi.mock('../src/lib/platform', () => ({ isNative: () => false }));
vi.mock('../src/lib/training-persistence', () => ({ readTrainingStorage: async (key: string) => mocks.storage.get(key) ?? null, writeTrainingStorage: async (key: string, value: string) => { mocks.storage.set(key, value); }, remapTrainingDrafts: vi.fn(), SAFE_RETRY_MS: 6 * 86400000 }));
vi.mock('../src/lib/weight-step', () => ({ resolveWeightStep: () => 2.5 }));
vi.mock('../src/components/HistoryBrowser', () => ({ default: () => null }));
import HistoryPage from '../src/pages/HistoryPage';
import { loadOfflineTraining, offlineRecoverySnapshot, syncOfflineTraining, useOfflineStatus } from '../src/lib/offline-training';
import { useWorkoutStore } from '../src/stores/workout';
import { advanceSession } from '../src/lib/session-boundary';
import { toLocalDateKey } from '../src/lib/date';

beforeEach(() => { advanceSession(); mocks.storage.clear(); vi.clearAllMocks(); Object.defineProperty(navigator, 'onLine', { configurable: true, value: false }); useOfflineStatus.setState({ online: false }); });
afterEach(() => { cleanup(); advanceSession(); });
it('历史已同步组确认合并到本机pending快照，显示和磁盘均更新', async () => {
  const date = new Date(); date.setDate(date.getDate() - 2); const stamp = date.toISOString();
  const row = { id: 21, workoutExerciseId: 11, weight: 80, reps: 8, setNumber: 1, completedAt: stamp };
  const workout = { id: 1, startedAt: stamp, finishedAt: stamp, exercises: [{ id: 11, workoutId: 1, exerciseId: 7, order: 1,
    exercise: { id: 7, name: '历史深蹲', category: '腿', equipment: '杠铃', isSystem: true, restSeconds: null, createdAt: stamp, updatedAt: stamp },
    sets: [row, { ...row, id: -3, setNumber: 2 }] }] };
  const operations = [{ kind: 'set', localId: -3, entryId: 11, weight: 80, reps: 8, completedAt: stamp, supplement: true }];
  mocks.storage.set('js_training_offline_v1:71', JSON.stringify({ workouts: [workout], exercises: [workout.exercises[0].exercise], operations, ids: {}, batch: null }));
  await loadOfflineTraining(71);
  expect(useWorkoutStore.getState().workouts).toEqual([]);
  useOfflineStatus.setState({ online: true });
  mocks.update.mockResolvedValue({ ...row, weight: 82.5 });
  render(<MemoryRouter initialEntries={['/history/1']}><Routes><Route path="/history/:workoutId" element={<HistoryPage />} /></Routes></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: '修改第1组' }));
  fireEvent.change(screen.getByLabelText('修改重量'), { target: { value: '82.5' } });
  fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('button', { name: '修改第1组' }).textContent).toContain('82.5');
  expect(offlineRecoverySnapshot(71).workouts[0].exercises[0].sets[0].weight).toBe(82.5);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('旧本机未同步组返回完整快照中的确认行，不依赖今日投影', async () => {
  const date = new Date(); date.setDate(date.getDate() - 2); const stamp = date.toISOString();
  const workout = { id: -1, startedAt: stamp, finishedAt: stamp, exercises: [{ id: -2, workoutId: -1, exerciseId: 7, order: 1,
    exercise: { id: 7, name: '历史深蹲', category: '腿', equipment: '杠铃', isSystem: true, restSeconds: null, createdAt: stamp, updatedAt: stamp },
    sets: [{ id: -3, workoutExerciseId: -2, weight: 80, reps: 8, setNumber: 1, completedAt: stamp }] }] };
  const operations = [{ kind: 'workout', localId: -1, startedAt: stamp }, { kind: 'exercise', localId: -2, workoutId: -1, exerciseId: 7 },
    { kind: 'set', localId: -3, entryId: -2, weight: 80, reps: 8, completedAt: stamp, supplement: false }, { kind: 'finish', workoutId: -1, finishedAt: stamp }];
  mocks.storage.set('js_training_offline_v1:71', JSON.stringify({ workouts: [workout], exercises: [workout.exercises[0].exercise], operations, ids: {}, batch: null }));
  await loadOfflineTraining(71);
  expect(toLocalDateKey(stamp)).not.toBe(toLocalDateKey(new Date()));
  expect(useWorkoutStore.getState().workouts).toEqual([]);
  render(<MemoryRouter initialEntries={['/history/-1']}><Routes><Route path="/history/:workoutId" element={<HistoryPage />} /></Routes></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: '修改第1组' }));
  fireEvent.change(screen.getByLabelText('修改重量'), { target: { value: '82.5' } });
  fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(offlineRecoverySnapshot(71).workouts[0].exercises[0].sets[0].weight).toBe(82.5);
  expect(JSON.parse(mocks.storage.get('js_training_offline_v1:71')!).operations.find((op: any) => op.kind === 'set').weight).toBe(82.5);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('button', { name: '修改第1组' }).textContent).toContain('82.5');
  expect(mocks.update).not.toHaveBeenCalled();
});

it('正ID动作内的本机组编辑后同步换号，保持详情打开也不插回负ID重复行', async () => {
  const stamp = new Date().toISOString();
  const ex = { id: 7, name: '同步回归深蹲', category: '腿', equipment: '杠铃', isSystem: true, restSeconds: null, createdAt: stamp, updatedAt: stamp };
  const w = { id: 1, startedAt: stamp, finishedAt: null, exercises: [{ id: 11, workoutId: 1, exerciseId: 7, exercise: ex, order: 1,
    sets: [{ id: -3, workoutExerciseId: 11, weight: 80, reps: 8, setNumber: 1, completedAt: stamp }] }] };
  mocks.storage.set('js_training_offline_v1:71', JSON.stringify({ workouts: [w], exercises: [ex], operations: [{ kind: 'set', localId: -3, entryId: 11, weight: 80, reps: 8, completedAt: stamp, supplement: false }], ids: {}, batch: null }));
  await loadOfflineTraining(71);
  render(<MemoryRouter initialEntries={['/history/1']}><Routes><Route path="/history/:workoutId" element={<HistoryPage />} /></Routes></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: '修改第1组' })); fireEvent.change(screen.getByLabelText('修改重量'), { target: { value: '82.5' } });
  fireEvent.click(screen.getByRole('button', { name: '保存修改' })); await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const saved = { ...w, exercises: [{ ...w.exercises[0], sets: [{ ...w.exercises[0].sets[0], id: 30, weight: 82.5 }] }] };
  mocks.sync.mockResolvedValue({ ids: { '-3': 30 }, workouts: [saved] }); mocks.get.mockResolvedValue(saved);
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  await act(async () => { await syncOfflineTraining(71, true); });
  await waitFor(() => expect(screen.getAllByRole('button', { name: /^修改第/ })).toHaveLength(1));
  expect(screen.getByRole('button', { name: '修改第1组' }).textContent).toContain('82.5');
  expect(offlineRecoverySnapshot(71).operations).toEqual([]);
});

it.each([1, -1])('往日已结束训练id=%s最后pending组等待同步换号，保持编辑器且按实际正ID移除详情', async workoutId => {
  const stamp = new Date(Date.now() - 2 * 86400000).toISOString();
  const ex = { id: 7, name: '删除换号深蹲', category: '腿', equipment: '杠铃', isSystem: true, restSeconds: null, createdAt: stamp, updatedAt: stamp };
  const row = { id: -3, workoutExerciseId: 11, weight: 80, reps: 8, setNumber: 1, completedAt: stamp };
  const w = { id: workoutId, startedAt: stamp, finishedAt: stamp, exercises: [{ id: 11, workoutId, exerciseId: 7, exercise: ex, order: 1, sets: [row] }] };
  mocks.storage.set('js_training_offline_v1:71', JSON.stringify({ workouts: [w], exercises: [ex], operations: [{ kind: 'set', localId: -3, entryId: 11, weight: 80, reps: 8, completedAt: stamp, supplement: true }], ids: {}, batch: null }));
  await loadOfflineTraining(71); Object.defineProperty(navigator, 'onLine', { configurable: true, value: true }); useOfflineStatus.setState({ online: true });
  let syncDone!: (result: unknown) => void, deleteDone!: () => void;
  mocks.sync.mockImplementationOnce(() => new Promise(done => { syncDone = done; }));
  mocks.remove.mockImplementationOnce(() => new Promise<void>(done => { deleteDone = done; }));
  const syncing = syncOfflineTraining(71, true); await waitFor(() => expect(syncDone).toBeTypeOf('function'));
  const saved = { ...w, id: 1, exercises: [{ ...w.exercises[0], workoutId: 1, sets: [{ ...row, id: 30 }] }] }; mocks.get.mockImplementation(() => new Promise(() => {}));
  render(<MemoryRouter initialEntries={[`/history/${workoutId}`]}><Routes><Route path="/history/:workoutId" element={<HistoryPage />} /></Routes></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: '修改第1组' })); fireEvent.click(screen.getByRole('button', { name: '删除这一组' })); fireEvent.click(screen.getByRole('button', { name: '删除', exact: true }));
  await act(async () => { syncDone({ ids: { '-3': 30, ...(workoutId < 0 ? { '-1': 1 } : {}) }, workouts: [saved] }); await syncing; });
  await waitFor(() => expect(deleteDone).toBeTypeOf('function')); expect(screen.getByRole('dialog', { name: '删除换号深蹲 · 第 1 组' })).toBeTruthy();
  await act(async () => deleteDone());
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(mocks.remove).toHaveBeenCalledWith(30, expect.objectContaining({ workoutId: 1 }));
  expect(screen.queryByRole('button', { name: '修改第1组' })).toBeNull();
});

it.each(['保存', '删除'])('先修改已同步组，再同步另一本机组后GET挂起，%s换号组不复活旧行', async action => {
  const stamp = new Date(Date.now() - 2 * 86400000).toISOString();
  const ex = { id: 7, name: '双组换号回归', category: '腿', equipment: '杠铃', isSystem: true, restSeconds: null, createdAt: stamp, updatedAt: stamp };
  const row = { id: 21, workoutExerciseId: 11, weight: 80, reps: 8, setNumber: 1, completedAt: stamp };
  const w = { id: 1, startedAt: stamp, finishedAt: stamp, exercises: [{ id: 11, workoutId: 1, exerciseId: 7, exercise: ex, order: 1, sets: [row, { ...row, id: -3, setNumber: 2 }] }] };
  mocks.storage.set('js_training_offline_v1:71', JSON.stringify({ workouts: [w], exercises: [ex], operations: [{ kind: 'set', localId: -3, entryId: 11, weight: 80, reps: 8, completedAt: stamp, supplement: true }], ids: {}, batch: null }));
  await loadOfflineTraining(71); useOfflineStatus.setState({ online: true });
  render(<MemoryRouter initialEntries={['/history/1']}><Routes><Route path="/history/:workoutId" element={<HistoryPage />} /></Routes></MemoryRouter>);
  mocks.update.mockResolvedValueOnce({ ...row, weight: 82.5 });
  fireEvent.click(await screen.findByRole('button', { name: '修改第1组' })); fireEvent.change(screen.getByLabelText('修改重量'), { target: { value: '82.5' } }); fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const saved = { ...w, exercises: [{ ...w.exercises[0], sets: [{ ...row, weight: 82.5 }, { ...row, id: 30, setNumber: 2 }] }] };
  mocks.get.mockImplementation(() => new Promise(() => {})); mocks.sync.mockResolvedValue({ ids: { '-3': 30 }, workouts: [saved] });
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true }); await act(async () => { await syncOfflineTraining(71, true); });
  fireEvent.click(screen.getByRole('button', { name: '修改第2组' }));
  if (action === '删除') { mocks.remove.mockResolvedValue(undefined); fireEvent.click(screen.getByRole('button', { name: '删除这一组' })); fireEvent.click(screen.getByRole('button', { name: '删除', exact: true })); }
  else { mocks.update.mockResolvedValue({ ...row, id: 30, weight: 85, setNumber: 2 }); fireEvent.change(screen.getByLabelText('修改重量'), { target: { value: '85' } }); fireEvent.click(screen.getByRole('button', { name: '保存修改' })); }
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getAllByRole('button', { name: /^修改第/ })).toHaveLength(action === '删除' ? 1 : 2);
  if (action === '保存') expect(screen.getByRole('button', { name: '修改第2组' }).textContent).toContain('85');
});

it('往日全负ID训练最后批次确认后GET挂起，保存等待命令仍换号并只显示一组', async () => {
  const stamp = new Date(Date.now() - 2 * 86400000).toISOString();
  const ex = { id: 7, name: '等待保存回归', category: '腿', equipment: '杠铃', isSystem: true, restSeconds: null, createdAt: stamp, updatedAt: stamp };
  const row = { id: -3, workoutExerciseId: -2, weight: 80, reps: 8, setNumber: 1, completedAt: stamp };
  const w = { id: -1, startedAt: stamp, finishedAt: stamp, exercises: [{ id: -2, workoutId: -1, exerciseId: 7, exercise: ex, order: 1, sets: [row] }] };
  const operations = [{ kind: 'workout', localId: -1, startedAt: stamp }, { kind: 'exercise', localId: -2, workoutId: -1, exerciseId: 7 },
    { kind: 'set', localId: -3, entryId: -2, weight: 80, reps: 8, completedAt: stamp, supplement: false }, { kind: 'finish', workoutId: -1, finishedAt: stamp }];
  mocks.storage.set('js_training_offline_v1:71', JSON.stringify({ workouts: [w], exercises: [ex], operations, ids: {}, batch: null }));
  await loadOfflineTraining(71); Object.defineProperty(navigator, 'onLine', { configurable: true, value: true }); useOfflineStatus.setState({ online: true });
  let done!: (value: unknown) => void; mocks.sync.mockImplementationOnce(() => new Promise(resolve => { done = resolve; }));
  const pending = syncOfflineTraining(71, true); await waitFor(() => expect(done).toBeTypeOf('function'));
  mocks.get.mockImplementation(() => new Promise(() => {})); mocks.update.mockResolvedValue({ ...row, id: 30, workoutExerciseId: 11, weight: 82.5 });
  render(<MemoryRouter initialEntries={['/history/-1']}><Routes><Route path="/history/:workoutId" element={<HistoryPage />} /></Routes></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: '修改第1组' })); fireEvent.change(screen.getByLabelText('修改重量'), { target: { value: '82.5' } }); fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  const saved = { ...w, id: 1, exercises: [{ ...w.exercises[0], id: 11, workoutId: 1, sets: [{ ...row, id: 30, workoutExerciseId: 11 }] }] };
  await act(async () => { done({ ids: { '-1': 1, '-2': 11, '-3': 30 }, workouts: [saved] }); await pending; });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(mocks.update).toHaveBeenCalledWith(30, expect.objectContaining({ weight: 82.5, reps: 8, recordType: 'reps' }), expect.objectContaining({ workoutId: 1 }));
  expect(screen.getAllByRole('button', { name: /^修改第/ })).toHaveLength(1); expect(screen.getByRole('button', { name: '修改第1组' }).textContent).toContain('82.5');
});

it('往日正ID训练最后未发送补记组删除后，GET挂起也不留下ghost row', async () => {
  const stamp = new Date(Date.now() - 2 * 86400000).toISOString();
  const ex = { id: 7, name: '本机删除回归', category: '腿', equipment: '杠铃', isSystem: true, restSeconds: null, createdAt: stamp, updatedAt: stamp };
  const row = { id: -3, workoutExerciseId: 11, weight: 80, reps: 8, setNumber: 1, completedAt: stamp };
  const w = { id: 1, startedAt: stamp, finishedAt: stamp, exercises: [{ id: 11, workoutId: 1, exerciseId: 7, exercise: ex, order: 1, sets: [row] }] };
  mocks.storage.set('js_training_offline_v1:71', JSON.stringify({ workouts: [w], exercises: [ex], operations: [{ kind: 'set', localId: -3, entryId: 11, weight: 80, reps: 8, completedAt: stamp, supplement: true }], ids: {}, batch: null }));
  await loadOfflineTraining(71); mocks.get.mockImplementation(() => new Promise(() => {}));
  render(<MemoryRouter initialEntries={['/history/1']}><Routes><Route path="/history/:workoutId" element={<HistoryPage />} /></Routes></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: '修改第1组' })); fireEvent.click(screen.getByRole('button', { name: '删除这一组' })); fireEvent.click(screen.getByRole('button', { name: '删除', exact: true }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByRole('button', { name: '修改第1组' })).toBeNull(); expect(offlineRecoverySnapshot(71).operations).toEqual([]);
  expect(mocks.remove).not.toHaveBeenCalled();
});
