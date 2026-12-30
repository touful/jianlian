// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import type { TrainingDayScheduleDTO, TrainingDayTypeDTO } from '@jiansheng/shared';
import TrainingDayPlan from '../src/components/TrainingDayPlan';
import { apiPlanningContext } from '../src/api';

vi.mock('../src/api', () => ({ apiPlanningContext: vi.fn(async () => ({ today: '2026-10-08', editableFrom: '2026-10-09', timeZone: 'Asia/Shanghai' })) }));
const type = { id: 1, name: '练腿日', kind: 'training', color: '#10b981', plan: '', notes: '', isActive: true } as TrainingDayTypeDTO;
const schedule = { id: 2, date: '2026-10-09', dayTypeId: 1, typeName: type.name, kind: type.kind, color: type.color, plan: '', notes: '' } as TrainingDayScheduleDTO;
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const mount = (value = schedule, props = {}) => render(<MemoryRouter><TrainingDayPlan date={schedule.date} schedule={value} types={[type]} onAssign={vi.fn()} onClear={vi.fn()} {...props} /></MemoryRouter>);

it('空计划与备注不留空内容区，编辑、更换、清除入口仍保留', async () => {
  mount();
  expect(screen.queryByRole('heading', { name: '训练计划' })).toBeNull();
  expect(screen.queryByRole('heading', { name: '备注' })).toBeNull();
  expect(screen.getByRole('link', { name: /编辑日类型说明/ }).getAttribute('href')).toBe('/profile/training-days?edit=1');
  expect(await screen.findByRole('button', { name: '更换日类型' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '清除当天安排' })).toBeTruthy();
});
it('已有计划与备注原样显示，错误仍直接可见', () => {
  mount({ ...schedule, plan: '深蹲 4 组\n保持原有顺序', notes: '膝盖状态由自己记录' }, { error: '安排保存失败' });
  expect(screen.getByRole('heading', { name: '训练计划' }).nextElementSibling!.textContent).toBe('深蹲 4 组\n保持原有顺序');
  expect(screen.getByText('膝盖状态由自己记录')).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toBe('安排保存失败');
});
it('较旧的本机安排仍可重新选择，展示以返回的最新安排为准', async () => {
  const assign = vi.fn().mockResolvedValue(true);
  mount(schedule, { types: [{ ...type, plan: '新的默认计划' }], onAssign: assign });
  expect(screen.queryByText('新的默认计划')).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: '更换日类型' }));
  fireEvent.click(screen.getByRole('button', { name: /练腿日/ }));
  await waitFor(() => expect(assign).toHaveBeenCalledExactlyOnceWith(1));
});
it('服务器日期读取失败时明确报错，重试成功才开放未来编辑', async () => {
  vi.mocked(apiPlanningContext).mockRejectedValueOnce(new Error('日期读取失败'));
  mount();
  expect(await screen.findByText(/无法确认可安排日期/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: '更换日类型' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  expect(await screen.findByRole('button', { name: '更换日类型' })).toBeTruthy();
});
it('折叠和今天只读时不额外核对服务器日期', () => {
  mount(schedule, { visible: false });
  expect(apiPlanningContext).not.toHaveBeenCalled();
});
it('只读计划保留内容，但隐藏配置入口与编辑规则说明', () => {
  mount({ ...schedule, plan: '深蹲 4 组' }, { readOnly: true });
  expect(screen.getByText('练腿日')).toBeTruthy();
  expect(screen.getByText('深蹲 4 组')).toBeTruthy();
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByText(/从明天生效|今天及历史不变|设置循环计划/)).toBeNull();
  expect(apiPlanningContext).not.toHaveBeenCalled();
});
