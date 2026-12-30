// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { CARDIO_META, EXERCISE_EQUIPMENT, type ExerciseDTO } from '@jiansheng/shared';
import LoadFields from '../src/components/LoadFields';
import RecordFields from '../src/components/RecordFields';
import ExerciseFormSheet, { exerciseDraft } from '../src/components/ExerciseFormSheet';
import ExerciseProfileFields from '../src/components/ExerciseProfileFields';
import { newRecordDraft, parseRecordDraft, type RecordDraft } from '../src/lib/record-draft';
import { profileOf } from '@jiansheng/shared';
import ProfilePage from '../src/pages/ProfilePage';

vi.mock('../src/lib/platform', () => ({ isNative: () => false }));
vi.mock('../src/lib/app-updater', () => ({ supportsApkUpdates: () => false }));
vi.mock('../src/stores/auth', () => ({ useAuthStore: (select: (s: unknown) => unknown) => select({ user: { id: 17, username: '合并测试', defaultRestSeconds: 90 } }) }));
afterEach(cleanup);
const exercise = (patch: Partial<ExerciseDTO> = {}): ExerciseDTO => ({ id: 17, name: '卧推', category: '胸', equipment: '杠铃', isSystem: true, restSeconds: null, createdAt: '', updatedAt: '', ...profileOf({ loadType: 'external', trainingPurpose: 'resistance' }), ...patch });

it('训练只改成绩，不再显示口径选择，旧草稿字段原样保留', () => {
  const initial = { ...newRecordDraft(exercise()), weight: '45', reps: '8', setRole: 'work', weightConvention: 'perHand' as const, trainingPurpose: 'mobility' as const, manualIntent: 'original-intent' };
  function Harness() {
    const [draft, setDraft] = useState<RecordDraft>(initial);
    return <><LoadFields value={draft} onChange={patch => setDraft(v => ({ ...v, ...patch }))} getWeightStep={() => 2.5} /><output data-testid="draft">{JSON.stringify(draft)}</output></>;
  }
  render(<Harness />);
  expect(screen.queryByText('本次设置')).toBeNull();
  for (const label of ['本次负荷', '公斤口径', '本次用途', 'RIR', '阻力说明']) expect(screen.queryByLabelText(label)).toBeNull();
  expect(screen.queryByRole('group', { name: '组标记' })).toBeNull();
  fireEvent.change(screen.getByLabelText('次数'), { target: { value: '9' } });
  fireEvent.change(screen.getByLabelText('次数'), { target: { value: '8' } });
  const draft = JSON.parse(screen.getByTestId('draft').textContent!);
  expect(draft).toMatchObject({ weight: '45', reps: '8', setRole: 'work', weightConvention: 'perHand', trainingPurpose: 'mobility', manualIntent: 'original-intent' });
  expect(parseRecordDraft(draft, 'reps')).toMatchObject({ weight: 45, reps: 8, setRole: 'work', weightConvention: 'perHand', trainingPurpose: 'mobility' });
  expect(draft).toEqual(initial);
});

it('自重只录次数，需要负重时一步添加重量，不再要求选择未记或无附加', () => {
  function Harness() {
    const [draft, setDraft] = useState(newRecordDraft(exercise({ loadType: 'bodyweight' })));
    return <><LoadFields value={draft} onChange={patch => setDraft(v => ({ ...v, ...patch }))} getWeightStep={() => 2.5} /><output data-testid="bodyweight-draft">{JSON.stringify(draft)}</output></>;
  }
  render(<Harness />);
  expect(screen.queryByRole('button', { name: '未记录附加' })).toBeNull();
  expect(screen.queryByRole('button', { name: '没有附加负重' })).toBeNull();
  expect(screen.getByLabelText('次数')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '添加重量' }));
  fireEvent.change(screen.getByLabelText('次数'), { target: { value: '8' } });
  for (const weight of ['5', '', '0']) {
    fireEvent.change(screen.getByLabelText('附加重量'), { target: { value: weight } });
    expect(parseRecordDraft(JSON.parse(screen.getByTestId('bodyweight-draft').textContent!), 'reps')).toMatchObject({ loadType: 'added', weightConvention: 'total', reps: 8, weight: weight === '' ? null : Number(weight) });
  }
});

