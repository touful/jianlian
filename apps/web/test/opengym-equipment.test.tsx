// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { EXERCISE_EQUIPMENT, OPENGYM_CATALOG, matchesProfile, type ExerciseEquipment } from '@jiansheng/shared';
import EquipmentFilter from '../src/components/EquipmentFilter';
import { newRecordDraft, parseRecordDraft } from '../src/lib/record-draft';
import type { ExerciseDTO } from '@jiansheng/shared';

afterEach(cleanup);
it('新增四种器械沿用原筛选弹层，全部可选可清除，关键词/肌肉仍联合筛选', () => {
  function Harness() {
    const [equipment, setEquipment] = useState<ExerciseEquipment | ''>('');
    return <><EquipmentFilter value={equipment} onChange={setEquipment} />
      <output data-testid="names">{OPENGYM_CATALOG.filter(e => !equipment || e.equipment === equipment).map(e => e.name).join('|')}</output></>;
  }
  render(<Harness />);
  for (const equipment of ['药球', '健身球', '半球平衡球', '六角杠'] as const) {
    fireEvent.click(screen.getByRole('button', { name: /^器械筛选：/ }));
    const dialog = screen.getByRole('dialog', { name: '选择器械' });
    expect(within(dialog).getAllByRole('button').map(b => b.textContent)).toEqual(['关闭', '全部器械', ...EXERCISE_EQUIPMENT]);
    fireEvent.click(within(dialog).getByRole('button', { name: equipment, exact: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('names').textContent).toBe(OPENGYM_CATALOG.filter(e => e.equipment === equipment).map(e => e.name).join('|'));
  }
  fireEvent.click(screen.getByRole('button', { name: '清除器械筛选' }));
  expect(screen.getByTestId('names').textContent!.split('|')).toHaveLength(32);
  expect(OPENGYM_CATALOG.filter(e => e.equipment === '半球平衡球' && matchesProfile(e, '胸肌 BOSU')).map(e => e.name)).toEqual(['半球平衡球俯卧撑']);
});
it('弹层忙锁仍有效；新动作默认带助力/球自重/真实公斤的输入不混同', () => {
  const change = vi.fn(); render(<EquipmentFilter value="药球" onChange={change} disabled />);
  expect(screen.getByRole('button', { name: '器械筛选：药球' })).toHaveProperty('disabled', true);
  for (const name of ['弹力带辅助引体向上', '药球窄距俯卧撑', '药球过顶砸地', '六角杠硬拉']) {
    const e = { ...OPENGYM_CATALOG.find(e => e.name === name)!, id: 1, isSystem: true, restSeconds: null, createdAt: '', updatedAt: '' } as ExerciseDTO;
    const draft = newRecordDraft(e);
    expect(draft.loadType).toBe(e.loadType);
    expect(draft.weightConvention).toBe(e.weightConvention);
    const parsed = parseRecordDraft({ ...draft, reps: '8', ...(e.loadType === 'external' ? { weight: '20' } : {}) }, 'reps');
    expect(parsed).toMatchObject({ reps: 8, loadType: e.loadType });
    if (e.loadType === 'external') expect(parsed.weight).toBe(20);
    else expect([null, 0]).toContain(parsed.weight);
  }
});
