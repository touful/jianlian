// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ExerciseDTO } from '@jiansheng/shared';

const mocks = vi.hoisted(() => ({ update: vi.fn(), list: vi.fn() }));
vi.mock('../src/api', () => ({ apiListExercises: mocks.list, apiTrainedExercises: async () => [], apiUpdateExercise: mocks.update }));
vi.mock('../src/stores/auth', () => ({ useAuthStore: (select: (s: unknown) => unknown) => select({ user: { id: 1, defaultRestSeconds: 90 } }) }));
vi.mock('../src/components/AppUpdate', () => ({ default: () => null }));
vi.mock('../src/components/ReminderSettings', () => ({ default: () => null }));
import RestSettingsPage from '../src/pages/RestSettingsPage';
import { advanceSession } from '../src/lib/session-boundary';

const exercise = { id: 7, name: '深蹲', category: '腿', isSystem: true, restSeconds: null } as ExerciseDTO;
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
beforeEach(() => { vi.resetAllMocks(); advanceSession(); localStorage.clear(); mocks.list.mockResolvedValue([exercise]); });
afterEach(() => { cleanup(); advanceSession(); });
async function queueTwo(lastValue = '120') {
  render(<MemoryRouter><RestSettingsPage /></MemoryRouter>);
  await waitFor(() => expect((screen.getByRole('button', { name: /选择动作设置休息/ }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: /选择动作设置休息/ }));
  fireEvent.click(screen.getByRole('button', { name: /腿 1 个动作/ }));
  fireEvent.click(screen.getByRole('button', { name: /深蹲/ }));
  const input = screen.getByLabelText('深蹲 休息秒数');
  fireEvent.change(input, { target: { value: '100' } }); fireEvent.blur(input);
  await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
  fireEvent.change(input, { target: { value: lastValue } }); fireEvent.blur(input);
  expect(mocks.update).toHaveBeenCalledTimes(1);
}
describe('休息设置队列绑定入队身份', () => {
  it('子页卸载后重新进入，改回缓存原值也等待前一笔动作保存结束', async () => {
    mocks.list.mockResolvedValue([{ ...exercise, restSeconds: 90 }]);
    const first = deferred<ExerciseDTO>();
    mocks.update.mockImplementationOnce(() => first.promise).mockResolvedValueOnce({ ...exercise, restSeconds: 90 });
    const original = render(<MemoryRouter><RestSettingsPage /></MemoryRouter>);
    const input = await screen.findByLabelText('深蹲 休息秒数');
    fireEvent.change(input, { target: { value: '100' } }); fireEvent.blur(input);
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1)); original.unmount();
    render(<MemoryRouter><RestSettingsPage /></MemoryRouter>);
    const nextInput = await screen.findByLabelText('深蹲 休息秒数');
    expect((nextInput as HTMLInputElement).value).toBe('100');
    fireEvent.change(nextInput, { target: { value: '90' } }); fireEvent.blur(nextInput);
    expect(mocks.update).toHaveBeenCalledTimes(1);
    await act(async () => first.resolve({ ...exercise, restSeconds: 100 }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(2));
    expect(mocks.update.mock.calls.map(call => call[1])).toEqual([{ restSeconds: 100 }, { restSeconds: 90 }]);
  });
  it.each(['resolve', 'reject'] as const)('第一笔挂起、第二笔排队、切账号后第一笔 %s：旧队列不发送也不回写', async outcome => {
    const first = deferred<ExerciseDTO>();
    mocks.update.mockImplementationOnce(() => first.promise);
    await queueTwo();
    // 保持组件挂载以额外验证响应/错误不污染本地 state，而非仅靠卸载掩盖问题。
    advanceSession();
    await act(async () => {
      if (outcome === 'resolve') first.resolve({ ...exercise, name: '旧账号响应', restSeconds: 100 });
      else first.reject(new Error('旧账号保存失败'));
      await first.promise.catch(() => {});
    });
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('旧账号保存失败')).toBeNull();
    expect(screen.queryByText('旧账号响应')).toBeNull();
    // 本机选择已立即生效，旧账号响应不得改名或继续发送。
    expect(screen.queryByText('旧账号响应')).toBeNull();
  });
  it('90 → 100 挂起 → 90：改回原值仍入队，最终保存 90；队尾完成后相同值不再提交', async () => {
    mocks.list.mockResolvedValue([{ ...exercise, restSeconds: 90 }]);
    const first = deferred<ExerciseDTO>();
    mocks.update.mockImplementationOnce(() => first.promise).mockResolvedValueOnce({ ...exercise, restSeconds: 90 });
    await queueTwo('90');
    await act(async () => { first.resolve({ ...exercise, restSeconds: 100 }); });
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(2));
    expect(mocks.update.mock.calls.map(call => call[1])).toEqual([{ restSeconds: 100 }, { restSeconds: 90 }]);
    expect((screen.getByLabelText('深蹲 休息秒数') as HTMLInputElement).value).toBe('90');
    await act(async () => { fireEvent.blur(screen.getByLabelText('深蹲 休息秒数')); });
    expect(mocks.update).toHaveBeenCalledTimes(2);
  });

  it('同一身份的第二笔正常串行提交', async () => {
    const first = deferred<ExerciseDTO>();
    mocks.update.mockImplementationOnce(() => first.promise).mockResolvedValueOnce({ ...exercise, restSeconds: 120 });
    await queueTwo();
    await act(async () => { first.resolve({ ...exercise, restSeconds: 100 }); });
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(2));
    expect(mocks.update.mock.calls.map(call => call[1])).toEqual([{ restSeconds: 100 }, { restSeconds: 120 }]);
    expect((screen.getByLabelText('深蹲 休息秒数') as HTMLInputElement).value).toBe('120');
  });
});
