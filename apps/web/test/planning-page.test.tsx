// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import TrainingDayTypesPage from '../src/pages/TrainingDayTypesPage';
import { apiCyclePlans, apiListTrainingDayTypes } from '../src/api';

vi.mock('../src/stores/auth', () => ({ useAuthStore: (selector: (value: unknown) => unknown) => selector({ user: { id: 71 } }) }));
vi.mock('../src/api', () => ({ apiCyclePlans: vi.fn(), apiListTrainingDayTypes: vi.fn(), apiSaveCyclePlan: vi.fn(), apiDeleteCyclePlan: vi.fn() }));
beforeEach(() => {
  vi.mocked(apiListTrainingDayTypes).mockResolvedValue([{ id: 1, name: '推', kind: 'training', color: '#eab308', isActive: true, plan: '', notes: '', updatedAt: '2026-10-14T00:00:00Z' }] as never);
  vi.mocked(apiCyclePlans).mockResolvedValue({ today: '2026-10-14', editableFrom: '2026-10-15', timeZone: 'Asia/Shanghai', plans: [] });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });
it('切换日类型和循环分区保留草稿，隐藏分区不主动读取', async () => {
  render(<MemoryRouter><TrainingDayTypesPage /></MemoryRouter>);
  await screen.findByRole('heading', { name: '推' });
  expect(screen.getByRole('heading', { name: '训练计划', exact: true })).toBeTruthy();
  expect(apiCyclePlans).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '循环计划', exact: true }));
  await waitFor(() => expect(screen.getByRole('button', { name: '新建计划' })).toHaveProperty('disabled', false));
  fireEvent.click(screen.getByRole('button', { name: '新建计划' }));
  fireEvent.change(screen.getByLabelText('计划名称'), { target: { value: '保留我的输入' } });
  fireEvent.click(screen.getByRole('button', { name: '推 ＋' }));
  fireEvent.click(screen.getByRole('button', { name: '日类型', exact: true }));
  fireEvent.click(screen.getByRole('button', { name: '循环计划', exact: true }));
  expect(screen.getByLabelText('计划名称')).toHaveProperty('value', '保留我的输入');
  expect(screen.getByRole('list', { name: '循环顺序' }).children).toHaveLength(1);
});
it('循环直接链接打开正确分区', async () => {
  render(<MemoryRouter initialEntries={['/profile/training-days?tab=cycles']}><TrainingDayTypesPage /></MemoryRouter>);
  await screen.findByRole('button', { name: '新建计划' });
  expect(screen.getByRole('button', { name: '循环计划', exact: true }).getAttribute('aria-pressed')).toBe('true');
});
