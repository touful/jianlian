// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CyclePlans from '../src/components/CyclePlans';
import type { TrainingDayTypeDTO } from '@jiansheng/shared';
import { apiCyclePlans, apiSaveCyclePlan, apiDeleteCyclePlan } from '../src/api';
import { MemoryRouter } from 'react-router';
const data = { today: '2026-10-14', editableFrom: '2026-10-15', timeZone: 'Asia/Shanghai', plans: [] };
vi.mock('../src/api', () => ({ apiCyclePlans: vi.fn(), apiSaveCyclePlan: vi.fn(), apiDeleteCyclePlan: vi.fn() }));
const types = [{ id: 1, name: '推', isActive: true, color: '#123456' }, { id: 2, name: '休息', isActive: true, color: '#654321' }] as TrainingDayTypeDTO[];
beforeEach(() => {
  vi.mocked(apiCyclePlans).mockResolvedValue(data as Awaited<ReturnType<typeof apiCyclePlans>>);
  vi.mocked(apiSaveCyclePlan).mockResolvedValue({ ...data, plan: { id: 42, name: '推休循环', startDate: data.editableFrom, endDate: '2026-11-11', dayTypeIds: [1], updatedAt: '2026-10-14T12:00:00Z' }, assignedDays: 28, clearedDays: 0 });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });
async function open() {
  render(<MemoryRouter><CyclePlans types={types} userId={1} /></MemoryRouter>);
  await waitFor(() => expect((screen.getByRole('button', { name: '新建计划' }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: '新建计划' }));
  fireEvent.change(screen.getByLabelText('计划名称'), { target: { value: '推休循环' } });
}
it('按服务器明天初始化，可重复选择并调整循环顺序，保存不携带训练内容', async () => {
  await open(); expect((screen.getByLabelText('开始日期') as HTMLInputElement).value).toBe('2026-10-15');
  fireEvent.click(screen.getByRole('button', { name: '推 ＋' }));
  fireEvent.click(screen.getByRole('button', { name: '休息 ＋' }));
  fireEvent.click(screen.getByRole('button', { name: '休息 ＋' }));
  fireEvent.click(screen.getByRole('button', { name: '第2项上移' }));
  fireEvent.click(screen.getByRole('button', { name: '移除第3项' }));
  fireEvent.click(screen.getByRole('button', { name: '保存并安排' }));
  await waitFor(() => expect(apiSaveCyclePlan).toHaveBeenCalledTimes(1));
  expect(vi.mocked(apiSaveCyclePlan).mock.calls[0]![0]).toEqual({ name: '推休循环', startDate: '2026-10-15', endDate: '2026-11-11', dayTypeIds: [2,1] });
  await screen.findByText(/排期已保存/);
});
it('同一失败提交重试复用意图；取消后相同内容是新的显式排期', async () => {
  vi.mocked(apiSaveCyclePlan).mockRejectedValue(new Error('network'));
  await open(); fireEvent.click(screen.getByRole('button', { name: '推 ＋' }));
  const submit = async () => { fireEvent.click(screen.getByRole('button', { name: '保存并安排' })); await act(async () => {}); };
  await submit(); await submit();
  const first = vi.mocked(apiSaveCyclePlan).mock.calls[0]![2];
  expect(vi.mocked(apiSaveCyclePlan).mock.calls[1]![2]).toEqual(first);
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.click(screen.getByRole('button', { name: '新建计划' }));
  fireEvent.change(screen.getByLabelText('计划名称'), { target: { value: '推休循环' } });
  fireEvent.click(screen.getByRole('button', { name: '推 ＋' })); await submit();
  expect(vi.mocked(apiSaveCyclePlan).mock.calls[2]![2].key).not.toBe(first.key);
});
it('写入成功但回读失败时只允许重新读取，不再次POST或丢失已创建身份', async () => {
  await open(); fireEvent.click(screen.getByRole('button', { name: '推 ＋' }));
  vi.mocked(apiCyclePlans).mockRejectedValueOnce(new Error('读取失败'));
  fireEvent.click(screen.getByRole('button', { name: '保存并安排' }));
  await screen.findByText(/已保存.*读取失败/);
  expect((screen.getByLabelText('计划名称') as HTMLInputElement).matches(':disabled')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '重新读取计划' }));
  await screen.findByText('排期已保存');
  expect(apiSaveCyclePlan).toHaveBeenCalledTimes(1);
  expect(screen.queryByLabelText('计划名称')).toBeNull();
});
it('已保存待回读期间不能通过过期删除入口解除锁定', async () => {
  const plan = { id: 4, name: '旧循环', startDate: data.editableFrom, endDate: '2026-11-11', dayTypeIds: [1], updatedAt: '2026-10-14T00:00:00Z' };
  vi.mocked(apiCyclePlans).mockResolvedValue({ ...data, timeZone: 'Asia/Shanghai', plans: [plan] });
  vi.mocked(apiDeleteCyclePlan).mockRejectedValue(new Error('删除未知'));
  render(<MemoryRouter><CyclePlans types={types} userId={1} /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: '删除计划' }));
  fireEvent.click(screen.getByRole('dialog').querySelectorAll('button')[1]!);
  await screen.findByText('删除未知');
  const now = Date.now(); const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 7 * 86400000);
  fireEvent.click(screen.getByRole('button', { name: '删除计划' }));
  fireEvent.click(screen.getByRole('dialog').querySelectorAll('button')[1]!);
  await screen.findByRole('button', { name: '核对当前状态后重新确认删除' });
  clock.mockRestore();
  fireEvent.click(screen.getByRole('button', { name: '新建计划' }));
  fireEvent.change(screen.getByLabelText('计划名称'), { target: { value: '新循环' } });
  fireEvent.click(screen.getByRole('button', { name: '推 ＋' }));
  vi.mocked(apiCyclePlans).mockRejectedValueOnce(new Error('回读失败'));
  fireEvent.click(screen.getByRole('button', { name: '保存并安排' }));
  await screen.findByText(/排期已保存.*回读失败/);
  expect(screen.getByRole('button', { name: '核对当前状态后重新确认删除' })).toHaveProperty('disabled', true);
  expect(screen.getByRole('button', { name: '重新读取计划' })).toBeTruthy();
});
it('保存等待中锁定整个表单，并阻止重复提交', async () => {
  let resolve!: (value: Awaited<ReturnType<typeof apiSaveCyclePlan>>) => void;
  const result = await vi.mocked(apiSaveCyclePlan)({} as never, undefined, {} as never);
  vi.mocked(apiSaveCyclePlan).mockClear().mockReturnValue(new Promise(done => { resolve = done; }));
  await open(); fireEvent.click(screen.getByRole('button', { name: '推 ＋' }));
  fireEvent.click(screen.getByRole('button', { name: '保存并安排' }));
  expect((screen.getByLabelText('计划名称') as HTMLInputElement).matches(':disabled')).toBe(true);
  expect((screen.getByLabelText('开始日期') as HTMLInputElement).matches(':disabled')).toBe(true);
  fireEvent.submit(screen.getByLabelText('计划名称').closest('form')!);
  expect(apiSaveCyclePlan).toHaveBeenCalledTimes(1);
  await act(async () => resolve(result));
});
