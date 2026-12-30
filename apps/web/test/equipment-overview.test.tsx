// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import type { ExerciseDTO, TrainingOverviewDTO } from '@jiansheng/shared';
import ExercisePicker from '../src/components/ExercisePicker';
import StatsOverview from '../src/components/StatsOverview';
import OverviewCalendar from '../src/components/OverviewCalendar';
import { cachedOverview, rememberOverview } from '../src/lib/statistics-cache';

const overview = vi.hoisted(() => vi.fn());
const records = vi.hoisted(() => vi.fn());
const offline = vi.hoisted(() => ({ pending: 0 }));
vi.mock('../src/api', () => ({ apiTrainingOverview: overview, apiExerciseRecords: records }));
vi.mock('../src/stores/auth', () => ({ useAuthStore: (select: (value: unknown) => unknown) => select({ user: { id: 9 } }) }));
vi.mock('../src/lib/offline-training', () => ({ useOfflineStatus: (select: (value: unknown) => unknown) => select(offline) }));
const data: TrainingOverviewDTO = { statisticsVersion: 2, fromDate: '2026-09-09', toDate: '2026-10-09', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  totals: { trainingDays: 1, workoutCount: 1, setCount: 4, volume: 1200 }, days: [{ date: '2026-10-08', workoutCount: 1, setCount: 4, volume: 1200 }],
  categories: [{ category: '胸', setCount: 4, volume: 1200 }] };
beforeEach(() => { localStorage.clear(); offline.pending = 0; overview.mockReset().mockResolvedValue({ updatedAt: Date.now(), data }); records.mockReset().mockResolvedValue({ records: [], nextCursor: null }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('部位、器械与练过范围共同生效；嵌套筛选关闭后仍保留原动作选择器', () => {
  const exercises = [{ id: 1, name: '哑铃卧推', category: '胸', equipment: '哑铃' }, { id: 2, name: '杠铃卧推', category: '胸', equipment: '杠铃' }, { id: 3, name: '哑铃弯举', category: '肱二头', equipment: '哑铃' }] as ExerciseDTO[];
  const select = vi.fn(); render(<ExercisePicker open exercises={exercises} trainedIds={[1,2]} onSelect={select} onClose={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: '器械筛选：全部' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: '选择器械' })).getByRole('button', { name: '哑铃', exact: true }));
  expect(screen.queryByRole('dialog', { name: '选择器械' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /胸.*1 个动作/ }));
  expect(screen.queryByRole('button', { name: /杠铃卧推/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /哑铃卧推/ })); expect(select).toHaveBeenCalledWith(exercises[0]);
  fireEvent.click(screen.getByRole('button', { name: '全部动作' }));
  fireEvent.change(screen.getByLabelText('搜索动作'), { target: { value: '弯举' } });
  expect(screen.getByRole('button', { name: /哑铃弯举/ })).toBeTruthy();
});
it('休息设置复用选择器不增加器械筛选', () => {
  render(<ExercisePicker open exercises={[]} purpose="rest" onSelect={() => {}} onClose={() => {}} />);
  expect(screen.queryByRole('button', { name: /器械筛选/ })).toBeNull();
});
it('概览一次读取、切换部位指标零读取，纪录仅在展开时读取', async () => {
  render(<MemoryRouter><StatsOverview onExercise={() => {}} /></MemoryRouter>);
  await screen.findByLabelText('训练概览数字'); expect(overview).toHaveBeenCalledTimes(1); expect(records).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '容量', exact: true })); expect(overview).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '统计说明' }));
  expect(screen.getByRole('dialog', { name: '统计说明' }).textContent).toContain('按记录完成日统计');
  expect(overview).toHaveBeenCalledTimes(1); expect(records).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '关闭', exact: true }));
  fireEvent.click(screen.getByRole('button', { name: '动作纪录' }));
  await waitFor(() => expect(records).toHaveBeenCalledTimes(1));
  expect(screen.getByRole('button', { name: '2026-10-08 · 4 组' })).toBeTruthy();
});
it('离线显示本人同范围快照和读取时间，其他账号与时区没有结果', async () => {
  rememberOverview(9,30,data); overview.mockRejectedValue(new Error('offline'));
  expect(cachedOverview(10,30,data.timeZone)).toBeNull(); expect(cachedOverview(9,30,'different')).toBeNull();
  render(<MemoryRouter><StatsOverview onExercise={() => {}} /></MemoryRouter>);
  await screen.findByRole('alert'); expect(screen.getByLabelText('训练概览数字')).toBeTruthy(); expect(screen.getByRole('alert').textContent).toContain('暂显示上次读取结果');
  fireEvent.click(screen.getByRole('button', { name: '统计说明' }));
  expect(screen.getByRole('dialog', { name: '统计说明' }).textContent).toContain('最后读取：');
});
it('旧统计快照不冒充新口径，不改原键或训练记录', () => {
  localStorage.setItem('js_statistics_overview_v1:9', JSON.stringify({ ['30:' + data.timeZone]: { updatedAt: Date.now(), data: { ...data, statisticsVersion: undefined } } }));
  expect(cachedOverview(9,30,data.timeZone)).toBeNull();
});
it('有本机待上传组时直接显示云端未包含提示，不隐藏到说明弹层', async () => {
  offline.pending = 2;
  render(<MemoryRouter><StatsOverview onExercise={() => {}} /></MemoryRouter>);
  await screen.findByLabelText('训练概览数字');
  expect(screen.getByRole('status').textContent).toContain('有未上传记录，统计暂未包含');
  expect(screen.queryByRole('dialog')).toBeNull();
});
it('全年日历在本机翻页，界面展示至多8周，不触发新查询', async () => {
  overview.mockImplementation((_user, days) => Promise.resolve({ updatedAt: Date.now(), data: days === 365 ? { ...data, fromDate: '2025-10-09' } : data }));
  render(<MemoryRouter><StatsOverview onExercise={() => {}} /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('更多概览时间范围'), { target: { value: '365' } });
  await screen.findByLabelText('训练概览数字');
  expect(screen.getAllByRole('button', { name: /\d{4}-\d{2}-\d{2} ·/ }).length).toBeLessThanOrEqual(56);
  fireEvent.click(screen.getByRole('button', { name: '更早的训练日历' })); expect(overview).toHaveBeenCalledTimes(2);
});

