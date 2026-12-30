// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ExerciseDTO, TrainingDayScheduleDTO, WorkoutSummaryDTO } from '@jiansheng/shared';
import ExercisePicker from '../src/components/ExercisePicker';
import HistoryBrowser from '../src/components/HistoryBrowser';
import { http } from '../src/api/client';
import { advanceSession } from '../src/lib/session-boundary';
import { peekRead } from '../src/api/read-cache';

vi.mock('../src/lib/platform', () => ({ isNative: () => false }));
vi.mock('../src/stores/auth', () => ({ useAuthStore: (selector: (s: unknown) => unknown) => selector({ user: { id: 71 } }) }));

const stamp = '2026-01-01T00:00:00Z';
const exercises = [
  { id: 1, name: '卧推', category: '胸' },
  { id: 2, name: '深蹲', category: '腿' },
  { id: 3, name: '蝴蝶机夹胸', category: '胸', aliases: ['器械飞鸟', '夹胸机'] },
].map(e => ({ ...e, isSystem: true, restSeconds: null, createdAt: stamp, updatedAt: stamp })) as ExerciseDTO[];
const schedule = (date: string, typeName: string): TrainingDayScheduleDTO => ({ id: 1, date, typeName, dayTypeId: 1, kind: 'training', color: '#ea580c', plan: '', notes: '', createdAt: stamp, updatedAt: stamp });
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
beforeEach(() => { advanceSession(); localStorage.clear(); });
afterEach(() => { cleanup(); advanceSession(); vi.restoreAllMocks(); });

describe('动作选择组件跨部位搜索', () => {
  it('有历史默认练过，无历史直接展示全部，最近练过控件已移除', () => {
    const view = render(<ExercisePicker open exercises={exercises} trainedIds={[1]} onSelect={() => {}} onClose={() => {}} />);
    expect(screen.getByRole('button', { name: '有训练记录' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText('最近练过')).toBeNull();
    // 有记录模式只列出有动作的部位，不展示一排 0 个动作。
    expect(screen.getByRole('button', { name: /^胸/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^腿/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '全部动作' }));
    expect(screen.getByRole('button', { name: /^腿/ })).toBeTruthy();
    view.rerender(<ExercisePicker open={false} exercises={exercises} trainedIds={[]} onSelect={() => {}} onClose={() => {}} />);
    view.rerender(<ExercisePicker open exercises={exercises} trainedIds={[]} onSelect={() => {}} onClose={() => {}} />);
    expect(screen.getByRole('button', { name: '全部动作' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: /^胸/ })).toBeTruthy();
    expect(screen.queryByText('还没有训练记录')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '有训练记录' }));
    expect(screen.getByText('还没有训练记录')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^胸/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '查看全部动作 →' }));
    expect(screen.getByRole('button', { name: '全部动作' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: /^胸/ })).toBeTruthy();
  });
  it('选部位后非空搜索跨部位，清空恢复原部位，别名仍可匹配并可选择', () => {
    const select = vi.fn();
    render(<ExercisePicker open exercises={exercises} onSelect={select} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /胸/ }));
    const input = screen.getByRole('textbox', { name: '搜索动作' });
    expect(screen.queryByRole('button', { name: /深蹲/ })).toBeNull();
    fireEvent.change(input, { target: { value: ' 深蹲 ' } });
    fireEvent.click(screen.getByRole('button', { name: /深蹲/ }));
    expect(select).toHaveBeenCalledWith(exercises[1]);
    fireEvent.change(input, { target: { value: '   ' } });
    expect(screen.queryByRole('button', { name: /深蹲/ })).toBeNull();
    expect(screen.getByRole('button', { name: /卧推/ })).toBeTruthy();
    fireEvent.change(input, { target: { value: '夹胸机' } });
    expect(screen.getByRole('button', { name: /蝴蝶机夹胸/ })).toBeTruthy();
  });
  it('跨部位搜索保留练过筛选，切到全部动作后可找到未练动作', () => {
    render(<ExercisePicker open exercises={exercises} trainedIds={[1]} onSelect={() => {}} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /胸/ }));
    fireEvent.change(screen.getByRole('textbox', { name: '搜索动作' }), { target: { value: '深蹲' } });
    expect(screen.queryByRole('button', { name: /深蹲/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '全部动作' }));
    expect(screen.getByRole('button', { name: /深蹲/ })).toBeTruthy();
  });
});

