// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import RestTimer from '../src/components/RestTimer';
import { useTimerStore } from '../src/stores/timer';

const mocks = vi.hoisted(() => ({ complete: vi.fn(), haptic: vi.fn(), error: '' }));
vi.mock('../src/lib/platform', () => ({ isNative: () => true }));
vi.mock('../src/lib/feedback', () => ({ haptic: mocks.haptic, playBeep: vi.fn() }));
vi.mock('../src/lib/rest-notifications', () => ({
  completeForegroundRest: mocks.complete,
  useReminderStatus: (select: (state: { error: string }) => unknown) => select({ error: mocks.error }),
}));
beforeEach(() => {
  vi.useFakeTimers(); vi.clearAllMocks(); mocks.error = '';
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  mocks.complete.mockImplementation(() => new Promise(() => {}));
  useTimerStore.setState({ ownerId: 1, nativeRevision: 10, token: 'native', startedAt: Date.now() - 60000,
    totalSeconds: 60, endTs: Date.now(), pausedRemaining: null, running: true, paused: false, finished: false });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
it('APK 旧页面归零后等待原生确认，不能自行弹完成或触觉；原生完成才显示结束', async () => {
  render(<MemoryRouter><RestTimer /></MemoryRouter>);
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(mocks.complete).toHaveBeenCalledTimes(1);
  expect(useTimerStore.getState().finished).toBe(false);
  expect(screen.queryByText('可以开始下一组')).toBeNull();
  expect(mocks.haptic).not.toHaveBeenCalled();
  act(() => useTimerStore.setState({ nativeRevision: 11, running: false, finished: true, endTs: null }));
  expect(screen.getByText('可以开始下一组')).toBeTruthy();
});
it('提醒异常直接进入对应设置子页', () => {
  mocks.error = '通知未允许';
  render(<MemoryRouter><RestTimer /></MemoryRouter>);
  expect(screen.getByRole('link', { name: /查看设置/ }).getAttribute('href')).toBe('/profile/settings/reminders');
});
it('恢复时原生暂停覆盖已归零的旧网页，仍可继续休息而不误报完成', async () => {
  render(<MemoryRouter><RestTimer /></MemoryRouter>);
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  act(() => useTimerStore.setState({ nativeRevision: 11, paused: true, endTs: null, pausedRemaining: 25000 }));
  expect(screen.getByText('休息已暂停')).toBeTruthy();
  expect(screen.getByRole('button', { name: '继续休息计时' })).toBeTruthy();
  expect(screen.queryByText('可以开始下一组')).toBeNull();
});
