// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { StrictMode, useState } from 'react';
const mocks = vi.hoisted(() => ({ list: vi.fn(), update: vi.fn(), create: vi.fn(), remove: vi.fn(), updateMe: vi.fn(), cached: [] as any[], removeSet: vi.fn(), updateSet: vi.fn() }));
vi.mock('../src/api', () => ({ apiListExercises: mocks.list, apiTrainedExercises: async () => [], apiCreateExercise: mocks.create, apiUpdateExercise: mocks.update, apiDeleteExercise: mocks.remove, apiUpdateMe: mocks.updateMe }));
vi.mock('../src/api/client', () => ({ apiErrorMessage: (e: Error) => e.message, isNetworkFailure: () => false }));
vi.mock('../src/stores/auth', async () => { const { create } = await import('zustand'); return { useAuthStore: create(() => ({ user: { id: 71, defaultRestSeconds: 90 } })) }; });
vi.mock('../src/stores/timer', async () => { const { create } = await import('zustand'); return { useTimerStore: create(() => ({ setDefault: vi.fn() })) }; });
vi.mock('../src/stores/workout', () => ({ useWorkoutStore: { getState: () => ({ removeSet: mocks.removeSet, updateSet: mocks.updateSet }) } }));
vi.mock('../src/lib/offline-training', async () => { const { create } = await import('zustand'); return { cachedExercises: () => mocks.cached, resolveTrainingId: (_user: number, id: number) => id, useOfflineStatus: create(() => ({ online: true, remap: {} })) }; });
vi.mock('../src/lib/platform', () => ({ isNative: () => false, rememberUser: vi.fn() }));
vi.mock('../src/lib/weight-step', () => ({ resolveWeightStep: () => 2.5 }));
import ExercisesPage from '../src/pages/ExercisesPage';
import RestSettingsPage from '../src/pages/RestSettingsPage';
import TrainingSetEditor from '../src/components/TrainingSetEditor';
import ExercisePicker from '../src/components/ExercisePicker';
import { advanceSession } from '../src/lib/session-boundary';
import { useAuthStore } from '../src/stores/auth';
const exercise = { id: 7, name: '自定义深蹲', category: '腿', equipment: '其他', restSeconds: 90, isSystem: false, createdAt: '2026-01-01Z', updatedAt: '2026-01-01Z' };
function deferred<T>() { let resolve!: (x: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { resolve, promise }; }
beforeEach(() => { vi.resetAllMocks(); advanceSession(); localStorage.clear(); mocks.cached = []; useAuthStore.setState({ user: { id: 71, defaultRestSeconds: 90 } } as any); mocks.list.mockResolvedValue([exercise]); mocks.updateMe.mockImplementation(async input => ({ id: 71, ...input })); });
afterEach(() => { cleanup(); advanceSession(); });

it('动作保存锁定所有输入及退出，成功后只提交原草稿一次', async () => {
  const saving = deferred<any>(); mocks.update.mockReturnValue(saving.promise);
  render(<MemoryRouter><ExercisesPage /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: '我的动作' })); fireEvent.click(await screen.findByRole('button', { name: '编辑', exact: true }));
  const name = screen.getByLabelText('动作名称') as HTMLInputElement;
  fireEvent.change(name, { target: { value: '第一稿' } }); fireEvent.click(screen.getByRole('button', { name: '保存', exact: true }));
  await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
  expect(name.disabled).toBe(true); expect((screen.getByRole('button', { name: '取消' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('combobox', { name: '器械' }) as HTMLSelectElement).disabled).toBe(true);
  fireEvent.keyDown(document, { key: 'Escape' }); expect(screen.getByRole('dialog')).toBeTruthy();
  await act(async () => saving.resolve({ ...exercise, name: '第一稿' })); expect(screen.queryByRole('dialog')).toBeNull(); expect(screen.getByText('第一稿')).toBeTruthy();
});
it('取消新建保留草稿；编辑不改内容不请求，两个草稿互不覆盖', async () => {
  render(<MemoryRouter><ExercisesPage /></MemoryRouter>);
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name, exact: true }));
  click('新建');
  fireEvent.change(screen.getByLabelText('动作名称'), { target: { value: '保留草稿' } });
  fireEvent.change(screen.getByLabelText('记录方式'), { target: { value: 'cardio' } });
  click('取消'); click('我的动作');
  fireEvent.click(await screen.findByRole('button', { name: '编辑', exact: true }));
  click('保存'); expect(mocks.update).not.toHaveBeenCalled();
  click('新建');
  expect(screen.getByLabelText('动作名称')).toHaveProperty('value', '保留草稿');
  expect(screen.getByLabelText('运动类型')).toHaveProperty('value', 'running');
  mocks.create.mockResolvedValue({ ...exercise, id: 8 }); click('创建');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ name: '保留草稿', loadType: 'none', trainingPurpose: 'cardio' }));
  expect(mocks.create.mock.calls[0]![0]).not.toHaveProperty('id');
});
it('嵌套器械弹层一起卸载恢复初始背景与滚动，单层退出仍锁背景', () => {
  const props = { exercises: [], onSelect: vi.fn(), onClose: vi.fn() };
  const original = document.body.style.overflow;
  const view = render(<StrictMode><ExercisePicker open {...props} /></StrictMode>); const baseline = false;
  fireEvent.click(screen.getByRole('button', { name: '器械筛选：全部' })); expect(screen.getAllByRole('dialog')).toHaveLength(2);
  view.rerender(<StrictMode><ExercisePicker open={false} {...props} /></StrictMode>);
  expect(screen.queryByRole('dialog')).toBeNull(); expect(document.body.style.overflow).toBe(original); expect(!!view.container.inert).toBe(baseline);
});
it('只关内层时仍锁定背景，最终恢复原本inert与overflow', () => {
  const existing = document.createElement('aside'); existing.inert = true; document.body.appendChild(existing);
  const before = document.body.style.overflow; document.body.style.overflow = 'clip';
  const view = render(<ExercisePicker open exercises={[]} onSelect={vi.fn()} onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: '器械筛选：全部' })); fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  expect(screen.getAllByRole('dialog')).toHaveLength(1); expect(view.container.inert).toBe(true); expect(existing.inert).toBe(true);
  view.unmount(); expect(document.body.style.overflow).toBe('clip'); expect(existing.inert).toBe(true);
  existing.remove(); document.body.style.overflow = before;
});
it('慢目录不覆盖正在输入的动作休息草稿', async () => {
  mocks.cached = [exercise]; const listing = deferred<any[]>(); mocks.list.mockReturnValue(listing.promise);
  render(<MemoryRouter><RestSettingsPage /></MemoryRouter>);
  const input = await screen.findByLabelText('自定义深蹲 休息秒数') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '135' } }); await act(async () => listing.resolve([exercise]));
  expect(input.value).toBe('135'); expect(mocks.update).not.toHaveBeenCalled();
});
it('资料续期更新未编辑默认值，但保留已编辑默认草稿', async () => {
  render(<MemoryRouter><RestSettingsPage /></MemoryRouter>);
  const input = screen.getByLabelText('默认休息秒数') as HTMLInputElement;
  await act(async () => useAuthStore.setState({ user: { id: 71, defaultRestSeconds: 120 } } as any));
  expect(input.value).toBe('120'); fireEvent.click(screen.getByRole('button', { name: '保存默认' })); expect(mocks.updateMe).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: '135' } });
  await act(async () => useAuthStore.setState({ user: { id: 71, defaultRestSeconds: 180 } } as any)); expect(input.value).toBe('135');
});
it('动作旧回执保持最新pending基线，无修改失焦不重发旧值', async () => {
  const first = deferred<any>(), second = deferred<any>(); mocks.update.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  render(<MemoryRouter><RestSettingsPage /></MemoryRouter>);
  const input = await screen.findByLabelText('自定义深蹲 休息秒数') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '120' } }); fireEvent.blur(input);
  await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
  fireEvent.change(input, { target: { value: '180' } }); fireEvent.blur(input);
  await act(async () => first.resolve({ ...exercise, restSeconds: 120 }));
  await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(2)); expect(input.value).toBe('180');
  fireEvent.focus(input); fireEvent.blur(input); expect(mocks.update).toHaveBeenCalledTimes(2);
  await act(async () => second.resolve({ ...exercise, restSeconds: 180 })); expect(input.value).toBe('180');
});
it('删除期间取消和编辑禁用；路由卸载后旧成功不关闭另一组', async () => {
  const deletion = deferred<void>(); mocks.removeSet.mockReturnValue(deletion.promise);
  const selection = (n: number) => ({ row: { id: n, workoutExerciseId: 10, weight: 20, reps: 8, setNumber: n, completedAt: '2026-01-01Z' }, workoutId: 1, exerciseId: 7, name: `动作${n}`, index: 0, weights: [20] });
  function Harness() { const [selected, setSelected] = useState(1); return <><button onClick={() => setSelected(2)}>打开另一组</button><TrainingSetEditor key={selected} userId={71} selection={selection(selected)} onClose={() => setSelected(0)} /></>; }
  render(<Harness />); fireEvent.click(screen.getByRole('button', { name: '删除这一组' })); fireEvent.click(screen.getByRole('button', { name: '删除', exact: true }));
  await waitFor(() => expect(mocks.removeSet).toHaveBeenCalledTimes(1));
  expect((screen.getByRole('button', { name: '取消' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '打开另一组' })); const input = screen.getByLabelText('修改重量') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '47.5' } }); await act(async () => deletion.resolve());
  expect(screen.getByRole('dialog', { name: '动作2 · 第 1 组' })).toBeTruthy(); expect(input.value).toBe('47.5');
});
