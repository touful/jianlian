// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrainingDayScheduleDTO, TrainingDayTypeDTO } from '@jiansheng/shared';
import PlanDescription from '../src/components/PlanDescription';
import { usePlanRefresh } from '../src/lib/use-plan-refresh';
import { apiUpdateTrainingDayType } from '../src/api';
import { http } from '../src/api/client';
import { peekRead, putRead } from '../src/api/read-cache';
import { advanceSession } from '../src/lib/session-boundary';
import { App } from '@capacitor/app';

const native = vi.hoisted(() => ({ active: false, notify: (_state: { isActive: boolean }) => {}, remove: vi.fn() }));
vi.mock('../src/lib/platform', () => ({ isNative: () => native.active }));
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(async (_event: string, callback: typeof native.notify) => { native.notify = callback; return { remove: native.remove }; }) } }));
beforeEach(() => {
  native.active = false; native.remove.mockClear();
  advanceSession(); vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-11T12:00:00Z'));
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});
afterEach(() => { cleanup(); advanceSession(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('计划完整阅读与按需更新', () => {
  it('最大计划和长备注完整保留，可分别展开收起，文本不执行HTML', () => {
    const plan = '计划\n'.repeat(1000), notes = '<img src=x onerror=alert(1)>\n' + '备注'.repeat(600);
    render(<PlanDescription plan={plan} notes={notes} preview />);
    const text = screen.getByRole('heading', { name: '训练计划' }).nextElementSibling!;
    expect(text.textContent).toBe(plan); expect(text.className).toContain('line-clamp-3');
    expect(text.className).toContain('[overflow-wrap:anywhere]');
    fireEvent.click(screen.getByRole('button', { name: '展开计划' }));
    expect(text.className).not.toContain('line-clamp-3'); expect(text.textContent).toBe(plan);
    fireEvent.click(screen.getByRole('button', { name: '收起计划' })); expect(text.className).toContain('line-clamp-3');
    fireEvent.click(screen.getByRole('button', { name: '展开备注' }));
    expect(screen.getByRole('heading', { name: '备注' }).nextElementSibling!.textContent).toBe(notes);
    expect(document.querySelector('img')).toBeNull();
  });
  it('短文本不增加展开按钮，计划详情默认全文，空字段不留下空区域', () => {
    const { rerender, container } = render(<PlanDescription plan="动作一\n动作二" notes="注意热身" preview />);
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<PlanDescription plan={'长计划'.repeat(1000)} notes="" />);
    expect(container.querySelector('[class*=line-clamp]')).toBeNull();
    rerender(<PlanDescription plan="" notes="" />); expect(container.innerHTML).toBe('');
  });
  it('仅可见计划刷新，事件节流，无轮询；关闭取消请求且移除监听', async () => {
    const read = vi.fn(async (_signal: AbortSignal) => {});
    const { rerender, unmount } = renderHook(({ enabled }) => usePlanRefresh('plan:1', enabled, read), { initialProps: { enabled: false } });
    expect(read).not.toHaveBeenCalled();
    rerender({ enabled: true }); await act(async () => {}); expect(read).toHaveBeenCalledTimes(1);
    await act(async () => { window.dispatchEvent(new Event('online')); document.dispatchEvent(new Event('visibilitychange')); });
    expect(read).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime(60000); }); expect(read).toHaveBeenCalledTimes(1);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); }); expect(read).toHaveBeenCalledTimes(2);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    await act(async () => { vi.advanceTimersByTime(60000); document.dispatchEvent(new Event('visibilitychange')); }); expect(read).toHaveBeenCalledTimes(2);
    const signal = read.mock.calls[1]![0]; unmount(); expect(signal.aborted).toBe(true);
    window.dispatchEvent(new Event('online')); expect(read).toHaveBeenCalledTimes(2);
  });
  it('失败不占用刷新窗口，网络恢复可以立即重试', async () => {
    const read = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    renderHook(() => usePlanRefresh('plan:2', true, read)); await act(async () => {});
    await act(async () => { window.dispatchEvent(new Event('online')); }); expect(read).toHaveBeenCalledTimes(2);
  });
  it('APK原生回前台也刷新可见计划，不依赖WebView可见性事件时序', async () => {
    native.active = true;
    const read = vi.fn(async () => {}), { unmount } = renderHook(() => usePlanRefresh('native', true, read));
    await act(async () => {}); expect(App.addListener).toHaveBeenCalledWith('appStateChange', expect.any(Function));
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    await act(async () => { vi.advanceTimersByTime(20000); native.notify({ isActive: false }); }); expect(read).toHaveBeenCalledTimes(1);
    await act(async () => { native.notify({ isActive: true }); }); expect(read).toHaveBeenCalledTimes(2);
    unmount(); await act(async () => {}); expect(native.remove).toHaveBeenCalledOnce();
  });
  it('离线首次仍可读取本机缓存，随后事件不重复尝试', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    const read = vi.fn(async () => {}); renderHook(() => usePlanRefresh('offline', true, read)); await act(async () => {});
    await act(async () => { vi.advanceTimersByTime(60000); document.dispatchEvent(new Event('visibilitychange')); });
    expect(read).toHaveBeenCalledTimes(1);
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    await act(async () => { window.dispatchEvent(new Event('online')); }); expect(read).toHaveBeenCalledTimes(2);
  });
  it('App保存携带编辑时的更新时间，失效日期缓存交由服务器冻结边界决定', async () => {
    const old = { id: 5, plan: 'A', notes: '简短', updatedAt: '2026-10-11T10:00:00Z' } as TrainingDayTypeDTO;
    const changed = { ...old, plan: 'B', updatedAt: '2026-10-11T12:00:00Z' };
    putRead('day-types', [old], 100000);
    putRead('schedules:2026-10-01|2026-11-01', [{ id: 1, dayTypeId: 5, plan: 'A', notes: '简短' }, { id: 2, dayTypeId: 6, plan: '另一个类型', notes: '' }], 100000);
    const calls: unknown[] = [];
    http.defaults.adapter = async config => { calls.push(JSON.parse(config.data)); return { data: { type: changed }, status: 200, statusText: 'OK', headers: {}, config }; };
    await apiUpdateTrainingDayType(5, { plan: 'B' }, old.updatedAt);
    expect(calls).toEqual([{ plan: 'B', expectedUpdatedAt: old.updatedAt }]);
    expect(peekRead<TrainingDayScheduleDTO[]>('schedules:2026-10-01|2026-11-01')).toBeNull();
  });
});