it('部位条形使用总量占比而非最大部位，容量为零时不显示 NaN', async () => {
  overview.mockResolvedValue({ updatedAt: Date.now(), data: { ...data,
    totals: { ...data.totals, setCount: 341, volume: 0 },
    categories: [{ category: '腿', setCount: 143, volume: 0 }, { category: '背', setCount: 198, volume: 0 }] } });
  render(<MemoryRouter><StatsOverview onExercise={() => {}} /></MemoryRouter>);
  const bar = await screen.findByRole('img', { name: '腿占比 42%' });
  expect(Number.parseFloat(bar.style.width)).toBeCloseTo(143 / 341 * 100);
  fireEvent.click(screen.getByRole('button', { name: '容量', exact: true }));
  expect(screen.queryByRole('img', { name: '腿占比 0%' })).toBeNull();
  expect(screen.getByText('本区间没有重量容量。')).toBeTruthy();
  expect(overview).toHaveBeenCalledTimes(1);
});

it('30天日期网格覆盖跨月所有日期，点击仍进入对应历史', () => {
  function Path() { return <p data-testid="path">{useLocation().pathname}{useLocation().search}</p>; }
  render(<MemoryRouter><OverviewCalendar data={data} /><Path /></MemoryRouter>);
  expect(screen.getAllByRole('button', { name: /\d{4}-\d{2}-\d{2} ·/ })).toHaveLength(30);
  expect(screen.getByRole('button', { name: '2026-10-01 · 0 组' }).textContent).toBe('10/1');
  expect(screen.queryByRole('button', { name: '更早的训练日历' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '2026-10-08 · 4 组' }));
  expect(screen.getByTestId('path').textContent).toBe('/history?date=2026-10-08');
});