describe('历史月份与安排响应乱序', () => {
  let saved: TrainingDayScheduleDTO[];
  let pending: ReturnType<typeof deferred<unknown>>;
  let writes: string[];
  beforeEach(() => {
    saved = []; writes = []; pending = deferred();
    http.defaults.adapter = async config => {
      let data: unknown;
      if (config.url === '/api/workouts/history') data = { workouts: [], latestStartedAt: null };
      else if (config.url === '/api/training-days/planning-context') data = { today: '2026-01-01', editableFrom: '2026-01-02', timeZone: 'Asia/Shanghai' };
      else if (config.url === '/api/training-days/types') data = { types: [{ id: 1, name: '练胸日', kind: 'training', color: '#ea580c', plan: '', notes: '', isActive: true, createdAt: stamp, updatedAt: stamp }] };
      else if (config.url === '/api/training-days/schedules') data = { schedules: saved.filter(row => row.date >= config.params.from && row.date < config.params.to) };
      else if (config.url?.startsWith('/api/training-days/schedules/')) {
        writes.push(config.url);
        data = await pending.promise;
        const date = config.url.split('/').at(-1)!;
        saved = config.method === 'delete' ? saved.filter(row => row.date !== date) : [...saved.filter(row => row.date !== date), (data as { schedule: TrainingDayScheduleDTO }).schedule];
      } else throw new Error(`Unexpected fixture API: ${config.method} ${config.url}`);
      return { data, status: 200, statusText: 'OK', headers: {}, config };
    };
  });
  async function openPlan() {
    render(<MemoryRouter><HistoryBrowser initialDate="2026-01-15" onOpen={() => {}} /></MemoryRouter>);
    await screen.findByText('已安排 0 天 · 有记录 0 天 · 共 0 次训练');
    const summary = screen.getByText('当天计划 · 未安排').closest('details')!;
    // jsdom 不模拟 summary 的原生折叠布局，显式触发 toggle 加载日类型。
    summary.open = true;
    fireEvent(summary, new Event('toggle'));
    await screen.findByRole('button', { name: '练胸日' });
  }
  async function month(value: string) {
    fireEvent.change(screen.getByLabelText('选择年月'), { target: { value } });
    await screen.findByText('已安排 0 天 · 有记录 0 天 · 共 0 次训练');
  }
  it('月历44px日期用已保存日类型底色替代短线，训练圆点和完整名称保留', async () => {
    const longName = '背部与肱二头力量训练日';
    saved = [schedule('2026-01-15', longName), { ...schedule('2026-01-17', '休息日'), id: 2, kind: 'rest', color: '#16a34a' }];
    const workouts: WorkoutSummaryDTO[] = [15, 16].map(day => ({ id: day, startedAt: `2026-01-${day}T12:00:00`, finishedAt: null,
      exerciseNames: [], exerciseSummaries: [], categories: [], exerciseCount: 0, setCount: 0 }));
    const adapter = http.defaults.adapter as (config: any) => Promise<any>;
    http.defaults.adapter = config => config.url === '/api/workouts/history'
      ? Promise.resolve({ data: { workouts, latestStartedAt: null }, status: 200, statusText: 'OK', headers: {}, config })
      : adapter(config);
    render(<MemoryRouter><HistoryBrowser initialDate="2026-01-15" onOpen={() => {}} /></MemoryRouter>);
    await screen.findByText('已安排 2 天 · 有记录 2 天 · 共 2 次训练');
    const planned = screen.getByRole('button', { name: `2026-01-15 ${longName} 有训练` });
    const trainingOnly = screen.getByRole('button', { name: '2026-01-16 有训练' });
    const rest = screen.getByRole('button', { name: '2026-01-17 休息日' });
    expect(planned.textContent).toBe('15');
    expect(planned.classList.contains('h-11')).toBe(true);
    expect(planned.getAttribute('title')).toBe(longName);
    expect(planned.getAttribute('aria-pressed')).toBe('true');
    const band = planned.querySelector<HTMLElement>('.calendar-plan-band')!;
    expect(band.getAttribute('aria-hidden')).toBe('true');
    expect(band.style.backgroundColor).toBe('rgb(234, 88, 12)');
    expect(planned.querySelector('span.bottom-1')).toBeNull();
    expect(planned.querySelector('span.bg-accent')).toBeTruthy();
    expect(planned.classList.contains('bg-accent')).toBe(false); // 描边选择不遮挡日类型底色。
    expect(trainingOnly.querySelector('.calendar-plan-band')).toBeNull();
    expect(trainingOnly.querySelector('span.bg-accent')).toBeTruthy();
    expect(rest.querySelector<HTMLElement>('.calendar-plan-band')!.style.backgroundColor).toBe('rgb(22, 163, 74)');
    expect(rest.querySelector('span.bg-transparent')).toBeTruthy();
    expect(screen.getByRole('button', { name: '2026-01-18' }).querySelector('.calendar-plan-band')).toBeNull();
    const legend = within(screen.getByLabelText('日历图例')).getByText(longName).parentElement!;
    expect(legend.querySelector<HTMLElement>('.calendar-plan-key')!.style.backgroundColor).toBe(band.style.backgroundColor);
    fireEvent.click(rest);
    expect(rest.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('当天计划 · 休息日')).toBeTruthy();
    expect(writes).toEqual([]);
  });
  it('ABC日类型颜色按实际相邻日期拼接，不区分循环来源，周界/空日断开', async () => {
    const first = { id: 9, name: '推拉腿循环' }, other = { id: 10, name: '恢复循环' };
    const colors = ['#3b82f6', '#8b5cf6', '#10b981'];
    saved = [1, 2, 4, 5, 6, 7, 8, 9, 31].map(day => ({ ...schedule(`2026-01-${String(day).padStart(2, '0')}`, `类型${(day - 1) % 3}`),
      color: colors[(day - 1) % 3]!, dayTypeId: day === 9 ? null : (day - 1) % 3 + 1,
      cyclePlan: day === 6 ? null : day === 7 ? other : first }));
    render(<MemoryRouter><HistoryBrowser initialDate="2026-01-05" onOpen={() => {}} /></MemoryRouter>);
    await screen.findByText('已安排 9 天 · 有记录 0 天 · 共 0 次训练');
    const cell = (day: number) => screen.getByRole('button', { name: new RegExp(`^2026-01-${String(day).padStart(2, '0')}( |$)`) });
    const band = (day: number) => cell(day).querySelector<HTMLElement>('.calendar-plan-band');
    expect(band(1)?.dataset.joinLeft).toBeUndefined(); expect(band(1)?.dataset.joinRight).toBe('true');
    expect(band(2)?.dataset.joinLeft).toBe('true'); expect(band(2)?.dataset.joinRight).toBeUndefined();
    expect(band(3)).toBeNull(); // 未安排，不补绘规则。
    expect(band(4)?.dataset.joinRight).toBeUndefined(); expect(band(5)?.dataset.joinLeft).toBeUndefined(); // 周日/一断行。
    expect(band(5)?.dataset.joinRight).toBe('true'); expect(band(6)?.dataset.joinLeft).toBe('true'); // 手动单日仍按类型拼接。
    expect(band(6)?.dataset.joinRight).toBe('true'); expect(band(7)?.dataset.joinLeft).toBe('true'); // 异源也拼接。
    expect(band(7)?.style.backgroundColor).not.toBe(band(8)?.style.backgroundColor);
    expect(band(8)?.dataset.joinRight).toBe('true'); expect(band(9)?.dataset.joinLeft).toBe('true'); // 无类型链接快照仍保留颜色。
    expect(band(31)?.dataset.joinRight).toBeUndefined(); expect(band(31)?.style.backgroundColor).toBe(band(1)?.style.backgroundColor);
    for (const [a, b] of [[1, 4], [2, 5], [4, 7], [5, 8], [6, 9]]) expect(band(a!)?.style.backgroundColor).toBe(band(b!)?.style.backgroundColor);
    expect(band(5)?.getAttribute('aria-hidden')).toBe('true');
    expect(cell(5).getAttribute('title')).toBe('类型1 · 循环计划：推拉腿循环');
    expect(cell(5).getAttribute('aria-label')).toContain('循环计划 推拉腿循环');
    expect(cell(5).getAttribute('aria-pressed')).toBe('true'); expect(cell(5).classList.contains('bg-accent')).toBe(false);
    expect(document.querySelector('span.bottom-1')).toBeNull();
    expect(screen.queryByLabelText('循环计划底色图例')).toBeNull();
    expect(screen.queryByText('循环底色')).toBeNull();
    fireEvent.click(cell(7)); expect(cell(7).getAttribute('aria-pressed')).toBe('true');
    const details = screen.getByText('当天计划 · 类型0').closest('details')!;
    details.open = true; fireEvent(details, new Event('toggle'));
    expect(screen.getByText('循环计划：恢复循环')).toBeTruthy();
    expect(writes).toEqual([]);
  });
  it('重量参考仅用于适用记录，纯计时有氧不冒充首次，0重量和已有参考仍保留', async () => {
    const pure = { id: 11, exerciseId: 1, name: '平板支撑', category: '核心', setCount: 2, maxWeight: null, previousMaxAverage: 30, durationSeconds: 80, cardioCount: 0 };
    const weights = { ...pure, id: 12, exerciseId: 2, name: '俯卧撑', maxWeight: 0, previousMaxAverage: null, durationSeconds: 0 };
    const old = { ...pure, id: 13, exerciseId: 3, name: '空动作有历史', setCount: 0, durationSeconds: 0, previousMaxAverage: 40 };
    const mixed = { ...pure, id: 14, exerciseId: 4, name: '混合记录', maxWeight: 20, cardioCount: 1 };
    const rows = [pure, weights, old, mixed].map((exercise, i) => ({ id: i + 1, startedAt: '2026-01-15T12:00:00', finishedAt: stamp, exerciseSummaries: [exercise], categories: [], exerciseCount: 1, setCount: exercise.setCount }));
    const adapter = http.defaults.adapter as (config: any) => Promise<any>;
    http.defaults.adapter = config => config.url === '/api/workouts/history' ? Promise.resolve({ data: { workouts: rows, latestStartedAt: null }, status: 200, statusText: 'OK', headers: {}, config }) : adapter(config);
    render(<MemoryRouter><HistoryBrowser initialDate="2026-01-15" onOpen={() => {}} /></MemoryRouter>);
    await screen.findByText('已安排 0 天 · 有记录 1 天 · 共 4 次训练');
    const article = (name: string) => screen.getAllByText(name, { exact: true })[0]!.closest('article')!;
    expect(article('平板支撑').querySelector('details')).toBeNull();
    expect(article('平板支撑').textContent).not.toContain('首次');
    expect(article('俯卧撑').textContent).toContain('无外部/附加重量');
    expect(article('俯卧撑').querySelector('details')).toBeTruthy();
    expect(article('空动作有历史').querySelector('details')!.textContent).toContain('40');
    expect(article('混合记录').textContent).toContain('最高 20 kg');
    expect(article('混合记录').textContent).toContain('1分20秒');
  });
  it('切换到无安排月份时清理旧月份图例和计数', async () => {
    saved = [{ ...schedule('2026-01-15', '一月专属计划'), cyclePlan: { id: 9, name: '一月循环' } }];
    render(<MemoryRouter><HistoryBrowser initialDate="2026-01-15" onOpen={() => {}} /></MemoryRouter>);
    await screen.findByText('已安排 1 天 · 有记录 0 天 · 共 0 次训练');
    await month('2026-02');
    expect(screen.queryByText('一月专属计划')).toBeNull();
    expect(screen.queryByText('一月循环')).toBeNull();
    expect(document.querySelector('.calendar-plan-band')).toBeNull();
  });
  it('日类型目录失败显示重试，不把失败当成空目录引导新建', async () => {
    const adapter = http.defaults.adapter as (config: any) => Promise<any>;
    let fail = true;
    http.defaults.adapter = async config => {
      if (config.url === '/api/training-days/types' && fail) throw Object.assign(new Error('目录暂时不可用'), { config });
      return adapter(config);
    };
    render(<MemoryRouter><HistoryBrowser initialDate="2026-01-15" onOpen={() => {}} /></MemoryRouter>);
    await screen.findByText('已安排 0 天 · 有记录 0 天 · 共 0 次训练');
    const details = screen.getByText('当天计划 · 未安排').closest('details')!;
    details.open = true; fireEvent(details, new Event('toggle'));
    await screen.findByText(/日类型读取失败/);
    expect(screen.queryByText('请先在“我的”中创建日类型')).toBeNull();
    fail = false; fireEvent.click(screen.getByRole('button', { name: '重试读取日类型' }));
    expect(await screen.findByRole('button', { name: '练胸日' })).toBeTruthy();
  });
  it('超期单日安排必须先读取当前安排，再重新确认新操作', async () => {
    await openPlan();
    const adapter = http.defaults.adapter as (config: any) => Promise<any>;
    let count = 0; const keys: string[] = [];
    http.defaults.adapter = async config => {
      if (config.method === 'put') {
        keys.push(config.headers['x-operation-id']); count++;
        if (count === 1) throw Object.assign(new Error('待确认记录已超出安全重试期限，请先核对原训练'), { config });
        saved = [schedule('2026-01-15', '练胸日')];
        return { data: { schedule: saved[0] }, status: 200, statusText: 'OK', headers: {}, config };
      }
      return adapter(config);
    };
    fireEvent.click(screen.getByRole('button', { name: '练胸日' }));
    await screen.findByRole('button', { name: '核对当前安排后重新确认' });
    fireEvent.click(screen.getByRole('button', { name: '核对当前安排后重新确认' }));
    const confirm = await screen.findByRole('button', { name: '确认新保存' });
    expect(count).toBe(1); fireEvent.click(confirm);
    await waitFor(() => expect(count).toBe(2));
    expect(keys[1]).not.toBe(keys[0]);
  });
  it('保存列表偏好后重开不展示未启动的日历加载状态', async () => {
    localStorage.setItem('js_view_71_history', JSON.stringify({ mode: 'list' }));
    render(<MemoryRouter><HistoryBrowser onOpen={() => {}} /></MemoryRouter>);
    await screen.findByText('本月 0 次训练');
    expect(screen.queryByText('加载日历…')).toBeNull();
  });
  it('一月安排晚于二月读取：只保存原日期缓存，不污染二月图例和计数', async () => {
    await openPlan();
    fireEvent.click(screen.getByRole('button', { name: '练胸日' }));
    await waitFor(() => expect(writes).toEqual(['/api/training-days/schedules/2026-01-15']));
    await month('2026-02');
    const row = { ...schedule('2026-01-15', '一月专属计划'), cyclePlan: { id: 9, name: '一月循环' } };
    await act(async () => { pending.resolve({ schedule: row }); await pending.promise; });
    await waitFor(() => expect(peekRead<TrainingDayScheduleDTO[]>('schedules:2026-01-15|2026-01-16')?.value).toEqual([row]));
    expect(screen.queryByText('一月专属计划')).toBeNull();
    expect(screen.getByText('已安排 0 天 · 有记录 0 天 · 共 0 次训练')).toBeTruthy();
    expect(document.querySelector('.calendar-plan-band')).toBeNull();
    expect(screen.queryByText('循环计划：一月循环')).toBeNull();
    expect(peekRead('schedules:2026-02-01|2026-03-01')?.value).toEqual([]);
    fireEvent.change(screen.getByLabelText('选择年月'), { target: { value: '2026-01' } });
    await screen.findByText('已安排 1 天 · 有记录 0 天 · 共 0 次训练');
    const restored = screen.getByRole('button', { name: /2026-01-15 一月专属计划/ });
    expect(restored.querySelector('.calendar-plan-band')).toBeTruthy();
    expect(restored.getAttribute('title')).toContain('循环计划：一月循环');
  });
  it('同月换日期后仍合入原日期安排；界面偏好只存 mode', async () => {
    localStorage.setItem('js_view_71_history', JSON.stringify({ month: '2020-01', day: '2020-01-01', mode: 'list', limit: 500 }));
    await openPlan();
    fireEvent.click(screen.getByRole('button', { name: '练胸日' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: '2026-01-16' }));
    const row = schedule('2026-01-15', '原日期安排');
    await act(async () => { pending.resolve({ schedule: row }); });
    await screen.findByText('已安排 1 天 · 有记录 0 天 · 共 0 次训练');
    expect(screen.getByRole('button', { name: /2026-01-15 原日期安排/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: '2026-01-16' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: '列表' }));
    expect(JSON.parse(localStorage.getItem('js_view_71_history')!)).toEqual({ mode: 'list' });
  });
  it('清除一月安排的晚响应不影响二月，原日期缓存仍正确清空', async () => {
    saved = [schedule('2026-01-15', '一月安排')];
    render(<MemoryRouter><HistoryBrowser initialDate="2026-01-15" onOpen={() => {}} /></MemoryRouter>);
    await screen.findByText('已安排 1 天 · 有记录 0 天 · 共 0 次训练');
    const details = screen.getByText('当天计划 · 一月安排').closest('details')!;
    details.open = true; fireEvent(details, new Event('toggle'));
    fireEvent.click(await screen.findByRole('button', { name: '清除当天安排' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    await month('2026-02');
    await act(async () => { pending.resolve({}); });
    await waitFor(() => expect(peekRead('schedules:2026-01-15|2026-01-16')?.value).toEqual([]));
    expect(peekRead('schedules:2026-02-01|2026-03-01')?.value).toEqual([]);
    expect(screen.getByText('已安排 0 天 · 有记录 0 天 · 共 0 次训练')).toBeTruthy();
  });
  it('过期月份写失败不覆盖新月份错误状态', async () => {
    await openPlan();
    const fail = deferred<unknown>();
    http.defaults.adapter = async config => {
      if (config.method === 'put') { writes.push(config.url!); await fail.promise; throw new Error('旧月份保存失败'); }
      return { data: config.url === '/api/workouts/history' ? { workouts: [], latestStartedAt: null } : { schedules: [] }, status: 200, statusText: 'OK', headers: {}, config };
    };
    fireEvent.click(screen.getByRole('button', { name: '练胸日' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    await month('2026-02');
    await act(async () => { fail.resolve({}); });
    expect(screen.queryByText(/旧月份保存失败/)).toBeNull();
    expect(screen.getByText('已安排 0 天 · 有记录 0 天 · 共 0 次训练')).toBeTruthy();
  });
});
