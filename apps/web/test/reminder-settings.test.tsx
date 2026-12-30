// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ status: vi.fn(), update: vi.fn(), open: vi.fn(), requestNotifications: vi.fn() }));
vi.mock('@capacitor/core', () => ({ registerPlugin: () => mocks }));
vi.mock('../src/lib/platform', () => ({ isNative: () => true }));
vi.mock('../src/api/client', () => ({ apiErrorMessage: (error: Error) => error.message }));
const status = { enabled: true, exact: true, audible: true, headsUp: true, deliveredToken: '', timer: null,
  notificationsAllowed: true, channelEnabled: true, soundEnabled: true, alarmVolume: 5,
  serviceRunning: false, lastReceivedAt: 0, lastDelayMs: 0, lastError: '' };
beforeEach(async () => {
  vi.resetModules(); vi.clearAllMocks();
  mocks.status.mockResolvedValue(status); mocks.open.mockResolvedValue(undefined);
  mocks.update.mockResolvedValue({ ...status, accepted: true, scheduled: true });
  const { useTimerStore } = await import('../src/stores/timer'); useTimerStore.setState({ ownerId: 1 });
});
afterEach(() => cleanup());
async function mount() { const { default: ReminderSettings } = await import('../src/components/ReminderSettings'); return render(<ReminderSettings />); }

it('读取完成前显示正在检查，不把初始默认值显示成待授权', async () => {
  let resolve!: (value: unknown) => void;
  mocks.status.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  await mount();
  expect(screen.getByText('正在检查')).toBeTruthy(); expect(screen.queryByText('待授权')).toBeNull();
  expect(screen.getByRole('button', { name: '测试提醒' }).hasAttribute('disabled')).toBe(true);
  await act(async () => resolve(status));
  expect(screen.getByText('权限已开启')).toBeTruthy();
});
it('闹钟音量为零时权限仍显示已开启，测试直接安排且不修改当前休息', async () => {
  const silent = { ...status, audible: false, alarmVolume: 0 };
  mocks.status.mockResolvedValue(silent); mocks.update.mockResolvedValue({ ...silent, accepted: true, scheduled: true });
  await mount(); await screen.findByText('权限已开启');
  expect(screen.getByText('闹钟音量为零')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '测试提醒' }));
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('5 秒后提醒'));
  expect(mocks.update).toHaveBeenCalledTimes(1); expect(mocks.update.mock.calls[0][0].id).toBe(9102);
  expect(mocks.open).not.toHaveBeenCalled(); expect(mocks.requestNotifications).not.toHaveBeenCalled();
});
it('渠道静音和横幅较低时仍可主动打开声音设置', async () => {
  mocks.status.mockResolvedValue({ ...status, soundEnabled: false, audible: false, headsUp: false });
  await mount(); await screen.findByText('权限已开启');
  expect(screen.getByText('已静音')).toBeTruthy(); expect(screen.getByText('较低')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '声音与横幅设置' }));
  await waitFor(() => expect(mocks.open).toHaveBeenCalledExactlyOnceWith({ target: 'channel' }));
});
it('读取失败时给出错误并允许重试，重试不会要求已经授予的权限', async () => {
  mocks.status.mockRejectedValueOnce(new Error('bridge failed'));
  await mount(); await screen.findByText('读取失败');
  fireEvent.click(screen.getByRole('button', { name: '检查提醒设置' }));
  await screen.findByText('权限已开启');
  expect(mocks.open).not.toHaveBeenCalled(); expect(mocks.requestNotifications).not.toHaveBeenCalled();
});

it('正常权限明细位于默认收起的详细状态，操作入口仍直接可用', async () => {
  await mount(); await screen.findByText('权限已开启');
  const row = screen.getByText('系统通知');
  const details = row.closest('details')!;
  expect(details.hasAttribute('open')).toBe(false);
  expect(screen.getByRole('button', { name: '测试提醒' }).hasAttribute('disabled')).toBe(false);
  fireEvent.click(details.querySelector('summary')!);
  expect(mocks.requestNotifications).not.toHaveBeenCalled(); expect(mocks.update).not.toHaveBeenCalled();
});

it.each([
  [{ notificationsAllowed: false, enabled: false }, '系统通知', '未允许'],
  [{ exact: false }, '精确提醒', '未允许'],
  [{ channelEnabled: false, enabled: false }, '提醒类别', '已关闭'],
  [{ soundEnabled: false }, '提醒声音', '已静音'],
  [{ alarmVolume: 0 }, '提醒声音', '闹钟音量为零'],
  [{ headsUp: false }, '横幅优先级', '较低'],
])('异常 %s 不放入收起区', async (overrides, name, value) => {
  mocks.status.mockResolvedValue({ ...status, ...overrides });
  await mount(); await waitFor(() => expect(screen.queryByText('正在检查')).toBeNull());
  const row = screen.getByText(name as string);
  expect(row.closest('details')).toBeNull();
  expect(row.parentElement!.textContent).toContain(value);
});