it('7天直接显示七个连续日期并标出今天，不跨周补出额外日期', () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-09T02:00:00Z'));
  render(<MemoryRouter><OverviewCalendar data={{ ...data, fromDate: '2026-10-03', toDate: '2026-10-10' }} /></MemoryRouter>);
  expect(screen.getAllByRole('button', { name: /\d{4}-\d{2}-\d{2} ·/ })).toHaveLength(7);
  expect(screen.getByRole('button', { name: '2026-10-09 · 0 组' }).getAttribute('aria-current')).toBe('date');
});

it('长范围刷新保留当前页，切换范围立即回到最新页，闰日不遗漏', () => {
  const year = { ...data, fromDate: '2023-03-01', toDate: '2024-03-01', days: [] };
  const view = render(<MemoryRouter><OverviewCalendar data={year} /></MemoryRouter>);
  expect(screen.getByRole('button', { name: '2024-02-29 · 0 组' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '更早的训练日历' }));
  const older = screen.getAllByRole('button', { name: /\d{4}-\d{2}-\d{2} ·/ })[0]!.getAttribute('aria-label');
  view.rerender(<MemoryRouter><OverviewCalendar data={{ ...year, totals: { ...year.totals, setCount: 5 } }} /></MemoryRouter>);
  expect(screen.getAllByRole('button', { name: /\d{4}-\d{2}-\d{2} ·/ })[0]!.getAttribute('aria-label')).toBe(older);
  view.rerender(<MemoryRouter><OverviewCalendar data={{ ...year, fromDate: '2023-12-02' }} /></MemoryRouter>);
  expect(screen.getByRole('button', { name: '2024-02-29 · 0 组' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '更新的训练日历' }).getAttribute('disabled')).toBe('');
});

it('热力图点选先在当前页显示日期和组数，再明确跳历史，不增加读取', () => {
  function Path() { return <p data-testid="path">{useLocation().pathname}{useLocation().search}</p>; }
  render(<MemoryRouter><OverviewCalendar data={{ ...data, fromDate: '2026-07-10' }} /><Path /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: '2026-10-08 · 4 组' }));
  expect(screen.getByTestId('path').textContent).toBe('/');
  expect(screen.getByRole('status').textContent).toContain('2026-10-08 · 4 组');
  fireEvent.click(screen.getByRole('button', { name: '查看当天记录 →' }));
  expect(screen.getByTestId('path').textContent).toBe('/history?date=2026-10-08');
  expect(overview).not.toHaveBeenCalled();
});
it('长范围逐页覆盖每一天且没有重复，补齐星期的范围外日期不能点击', () => {
  const year = { ...data, fromDate: '2025-10-09', toDate: '2026-10-09', days: [] };
  const view = render(<MemoryRouter><OverviewCalendar data={year} /></MemoryRouter>);
  const seen = new Set<string>();
  for (let page = 0; page < 8; page++) {
    for (const button of screen.getAllByRole('button', { name: /\d{4}-\d{2}-\d{2} ·/ })) {
      const date = button.getAttribute('aria-label')!.slice(0, 10);
      expect(seen.has(date)).toBe(false); seen.add(date);
    }
    const older = screen.getByRole('button', { name: '更早的训练日历' });
    if (older.hasAttribute('disabled')) break;
    fireEvent.click(older);
  }
  expect(seen.size).toBe(365);
  expect(seen.has('2025-10-09')).toBe(true); expect(seen.has('2026-10-08')).toBe(true);
  expect(view.container.querySelectorAll('.stats-calendar-cell[data-outside]:not(:disabled)')).toHaveLength(0);
});
