// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
const mocks = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), cycles: vi.fn() }));
vi.mock('../src/api', () => ({ apiListTrainingDayTypes: mocks.list, apiCreateTrainingDayType: mocks.create, apiUpdateTrainingDayType: mocks.update, apiCyclePlans: mocks.cycles, apiSaveCyclePlan: vi.fn(), apiDeleteCyclePlan: vi.fn() }));
vi.mock('../src/api/client', () => ({ apiErrorMessage: (e: any) => e.message }));
vi.mock('../src/stores/auth', () => ({ useAuthStore: (select: any) => select({ user: { id: 71 } }) }));
vi.mock('../src/lib/platform', () => ({ isNative: () => false }));
import TrainingDayTypesPage from '../src/pages/TrainingDayTypesPage';
const type = { id: 1, name: '练胸日', kind: 'training', color: '#3b82f6', isActive: true, plan: '', notes: '', updatedAt: '2026-10-18T00:00:00Z' };
beforeEach(() => { vi.resetAllMocks(); mocks.cycles.mockResolvedValue({ today: '2026-10-18', editableFrom: '2026-10-19', timeZone: 'Asia/Shanghai', plans: [] }); Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' }); Object.defineProperty(navigator, 'onLine', { configurable: true, value: true }); });
afterEach(() => cleanup());

it('目录读取失败不冒充空目录，保留明确重试', async () => {
  mocks.list.mockRejectedValue(new Error('目录网络失败'));
  render(<MemoryRouter><TrainingDayTypesPage /></MemoryRouter>);
  await screen.findByText('目录网络失败');
  expect(screen.queryByText('还没有日类型')).toBeNull();
  expect(screen.queryByRole('button', { name: '创建第一个日类型' })).toBeNull();
  expect(screen.getByRole('button', { name: /重试/ })).toBeTruthy();
});
it('失败不消费编辑链接，重试成功后打开对应日类型', async () => {
  mocks.list.mockRejectedValueOnce(new Error('目录网络失败')).mockResolvedValue([type]);
  render(<MemoryRouter initialEntries={['/profile/training-days?edit=1']}><TrainingDayTypesPage /></MemoryRouter>);
  await screen.findByText('目录网络失败');
  expect(screen.queryByText('这个默认计划已不可用，请从现有日类型中选择。')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  await screen.findByLabelText('名称');
  expect(mocks.list).toHaveBeenCalledTimes(2);
  expect((screen.getByLabelText('名称') as HTMLInputElement).value).toBe('练胸日');
});