it('计时重量无需展开，禁用状态不允许添加重量或编辑成绩', () => {
  const change = vi.fn();
  render(<RecordFields type="timed" value={newRecordDraft(exercise())} onChange={change} disabled />);
  const weight = screen.getByLabelText('重量kg') as HTMLInputElement;
  expect(weight.closest('details')).toBeNull();
  expect(weight.disabled).toBe(true);
  cleanup();
  render(<LoadFields value={newRecordDraft(exercise({ loadType: 'bodyweight' }))} onChange={change} getWeightStep={() => 2.5} disabled />);
  fireEvent.click(screen.getByRole('button', { name: '添加重量' }));
  expect(change).not.toHaveBeenCalled();
  expect((screen.getByLabelText('次数') as HTMLInputElement).disabled).toBe(true);
});

it('有氧心率强度备注和实际间歇字段完整保留', () => {
  const onChange = vi.fn();
  render(<RecordFields type="cardio" cardioType="running" value={newRecordDraft(exercise({ recordMode: 'cardio', cardioType: 'running', loadType: 'none', trainingPurpose: 'cardio' }))} onChange={onChange} />);
  for (const label of ['强度 RPE', '平均心率', '备注', '完成轮数', '工作秒数', '恢复秒数', '距离（公里）']) expect(screen.getByLabelText(label)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('平均心率'), { target: { value: '135' } });
  expect(onChange).toHaveBeenCalledWith({ heartRate: '135' });
  expect(CARDIO_META.running.distance).toBe(true);
});

it('器械改用紧凑选择框但保留全部选项、忙锁与高级用途口径', () => {
  const change = vi.fn();
  render(<ExerciseFormSheet editing draft={exerciseDraft(exercise())} busy={false} onChange={change} onSubmit={vi.fn()} onClose={vi.fn()} />);
  expect(within(screen.getByRole('combobox', { name: '器械' })).getAllByRole('option').map(option => option.textContent)).toEqual([...EXERCISE_EQUIPMENT]);
  fireEvent.change(screen.getByRole('combobox', { name: '器械' }), { target: { value: '哑铃' } });
  expect(change).toHaveBeenCalledWith({ equipment: '哑铃' });
  expect(screen.getByLabelText('默认用途')).toBeTruthy(); expect(screen.getByLabelText('默认公斤口径')).toBeTruthy();
  cleanup();
  render(<ExerciseProfileFields value={profileOf({ loadType: 'external' })} onChange={vi.fn()} cardio={false} disabled />);
  expect((screen.getByLabelText('默认用途') as HTMLSelectElement).disabled).toBe(true);
});

it('我的收拢入口并以摘要展示外观，Web不展示原生专属项，训练和MCP地址不变', () => {
  render(<MemoryRouter><ProfilePage /></MemoryRouter>);
  for (const name of ['训练计划', '组间休息', 'MCP接入', '外观']) expect(screen.getByRole('link', { name: new RegExp(name) })).toBeTruthy();
  expect(screen.getByRole('link', { name: /训练计划/ }).getAttribute('href')).toBe('/profile/training-days');
  expect(screen.getByRole('link', { name: /MCP接入/ }).getAttribute('href')).toBe('/profile/mcp');
  expect(screen.getByRole('link', { name: /外观/ }).getAttribute('href')).toBe('/profile/settings/appearance');
  expect(screen.queryByRole('link', { name: '设置', exact: true })).toBeNull();
  expect(screen.queryByRole('button', { name: '纸本' })).toBeNull();
  expect(screen.queryByRole('link', { name: /提醒与声音|应用更新/ })).toBeNull();
});
