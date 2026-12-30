// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import StatsPage from '../src/pages/StatsPage';

const chart = vi.hoisted(() => ({ setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn() }));
const init = vi.hoisted(() => vi.fn(() => chart));
vi.mock('echarts/core', () => ({ use: vi.fn(), init }));
vi.mock('../src/stores/auth', () => ({ useAuthStore: (selector: (s: unknown) => unknown) => selector({ user: { id: 72 } }) }));
vi.mock('../src/api', () => ({
  apiTrainingOverview: async () => ({ updatedAt: Date.now(), data: { fromDate: '2026-01-01', toDate: '2026-01-31', totals: { trainingDays: 0, workoutCount: 0, setCount: 0, volume: 0 }, days: [], categories: [] } }),
  apiListExercises: async () => [{ id: 1, name: '深蹲', category: '腿' }],
  apiTrainedExercises: async () => [{ exerciseId: 1 }],
  apiExerciseStats: async () => ({ exercise: { id: 1 }, metric: {
    maxWeight: [{ date: '2026-01-01', value: 80, workouts: [{ id: 1, startedAt: '2026-01-01T00:00:00Z' }] }],
    maxReps: [{ date: '2026-01-01', value: 10, workouts: [{ id: 1, startedAt: '2026-01-01T00:00:00Z' }] }, { date: '2026-01-03', value: 12, workouts: [{ id: 1, startedAt: '2026-01-01T00:00:00Z' }] }],
    volume: [{ date: '2026-01-01', value: 800, workouts: [{ id: 1, startedAt: '2026-01-01T00:00:00Z' }] }],
  } }),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });
it('指标变化仅 setOption 更新；observer/init 每次挂载一次，卸载清理仍执行', async () => {
  const observe = vi.fn(), disconnect = vi.fn();
  let resize!: () => void;
  const observer = vi.fn(function (callback: () => void) { resize = callback; return { observe, disconnect }; });
  vi.stubGlobal('ResizeObserver', observer);
  const view = render(<MemoryRouter><StatsPage /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: '动作趋势', exact: true }));
  await screen.findByRole('img', {}, { timeout: 10000 });
  await waitFor(() => expect(chart.setOption).toHaveBeenCalledTimes(1));
  expect(init).toHaveBeenCalledTimes(1);
  expect(observer).toHaveBeenCalledTimes(1);
  expect(observe).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '统计说明' }));
  expect(screen.getByRole('dialog', { name: '统计说明' }).textContent).toContain('最高重量与最多次数分别统计');
  expect(chart.setOption).toHaveBeenCalledTimes(1); expect(init).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '关闭', exact: true }));
  fireEvent.click(screen.getByRole('button', { name: '单组次数' }));
  expect(chart.setOption).toHaveBeenCalledTimes(2);
  const [options, merge] = chart.setOption.mock.calls.at(-1)!;
  expect(options.series[0].data.map((row: number[]) => row[1])).toEqual([10, 12]);
  expect(options.tooltip.formatter([{ dataIndex: 1 }])).toBe('2026-01-03<br/>12 次');
  expect(options.xAxis.min).toBeUndefined();
  expect(options.yAxis.minInterval).toBe(1);
  expect(merge).toEqual({ notMerge: true });
  fireEvent.click(screen.getByRole('button', { name: '每日容量' }));
  expect(chart.setOption).toHaveBeenCalledTimes(3);
  expect(init).toHaveBeenCalledTimes(1);
  expect(chart.dispose).not.toHaveBeenCalled();
  resize(); expect(chart.resize).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(disconnect).toHaveBeenCalledTimes(1);
  expect(chart.dispose).toHaveBeenCalledTimes(1);
});
